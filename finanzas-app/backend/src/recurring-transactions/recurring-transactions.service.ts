import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { RecurringTransaction } from '../database/entities/recurring-transaction.entity';
import { RecurringGeneration } from '../database/entities/recurring-generation.entity';
import { Transaction, TransactionType, PaymentMethod } from '../database/entities/transaction.entity';
import { clampDay, todayInAppTimezone } from '../common/dates';
import { isUniqueViolation } from '../common/utils/client-id';

export interface GenerateForMonthOptions {
  /**
   * Start-up catch-up rule: only generate for active recurring items created
   * before the first day of the target month (app timezone). An item created
   * or reactivated/edited mid-month is left for the user's manual generate or
   * next month's cron, so app restarts never create surprise entries. The
   * day-1 cron and the manual endpoint pass no options and include every
   * active item.
   */
  onlyCreatedBeforeMonth?: boolean;
}

function monthOf(date: string | Date): string {
  if (typeof date === 'string') return date.slice(0, 7);
  return date.toISOString().slice(0, 7);
}

/**
 * Mirrors the fields the old generateForMonth copied from the recurring row:
 * same house, type 'gasto', concept = name, amount, category and local
 * currency (no foreign-currency snapshot) inside the requested month.
 */
function matchesRecurringTransaction(
  tx: Transaction,
  rt: RecurringTransaction,
  monthKey: string,
): boolean {
  return (
    tx.type === TransactionType.EXPENSE &&
    tx.concept === rt.name &&
    monthOf(tx.date) === monthKey &&
    Number(tx.amount) === Number(rt.amount) &&
    (tx.category ?? null) === (rt.category ?? null) &&
    (tx.currencyCode ?? null) === null &&
    (tx.originalAmount ?? null) === null
  );
}

/**
 * True when the item existed before the target month started (app timezone).
 * There is no separate reactivatedAt column, so a mid-month edit/reactivation
 * bumps updatedAt and is treated like a mid-month creation: automatic
 * catch-up leaves it alone.
 */
function isEligibleForCatchUp(rt: RecurringTransaction, monthKey: string): boolean {
  const firstDayOfMonth = `${monthKey}-01`;
  if (!rt.createdAt) return false;
  if (todayInAppTimezone(new Date(rt.createdAt)) >= firstDayOfMonth) return false;
  if (rt.updatedAt && todayInAppTimezone(new Date(rt.updatedAt)) >= firstDayOfMonth) return false;
  return true;
}

interface CreateRecurringTransactionDto {
  name: string;
  amount: number;
  category?: string;
  dayOfMonth?: number;
  isActive?: boolean;
}

interface UpdateRecurringTransactionDto {
  name?: string;
  amount?: number;
  category?: string;
  dayOfMonth?: number;
  isActive?: boolean;
}

@Injectable()
export class RecurringTransactionsService {
  constructor(
    @InjectRepository(RecurringTransaction)
    private recurringRepo: Repository<RecurringTransaction>,

    @InjectRepository(Transaction)
    private txRepo: Repository<Transaction>,
  ) {}

  async findByHouse(houseId: string): Promise<RecurringTransaction[]> {
    if (!houseId) return [];
    return this.recurringRepo.find({
      where: { house: { id: houseId } },
      order: { createdAt: 'DESC' },
    });
  }

  async create(dto: CreateRecurringTransactionDto, houseId: string): Promise<RecurringTransaction> {
    const entity = this.recurringRepo.create({
      name: dto.name,
      amount: dto.amount,
      category: dto.category,
      dayOfMonth: dto.dayOfMonth ?? 1,
      isActive: dto.isActive ?? true,
      house: { id: houseId } as any,
    });
    return this.recurringRepo.save(entity);
  }

  async update(id: string, houseId: string, dto: UpdateRecurringTransactionDto): Promise<RecurringTransaction> {
    const entity = await this.recurringRepo.findOne({ where: { id, house: { id: houseId } } });
    if (!entity) throw new NotFoundException('Transacción recurrente no encontrada');
    Object.assign(entity, dto);
    return this.recurringRepo.save(entity);
  }

  async remove(id: string, houseId: string): Promise<{ message: string }> {
    const entity = await this.recurringRepo.findOne({ where: { id, house: { id: houseId } } });
    if (!entity) throw new NotFoundException('Transacción recurrente no encontrada');
    await this.recurringRepo.remove(entity);
    return { message: 'Transacción recurrente eliminada' };
  }

  async generateForMonth(
    houseId: string,
    year: number,
    month: number,
    options: GenerateForMonthOptions = {},
  ): Promise<{ generated: number }> {
    if (!houseId) return { generated: 0 };

    const mm = String(month).padStart(2, '0');
    const monthKey = `${year}-${mm}`;

    const active = (await this.recurringRepo.find({
      where: { house: { id: houseId }, isActive: true },
    })).filter((rt) => !options.onlyCreatedBeforeMonth || isEligibleForCatchUp(rt, monthKey));

    let generated = 0;

    for (const rt of active) {
      // Clamp 29-31 to the month's last day (e.g. Feb 28/29, Apr 30).
      const date = clampDay(year, month, rt.dayOfMonth);

      try {
        const created = await this.txRepo.manager.transaction(async (manager) => {
          const genRepo = manager.getRepository(RecurringGeneration);
          const existing = await genRepo.findOne({
            where: { recurringId: rt.id, month: monthKey },
          });
          if (existing) return false;

          const txRepo = manager.getRepository(Transaction);

          // Months generated before markers existed have no row here yet: if
          // a matching transaction already exists, claim the slot pointing to
          // it instead of creating a duplicate. This also covers rows the
          // migration backfill could not see.
          const candidates = await txRepo.find({
            where: {
              house: { id: houseId },
              type: TransactionType.EXPENSE,
              concept: rt.name,
            },
          });
          const existingTx = candidates.find((t) => matchesRecurringTransaction(t, rt, monthKey));
          if (existingTx) {
            const marker = genRepo.create({
              recurringId: rt.id,
              month: monthKey,
              transactionId: existingTx.id,
            });
            await genRepo.save(marker);
            await this.touchLastGeneratedAt(manager, rt.id, date);
            return false;
          }

          // Claim the (recurring, month) slot first. The unique constraint is
          // the concurrency guard; the marker, transaction and lastGeneratedAt
          // all commit or roll back together.
          const marker = genRepo.create({
            recurringId: rt.id,
            month: monthKey,
            transactionId: null,
          });
          await genRepo.save(marker);

          const tx = txRepo.create({
            type: TransactionType.EXPENSE,
            concept: rt.name,
            category: rt.category,
            amount: rt.amount,
            paymentMethod: PaymentMethod.TRANSFER,
            date,
            house: { id: houseId } as any,
          });
          const savedTx = await txRepo.save(tx);

          marker.transactionId = savedTx.id;
          await genRepo.save(marker);
          await this.touchLastGeneratedAt(manager, rt.id, date);

          return true;
        });

        if (created) generated++;
      } catch (error) {
        // Another request already claimed this (recurring, month): not an error.
        if (!isUniqueViolation(error)) throw error;
      }
    }

    return { generated };
  }

  private async touchLastGeneratedAt(manager: EntityManager, recurringId: string, date: string): Promise<void> {
    const rtRepo = manager.getRepository(RecurringTransaction);
    const freshRt = await rtRepo.findOne({ where: { id: recurringId } });
    if (freshRt && (!freshRt.lastGeneratedAt || String(freshRt.lastGeneratedAt).slice(0, 10) < date)) {
      freshRt.lastGeneratedAt = date;
      await rtRepo.save(freshRt);
    }
  }
}
