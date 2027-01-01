import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { reuseByClientId, saveOrReuse } from '../common/utils/client-id';
import { parseCsv } from './csv.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { Transaction, TransactionType, PaymentMethod } from '../database/entities/transaction.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';
import { normalizeDateToAppTimezone } from '../common/dates';

export type Thermometer = 'on_track' | 'near_limit' | 'over_budget';

// Día 0 del mes siguiente = último día real del mes pedido (28-31 según
// corresponda). Antes se hardcodeaba "-31" para el fin de rango, que
// Postgres rechaza con "date/time field value out of range" en meses de
// 28/29/30 días (ej. toda consulta de septiembre rompía, mes actual).
function lastDayOfMonth(year: number, month: number): string {
  return String(new Date(year, month, 0).getDate()).padStart(2, '0');
}

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(Transaction)
    private txRepo: Repository<Transaction>,
    private houseCurrenciesService: HouseCurrenciesService,
  ) {}

  private toFrontend(tx: Transaction) {
    return {
      id:            tx.id,
      tipo:          tx.type,
      concepto:      tx.concept,
      categoria:     tx.category,
      monto:         tx.amount,
      moneda:        tx.currencyCode ?? null,
      montoOriginal: tx.originalAmount ?? null,
      tasaCambio:    tx.exchangeRate ?? null,
      metodoPago:    tx.paymentMethod,
      nombreTarjeta: tx.cardName,
      fecha:         tx.date,
      notas:         tx.notes,
      createdAt:     tx.createdAt,
    };
  }

  /**
   * Food is registered only through Compra (the market purchase flow), so the same spend is never
   * recorded twice. A new expense cannot be "Comida"; an existing Comida movement can still be edited.
   */
  private assertNotNewFoodExpense(dto: any, existing?: Transaction): void {
    const isFood = (category?: string | null) => (category ?? '').trim().toLowerCase() === 'comida';
    const type = dto.tipo ?? existing?.type;
    if (type !== 'gasto' || !isFood(dto.categoria)) return;
    if (existing && existing.type === 'gasto' && isFood(existing.category)) return;
    throw new BadRequestException('La comida se registra desde Compra (botón +). Usa Compra para las compras o Salida para comer fuera.');
  }

  // S4: a stored movement's date is always the Havana calendar date (YYYY-MM-DD).
  private withNormalizedDate(dto: any): any {
    if (typeof dto?.fecha !== 'string' || dto.fecha === '') return dto;
    return { ...dto, fecha: normalizeDateToAppTimezone(dto.fecha) };
  }

  private fromFrontend(dto: any): Partial<Transaction> {
    return {
      type:          dto.tipo,
      concept:       dto.concepto,
      category:      dto.categoria,
      paymentMethod: dto.metodoPago,
      cardName:      dto.nombreTarjeta,
      date:          dto.fecha,
      notes:         dto.notas,
    };
  }

  /**
   * Resolves the amount columns for a write. `dto.monto` is expressed in
   * `dto.moneda` (local currency when omitted); `amount` is always stored in
   * local currency, converted with the rate of the transaction date. A
   * missing rate rejects the write, so nothing is persisted.
   */
  private async resolveAmounts(dto: any, houseId: string): Promise<Partial<Transaction>> {
    if (!dto.moneda) {
      return { amount: dto.monto, originalAmount: null, currencyCode: null, exchangeRate: null };
    }
    const { localCode, rate } = await this.houseCurrenciesService.resolveRateToLocal(
      houseId,
      dto.moneda,
      dto.fecha,
    );
    if (dto.moneda === localCode) {
      return { amount: dto.monto, originalAmount: null, currencyCode: null, exchangeRate: null };
    }
    return {
      amount:         Math.round(Number(dto.monto) * rate * 100) / 100,
      originalAmount: dto.monto,
      currencyCode:   dto.moneda,
      exchangeRate:   rate,
    };
  }

  private async rawFindByMonth(houseId: string, year: number, month: number): Promise<Transaction[]> {
    if (!houseId) return [];
    const mm = String(month).padStart(2, '0');
    const start = `${year}-${mm}-01`;
    const end = `${year}-${mm}-${lastDayOfMonth(year, month)}`;
    return this.txRepo.find({
      where: { house: { id: houseId }, date: Between(start, end) as any },
      order: { date: 'DESC', createdAt: 'DESC' },
    });
  }

  async findByMonth(houseId: string, year: number, month: number): Promise<any[]> {
    const rows = await this.rawFindByMonth(houseId, year, month);
    return rows.map(t => this.toFrontend(t));
  }

  async findByHouseAndMonth(
    houseId: string,
    year: number,
    month: number,
    page = 1,
    limit = 50,
  ): Promise<{ data: ReturnType<TransactionsService['toFrontend']>[]; total: number; page: number; pages: number }> {
    if (!houseId) return { data: [], total: 0, page, pages: 0 };
    const mm = String(month).padStart(2, '0');
    const start = `${year}-${mm}-01`;
    const end = `${year}-${mm}-${lastDayOfMonth(year, month)}`;
    const [rows, total] = await this.txRepo.findAndCount({
      where: { house: { id: houseId }, date: Between(start, end) as any },
      take: limit,
      skip: (page - 1) * limit,
      order: { date: 'DESC', createdAt: 'DESC' },
    });
    return { data: rows.map(t => this.toFrontend(t)), total, page, pages: Math.ceil(total / limit) };
  }

  async create(dto: any, houseId: string): Promise<any> {
    const normalized = this.withNormalizedDate(dto);
    this.assertNotNewFoodExpense(normalized);
    // A retried send of the same client id returns the movement already stored instead of duplicating it.
    const existing = await reuseByClientId(normalized.id, houseId, (id) => this.loadOwned(id));
    if (existing) return this.toFrontend(existing);
    const amounts = await this.resolveAmounts(normalized, houseId);
    const tx = this.txRepo.create({
      ...(normalized.id ? { id: normalized.id } : {}),
      ...this.fromFrontend(normalized),
      ...amounts,
      house: { id: houseId } as any,
    });
    const saved = await saveOrReuse(
      () => this.txRepo.save(tx),
      async () => (normalized.id ? (await this.loadOwned(normalized.id))?.row ?? null : null),
    );
    return this.toFrontend(saved);
  }

  private async loadOwned(id: string) {
    const row = await this.txRepo.findOne({ where: { id }, relations: { house: true } });
    return row ? { row, ownerHouseId: row.house?.id ?? null } : null;
  }

  async update(id: string, houseId: string, dto: any): Promise<any> {
    const tx = await this.txRepo.findOne({ where: { id, house: { id: houseId } } });
    if (!tx) throw new NotFoundException('Transacción no encontrada');
    const normalized = this.withNormalizedDate(dto);
    this.assertNotNewFoodExpense(normalized, tx);

    const newDate = normalized.fecha ?? tx.date;
    const incomingAmount =
      normalized.monto !== undefined
        ? Number(normalized.monto)
        : Number(tx.originalAmount ?? tx.amount);
    const incomingCurrency = normalized.moneda ?? null;
    const storedInputAmount =
      tx.originalAmount != null ? Number(tx.originalAmount) : Number(tx.amount);
    // S8: only reconvert when amount, currency or date actually changed;
    // otherwise keep the stored local-amount/rate snapshot untouched.
    const changed =
      incomingAmount !== storedInputAmount ||
      incomingCurrency !== (tx.currencyCode ?? null) ||
      newDate !== String(tx.date);

    const amounts = changed
      ? await this.resolveAmounts(
          { ...normalized, fecha: newDate, monto: incomingAmount },
          houseId,
        )
      : {};
    Object.assign(tx, this.fromFrontend({ ...normalized, fecha: newDate }), amounts);
    return this.toFrontend(await this.txRepo.save(tx));
  }

  /** Public range query used by SummaryService and EmergencyFundService */
  async findByRange(houseId: string, startDate: string, endDate: string): Promise<Transaction[]> {
    if (!houseId) return [];
    return this.txRepo.find({
      where: { house: { id: houseId }, date: Between(startDate, endDate) as any },
      order: { date: 'DESC' },
    });
  }

  async importFromCsv(buffer: Buffer, houseId: string): Promise<{ imported: number; errors: string[] }> {
    const text = buffer.toString('utf-8');
    const [, ...rows] = parseCsv(text); // skip header row (Fecha,Concepto,Monto,Categoria)

    const errors: string[] = [];
    let imported = 0;

    for (let i = 0; i < rows.length; i++) {
      const parts = rows[i];
      if (parts.length < 3) {
        errors.push(`Fila ${i + 2}: columnas insuficientes`);
        continue;
      }
      const [rawFecha, rawConcepto, rawMonto, rawCategoria] = parts;
      const amount = parseFloat(rawMonto?.trim());
      if (isNaN(amount) || amount < 0) {
        errors.push(`Fila ${i + 2}: monto inválido "${rawMonto?.trim()}"`);
        continue;
      }
      const dateStr = rawFecha?.trim();
      if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        errors.push(`Fila ${i + 2}: fecha inválida "${dateStr}" (esperado YYYY-MM-DD)`);
        continue;
      }
      try {
        const tx = this.txRepo.create({
          type: TransactionType.EXPENSE,
          concept: rawConcepto?.trim() || 'Importado',
          category: rawCategoria?.trim() || undefined,
          amount,
          paymentMethod: PaymentMethod.CASH,
          date: dateStr,
          house: { id: houseId } as any,
        });
        await this.txRepo.save(tx);
        imported++;
      } catch (err: any) {
        errors.push(`Fila ${i + 2}: ${err.message}`);
      }
    }

    return { imported, errors };
  }

  async remove(id: string, houseId: string): Promise<{ message: string }> {
    const tx = await this.txRepo.findOne({ where: { id, house: { id: houseId } } });
    if (!tx) throw new NotFoundException('Transacción no encontrada');
    await this.txRepo.remove(tx);
    return { message: 'Transacción eliminada' };
  }

  async getMonthSummary(
    houseId: string,
    year: number,
    month: number,
    expectedIncome = 0,
    expectedExpenses = 0,
  ) {
    const transactions = await this.rawFindByMonth(houseId, year, month);

    const realIncome = transactions
      .filter(t => t.type === TransactionType.FIXED_INCOME || t.type === TransactionType.VARIABLE_INCOME)
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const realExpenses = transactions
      .filter(t => t.type === TransactionType.EXPENSE)
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const available = realIncome - realExpenses;
    const usagePercent = expectedExpenses > 0 ? (realExpenses / expectedExpenses) * 100 : 0;

    let thermometer: Thermometer;
    if (usagePercent <= 80) thermometer = 'on_track';
    else if (usagePercent <= 100) thermometer = 'near_limit';
    else thermometer = 'over_budget';

    const byCategory = transactions
      .filter(t => t.type === TransactionType.EXPENSE)
      .reduce((acc, t) => {
        const cat = t.category || 'Otros';
        acc[cat] = (acc[cat] ?? 0) + Number(t.amount);
        return acc;
      }, {} as Record<string, number>);

    const byPaymentMethod = transactions
      .filter(t => t.type === TransactionType.EXPENSE)
      .reduce((acc, t) => {
        acc[t.paymentMethod] = (acc[t.paymentMethod] ?? 0) + Number(t.amount);
        return acc;
      }, {} as Record<string, number>);

    // totalIncome/totalExpenses son alias de realIncome/realExpenses: el
    // frontend (dashboard.tsx, analytics.tsx, transacciones.tsx) siempre
    // leyó totalIncome/totalExpenses de este endpoint, pero acá nunca se
    // devolvieron esos nombres -- daban undefined en las 3 pantallas
    // (tarjetas de ingresos/gastos del dashboard, hasTransactions, y los 3
    // gráficos de barras de los últimos meses), sin tirar error, así que
    // nunca se notó hasta ahora. Se agregan los alias en vez de renombrar
    // realIncome/realExpenses por si algo mas (swagger, otro consumidor)
    // depende del nombre original.
    return {
      year,
      month,
      realIncome:      Math.round(realIncome * 100) / 100,
      realExpenses:    Math.round(realExpenses * 100) / 100,
      totalIncome:     Math.round(realIncome * 100) / 100,
      totalExpenses:   Math.round(realExpenses * 100) / 100,
      expectedIncome,
      expectedExpenses,
      available:       Math.round(available * 100) / 100,
      usagePercent:    Math.round(usagePercent * 10) / 10,
      thermometer,
      byCategory,
      byPaymentMethod,
      transactionCount: transactions.length,
    };
  }
}
