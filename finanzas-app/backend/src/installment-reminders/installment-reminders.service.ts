import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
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
import { assertCanActOnObligation } from './installment-reminders.permissions';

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
  /** Present when a confirm resolved the reminder without paying (e.g. already paid). */
  message?: string;
  reason?: string;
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

/** Long enough that the notification type alone identifies the (obligation, month) occurrence. */
const NOTIFICATION_DEDUPE_WINDOW_HOURS = 24 * 366 * 20;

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
   * calendar) or already passed earlier in the current Havana month and has no
   * row yet (so a server that was down on the due day recovers the next day).
   * Also backfills missing notifications for pending rows of the month
   * idempotently (crash between creating the row and the notification).
   * Safe to run any number of times: the UNIQUE (obligationType, obligationId,
   * month) is what decides, so a rerun (or a second process) never creates a
   * second reminder.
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
    const month = today.slice(0, 7);
    const due = (await this.collectCandidates(houseId, today)).filter(
      (c) => c.dueDate.slice(0, 7) === month && c.dueDate <= today,
    );
    let created = 0;

    for (const candidate of due) {
      const row = await this.createPending(houseId, candidate, month);
      if (!row) continue; // already reminded this month
      created++;
      const payload = this.notificationForCandidate(candidate, today);
      await this.inAppNotifications.create(houseId, {
        type: this.notificationType(candidate.obligationType, candidate.obligationId, month),
        ...payload,
      });
    }

    // Crash recovery: a pending row of this month without its notification is
    // completed here; createIfNotRecent dedupes by the occurrence's `type`.
    await this.ensurePendingNotificationsForMonth(houseId, month);

    return created;
  }

  private async ensurePendingNotificationsForMonth(houseId: string, month: string): Promise<void> {
    const pendingRows = await this.repo.find({
      where: { houseId, month, status: ConfirmationStatus.PENDING },
    });
    for (const row of pendingRows ?? []) {
      const payload = {
        type: this.notificationType(row.obligationType, row.obligationId, month),
        title: 'Pago pendiente',
        message: `Pago pendiente: ${row.label ?? 'Obligación'} ${money(Number(row.amountLocal ?? 0))}. ¿Lo pagaste?`,
      };
      if (typeof this.inAppNotifications.createIfNotRecent === 'function') {
        await this.inAppNotifications.createIfNotRecent(
          houseId,
          payload,
          NOTIFICATION_DEDUPE_WINDOW_HOURS,
          { includeRead: true },
        );
      } else {
        await this.inAppNotifications.create(houseId, payload);
      }
    }
  }

  private notificationType(obligationType: ObligationType, obligationId: string, month: string): string {
    return `installment_reminder_${obligationType}_${obligationId}_${month}`;
  }

  private notificationForCandidate(candidate: ObligationCandidate, today: string) {
    if (candidate.dueDate < today) {
      return {
        title: 'Pago pendiente',
        message: `Venció el ${candidate.dueDate}: ${candidate.label} ${money(candidate.amountLocal)}. ¿Lo pagaste?`,
      };
    }
    return {
      title: 'Vence hoy',
      message: `Vence hoy: ${candidate.label} ${money(candidate.amountLocal)}. ¿Lo pagaste?`,
    };
  }

  /** Every obligation of the house that has both a due day and an amount this month. */
  private async collectCandidates(houseId: string, today: string): Promise<ObligationCandidate[]> {
    const [year, monthNumber] = today.split('-').map(Number);
    const dueDateFor = (day: number) => clampDay(year, monthNumber, day);
    const candidates: ObligationCandidate[] = [];

    // Cuotas (compras a plazos): due on the current month's date derived from
    // startDate day (clamped), while installments remain — not from nextPaymentDate,
    // so a dismissed/ignored cuota is reminded again next month.
    for (const cuota of await this.cuotasService.findByHouse(houseId)) {
      const amount = round2(Number(cuota?.installmentAmount ?? 0));
      const total = Number(cuota?.totalInstallments ?? 0);
      const paid = Number(cuota?.paidInstallments ?? 0);
      const completed = cuota?.isCompleted === true || (total > 0 && paid >= total);
      if (!amount || amount <= 0 || completed) continue;

      const startRaw = String(cuota?.startDate ?? '').slice(0, 10);
      const fallbackRaw = String(cuota?.nextPaymentDate ?? '').slice(0, 10);
      const source = startRaw || fallbackRaw;
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(source);
      if (!match) continue;
      const startYear = Number(match[1]);
      const startMonth = Number(match[2]);
      const dueDay = Number(match[3]);
      if (startRaw && (year < startYear || (year === startYear && monthNumber < startMonth))) continue;
      if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) continue;

      candidates.push({
        obligationType: ObligationType.CUOTA,
        obligationId: cuota.id,
        label: labelOf([cuota.description], 'Cuota'),
        amountLocal: amount,
        dueDate: dueDateFor(dueDay),
      });
    }

    // Préstamos: monthly payment on the loan's explicit payment day. Loans
    // without a payment day are skipped (no implicit day 1; the entity has no
    // start-date field to derive one from).
    for (const loan of await this.loansService.findByHouse(houseId)) {
      const balance = round2(Number(loan?.deudaActual ?? 0));
      const monthly = round2(Number(loan?.cuotaMensual ?? 0));
      const dueDay = parseDueDay(loan?.diaPago);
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

  async getObligationType(id: string, houseId: string): Promise<ObligationType> {
    const row = await this.repo.findOne({ where: { id, houseId } });
    if (!row) throw new NotFoundException('Recordatorio no encontrado');
    return row.obligationType;
  }

  /**
   * "Lo pagué": locks the reminder row (SELECT ... FOR UPDATE inside one DB
   * transaction), re-checks the obligation is still due for that month, and
   * registers the real payment through the obligation's own service with the
   * same EntityManager, so the confirmation, the obligation balance change and
   * paymentReference either all commit or all roll back. A concurrent confirm
   * waits for the lock and answers with the committed result (never a
   * confirmed row with a null paymentReference). Confirming again is
   * idempotent; if the payment fails nothing is persisted and the reminder
   * stays pending.
   */
  async confirm(id: string, houseId: string, user?: any): Promise<InstallmentConfirmationDto> {
    return this.repo.manager.transaction(async (manager) => {
      const row = await manager.findOne(InstallmentConfirmation, {
        where: { id, houseId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('Recordatorio no encontrado');
      if (user) assertCanActOnObligation(user, row.obligationType, 'edit');

      if (row.status === ConfirmationStatus.CONFIRMED) return this.toDto(row);
      if (row.status === ConfirmationStatus.DISMISSED) {
        throw new ConflictException('Este recordatorio ya fue descartado');
      }

      if (!(await this.obligationStillDue(row, manager))) {
        row.status = ConfirmationStatus.DISMISSED;
        row.confirmedAt = null;
        row.paymentReference = null;
        const saved = await manager.save(InstallmentConfirmation, row);
        return {
          ...this.toDto(saved ?? row),
          message: 'Esta obligación ya estaba pagada este mes',
          reason: 'already_paid',
        };
      }

      const paymentReference = await this.applyPayment(row, houseId, manager);
      row.status = ConfirmationStatus.CONFIRMED;
      row.confirmedAt = new Date();
      row.paymentReference = paymentReference;
      const saved = await manager.save(InstallmentConfirmation, row);
      return this.toDto(saved ?? row);
    });
  }

  private async obligationStillDue(row: InstallmentConfirmation, manager: EntityManager): Promise<boolean> {
    switch (row.obligationType) {
      case ObligationType.CUOTA:
        return typeof (this.cuotasService as any).isDueForMonth === 'function'
          ? this.cuotasService.isDueForMonth(row.obligationId, row.houseId, row.month, manager)
          : true;
      case ObligationType.LOAN:
        return typeof (this.loansService as any).isDueForMonth === 'function'
          ? this.loansService.isDueForMonth(row.obligationId, row.houseId, row.month, manager)
          : true;
      case ObligationType.DEBT:
        return typeof (this.debtsService as any).isDueForMonth === 'function'
          ? this.debtsService.isDueForMonth(row.obligationId, row.houseId, row.month, manager)
          : true;
      case ObligationType.CARD_MINIMUM:
        return typeof (this.creditCardsService as any).isDueForMonth === 'function'
          ? this.creditCardsService.isDueForMonth(row.obligationId, row.houseId, row.month, manager)
          : true;
      default:
        return false;
    }
  }

  /** "No lo pagué": marks it dismissed. No payment, no change to the obligation. */
  async dismiss(id: string, houseId: string, user?: any): Promise<InstallmentConfirmationDto> {
    return this.repo.manager.transaction(async (manager) => {
      const row = await manager.findOne(InstallmentConfirmation, {
        where: { id, houseId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('Recordatorio no encontrado');
      if (user) assertCanActOnObligation(user, row.obligationType, 'edit');
      if (row.status === ConfirmationStatus.DISMISSED) return this.toDto(row);
      if (row.status === ConfirmationStatus.CONFIRMED) {
        throw new ConflictException('Este recordatorio ya fue confirmado');
      }
      row.status = ConfirmationStatus.DISMISSED;
      const saved = await manager.save(InstallmentConfirmation, row);
      return this.toDto(saved ?? row);
    });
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

  private async applyPayment(
    row: InstallmentConfirmation,
    houseId: string,
    manager: EntityManager,
  ): Promise<Record<string, any>> {
    const amount = round2(Number(row.amountLocal));
    switch (row.obligationType) {
      case ObligationType.CUOTA: {
        const cuota = await this.cuotasService.payInstallment(row.obligationId, houseId, manager);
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
        const { loan, amount: paid } = await this.loansService.registerPayment(
          row.obligationId,
          houseId,
          amount,
          manager,
        );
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
        const { debt, payment } = await this.debtsService.registerFixedPayment(
          row.obligationId,
          houseId,
          {
            id: row.id,
            amount,
            note: `Abono fijo mensual ${row.month}`,
          },
          manager,
        );
        return {
          type: ObligationType.DEBT,
          obligationId: row.obligationId,
          debtId: debt.id,
          paymentId: payment.id,
          amount: Number(payment.amount),
        };
      }
      case ObligationType.CARD_MINIMUM: {
        const { card, amount: paid } = await this.creditCardsService.registerPayment(
          row.obligationId,
          houseId,
          amount,
          manager,
        );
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
