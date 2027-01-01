import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { House } from '../database/entities/house.entity';
import {
  ConfirmationStatus,
  InstallmentConfirmation,
  ObligationType,
} from '../database/entities/installment-confirmation.entity';
import { DebtType } from '../database/entities/debt.entity';
import { CuotasService } from '../cuotas/cuotas.service';
import { LoansService } from '../loans/loans.service';
import { DebtsService } from '../debts/debts.service';
import { CreditCardsService, isCreditCard } from '../credit-cards/credit-cards.service';
import { InAppNotificationsService } from '../notifications/in-app-notifications.service';
import { clampDay, todayInAppTimezone } from '../common/dates';
import { isUniqueViolation } from '../common/utils/client-id';

export interface InstallmentConfirmationDto {
  id: string;
  obligationType: ObligationType;
  obligationId: string;
  month: string;
  label: string | null;
  amountLocal: number;
  status: ConfirmationStatus;
  confirmedAt: Date | null;
  paymentReference: Record<string, any> | null;
  createdAt?: Date;
}

interface ObligationCandidate {
  obligationType: ObligationType;
  obligationId: string;
  label: string;
  amountLocal: number;
  /** YYYY-MM-DD of this month's due date in America/Havana. */
  dueDate: string;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** "$250.00" — the amount as the reminder text shows it. */
const money = (n: number): string => `$${round2(n).toFixed(2)}`;

/**
 * Due day of a monthly obligation. Accepts a bare day ("5", 15) like the
 * upcoming-bills notifier reads `fechaPago`, and also an ISO date, whose day
 * is used. Anything outside 1-31 is treated as "no due day".
 */
function parseDueDay(value: unknown): number | null {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  const day = iso ? Number(iso[3]) : Number(raw);
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  return day;
}

/** Joins the non-empty parts of a name ("Auto - Banco"), with a fallback. */
function labelOf(parts: unknown[], fallback: string): string {
  const clean = parts.map((p) => (p == null ? '' : String(p).trim())).filter(Boolean);
  return clean.length > 0 ? clean.join(' - ') : fallback;
}

@Injectable()
export class InstallmentRemindersService {
  private readonly logger = new Logger(InstallmentRemindersService.name);

  constructor(
    @InjectRepository(InstallmentConfirmation)
    private readonly repo: Repository<InstallmentConfirmation>,
    @InjectRepository(House)
    private readonly housesRepo: Repository<House>,
    private readonly cuotasService: CuotasService,
    private readonly loansService: LoansService,
    private readonly debtsService: DebtsService,
    private readonly creditCardsService: CreditCardsService,
    private readonly inAppNotifications: InAppNotificationsService,
  ) {}

  /**
   * Daily job body (S13): for every house, create one pending confirmation and
   * one in-app notification per obligation whose due day is today (Havana
   * calendar). Safe to run any number of times: the UNIQUE
   * (obligationType, obligationId, month) is what decides, so a rerun (or a
   * second process) never creates a second reminder or a second notification.
   */
  async runForDay(now: Date = new Date()): Promise<{ created: number }> {
    const today = todayInAppTimezone(now);
    const houses = await this.housesRepo.find({ select: ['id'] });
    let created = 0;

    for (const house of houses ?? []) {
      try {
        created += await this.createDueForHouse(house.id, today);
      } catch (e) {
        // One house with bad data must not stop the rest.
        this.logger.error(`Fallo el recordatorio de cuotas de la casa ${house.id}: ${e?.message ?? e}`);
      }
    }

    return { created };
  }

  private async createDueForHouse(houseId: string, today: string): Promise<number> {
    const due = (await this.collectCandidates(houseId, today)).filter((c) => c.dueDate === today);
    let created = 0;

    for (const candidate of due) {
      const row = await this.createPending(houseId, candidate, today.slice(0, 7));
      if (!row) continue; // already reminded this month
      created++;
      await this.inAppNotifications.create(houseId, {
        type: `installment_reminder_${candidate.obligationType}_${candidate.obligationId}_${today.slice(0, 7)}`,
        title: 'Vence hoy',
        message: `Vence hoy: ${candidate.label} ${money(candidate.amountLocal)}. ¿Lo pagaste?`,
      });
    }

    return created;
  }

  /** Every obligation of the house that has both a due day and an amount this month. */
  private async collectCandidates(houseId: string, today: string): Promise<ObligationCandidate[]> {
    const [year, monthNumber] = today.split('-').map(Number);
    const dueDateFor = (day: number) => clampDay(year, monthNumber, day);
    const candidates: ObligationCandidate[] = [];

    // Cuotas (compras a plazos): due on the next unpaid installment date.
    for (const cuota of await this.cuotasService.findByHouse(houseId)) {
      const amount = round2(Number(cuota?.installmentAmount ?? 0));
      const dueDate = String(cuota?.nextPaymentDate ?? '').slice(0, 10);
      if (!amount || amount <= 0 || cuota?.isCompleted || !dueDate) continue;
      candidates.push({
        obligationType: ObligationType.CUOTA,
        obligationId: cuota.id,
        label: labelOf([cuota.description], 'Cuota'),
        amountLocal: amount,
        dueDate,
      });
    }

    // Préstamos: monthly payment on the loan's payment day.
    for (const loan of await this.loansService.findByHouse(houseId)) {
      const balance = round2(Number(loan?.deudaActual ?? 0));
      const monthly = round2(Number(loan?.cuotaMensual ?? 0));
      const dueDay = parseDueDay(loan?.diaPago ?? 1);
      if (!dueDay || monthly <= 0 || balance <= 0) continue;
      candidates.push({
        obligationType: ObligationType.LOAN,
        obligationId: loan.id,
        label: labelOf([loan.tipo, loan.institucion], 'Crédito'),
        amountLocal: round2(Math.min(monthly, balance)),
        dueDate: dueDateFor(dueDay),
      });
    }

    // Deudas con abono fijo: only what the house owes and still has a balance.
    for (const debt of await this.debtsService.findAll(houseId)) {
      const balance = round2(Number(debt?.amount ?? 0));
      const monthly = round2(Number(debt?.monthlyPayment ?? 0));
      const dueDay = parseDueDay(debt?.paymentDay);
      if (debt?.isPaid || debt?.type !== DebtType.I_OWE || !dueDay || monthly <= 0 || balance <= 0) continue;
      candidates.push({
        obligationType: ObligationType.DEBT,
        obligationId: debt.id,
        label: labelOf([debt.personName], 'Deuda'),
        amountLocal: round2(Math.min(monthly, balance)),
        dueDate: dueDateFor(dueDay),
      });
    }

    // Pago mínimo de tarjetas de crédito (debit cards are record-only).
    for (const card of (await this.creditCardsService.findByHouse(houseId)).filter(isCreditCard)) {
      const balance = round2(Number(card?.saldoActual ?? 0));
      const minimum = card?.pagoMinimo == null ? 0 : round2(Number(card.pagoMinimo));
      const dueDay = parseDueDay(card?.fechaPago);
      if (!dueDay || minimum <= 0 || balance <= 0) continue;
      candidates.push({
        obligationType: ObligationType.CARD_MINIMUM,
        obligationId: card.id,
        label: labelOf([card.banco, card.nombreTarjeta], 'Tarjeta'),
        amountLocal: round2(Math.min(minimum, balance)),
        dueDate: dueDateFor(dueDay),
      });
    }

    return candidates;
  }

  /** Inserts the pending row; null when this (obligation, month) already has one. */
  private async createPending(
    houseId: string,
    candidate: ObligationCandidate,
    month: string,
  ): Promise<InstallmentConfirmation | null> {
    try {
      const row = this.repo.create({
        houseId,
        obligationType: candidate.obligationType,
        obligationId: candidate.obligationId,
        month,
        label: candidate.label,
        amountLocal: candidate.amountLocal,
        status: ConfirmationStatus.PENDING,
        confirmedAt: null,
        paymentReference: null,
      });
      return await this.repo.save(row);
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  async findPending(houseId: string, month?: string): Promise<InstallmentConfirmationDto[]> {
    const rows = await this.repo.find({
      where: { houseId, status: ConfirmationStatus.PENDING, ...(month ? { month } : {}) },
      order: { createdAt: 'DESC' },
    });
    return (rows ?? []).map((row) => this.toDto(row));
  }

  /**
   * "Lo pagué": claims the reminder (pending -> confirmed, atomically) and then
   * registers the real payment exactly once through the obligation's own
   * service. Confirming again answers with the stored result and touches
   * nothing; two concurrent confirms can only have one winner. If the payment
   * itself fails, the reminder goes back to pending so nothing is left
   * confirmed without its payment.
   */
  async confirm(id: string, houseId: string): Promise<InstallmentConfirmationDto> {
    const row = await this.findOwned(id, houseId);
    if (row.status === ConfirmationStatus.CONFIRMED) return this.toDto(row);
    if (row.status === ConfirmationStatus.DISMISSED) {
      throw new ConflictException('Este recordatorio ya fue descartado');
    }

    const claimed = await this.claim(row);
    if (!claimed) {
      // Another confirmation won the race: answer with what it stored.
      const current = await this.repo.findOne({ where: { id, houseId } });
      if (!current) throw new NotFoundException('Recordatorio no encontrado');
      if (current.status === ConfirmationStatus.DISMISSED) {
        throw new ConflictException('Este recordatorio ya fue descartado');
      }
      return this.toDto(current);
    }

    try {
      const paymentReference = await this.applyPayment(claimed, houseId);
      await this.repo.update({ id, houseId }, { paymentReference });
      return this.toDto({ ...claimed, paymentReference });
    } catch (error) {
      // Nothing was paid: give the reminder back so the user can retry.
      await this.repo.update(
        { id, houseId, status: ConfirmationStatus.CONFIRMED, paymentReference: IsNull() },
        { status: ConfirmationStatus.PENDING, confirmedAt: null },
      );
      throw error;
    }
  }

  /** "No lo pagué": marks it dismissed. No payment, no change to the obligation. */
  async dismiss(id: string, houseId: string): Promise<InstallmentConfirmationDto> {
    const row = await this.findOwned(id, houseId);
    if (row.status === ConfirmationStatus.DISMISSED) return this.toDto(row);
    if (row.status === ConfirmationStatus.CONFIRMED) {
      throw new ConflictException('Este recordatorio ya fue confirmado');
    }
    await this.repo.update(
      { id, houseId, status: ConfirmationStatus.PENDING },
      { status: ConfirmationStatus.DISMISSED },
    );
    return this.toDto({ ...row, status: ConfirmationStatus.DISMISSED });
  }

  /**
   * Confirmed amount of `month` (YYYY-MM) that /summary does NOT already count
   * as spending: cuotas, loans and card minimums have no spending row anywhere
   * else. Debt abonos are excluded on purpose — they are real `debt_payments`
   * rows, so DebtsService.sumPaidForMonth already counts them and including
   * them here would double count.
   */
  async sumConfirmedForMonth(houseId: string, month: string): Promise<number> {
    if (!houseId || !month) return 0;
    const rows = await this.repo.find({ where: { houseId, month } });
    const countedBySummary = new Set<ObligationType>([
      ObligationType.CUOTA,
      ObligationType.LOAN,
      ObligationType.CARD_MINIMUM,
    ]);
    const total = (rows ?? [])
      .filter((r) => r.status === ConfirmationStatus.CONFIRMED && countedBySummary.has(r.obligationType))
      .reduce((s, r) => s + Number(r.amountLocal || 0), 0);
    return round2(total);
  }

  private async findOwned(id: string, houseId: string): Promise<InstallmentConfirmation> {
    const row = await this.repo.findOne({ where: { id, houseId } });
    if (!row) throw new NotFoundException('Recordatorio no encontrado');
    return row;
  }

  /** pending -> confirmed, exactly once. Null when the row was no longer pending. */
  private async claim(row: InstallmentConfirmation): Promise<InstallmentConfirmation | null> {
    const confirmedAt = new Date();
    try {
      const result = await this.repo.update(
        { id: row.id, houseId: row.houseId, status: ConfirmationStatus.PENDING },
        { status: ConfirmationStatus.CONFIRMED, confirmedAt },
      );
      if (!result?.affected) return null;
      return { ...row, status: ConfirmationStatus.CONFIRMED, confirmedAt };
    } catch (error) {
      // A concurrent confirm inserted/updated first: the stored row is the answer.
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  private async applyPayment(row: InstallmentConfirmation, houseId: string): Promise<Record<string, any>> {
    const amount = round2(Number(row.amountLocal));
    switch (row.obligationType) {
      case ObligationType.CUOTA: {
        const cuota = await this.cuotasService.payInstallment(row.obligationId, houseId);
        return {
          type: ObligationType.CUOTA,
          obligationId: row.obligationId,
          cuotaId: cuota.id,
          paidInstallments: cuota.paidInstallments,
          nextPaymentDate: cuota.nextPaymentDate,
          amountLocal: amount,
        };
      }
      case ObligationType.LOAN: {
        const { loan, amount: paid } = await this.loansService.registerPayment(row.obligationId, houseId, amount);
        return {
          type: ObligationType.LOAN,
          obligationId: row.obligationId,
          loanId: loan.id,
          amount: paid,
          currentDebt: Number(loan.deudaActual),
        };
      }
      case ObligationType.DEBT: {
        // The confirmation id is the abono's client id: a retried confirm can
        // never lower the balance twice.
        const { debt, payment } = await this.debtsService.registerFixedPayment(row.obligationId, houseId, {
          id: row.id,
          amount,
          note: `Abono fijo mensual ${row.month}`,
        });
        return {
          type: ObligationType.DEBT,
          obligationId: row.obligationId,
          debtId: debt.id,
          paymentId: payment.id,
          amount: Number(payment.amount),
        };
      }
      case ObligationType.CARD_MINIMUM: {
        const { card, amount: paid } = await this.creditCardsService.registerPayment(row.obligationId, houseId, amount);
        return {
          type: ObligationType.CARD_MINIMUM,
          obligationId: row.obligationId,
          cardId: card.id,
          amount: paid,
          currentBalance: Number(card.saldoActual),
        };
      }
      default:
        throw new BadRequestException('Tipo de obligación desconocido');
    }
  }

  private toDto(row: InstallmentConfirmation): InstallmentConfirmationDto {
    return {
      id: row.id,
      obligationType: row.obligationType,
      obligationId: row.obligationId,
      month: row.month,
      label: row.label ?? null,
      amountLocal: round2(Number(row.amountLocal ?? 0)),
      status: row.status,
      confirmedAt: row.confirmedAt ?? null,
      paymentReference: row.paymentReference ?? null,
      ...(row.createdAt ? { createdAt: row.createdAt } : {}),
    };
  }
}
