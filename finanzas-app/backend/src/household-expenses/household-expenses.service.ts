import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HouseholdExpense, HouseholdCategory } from '../database/entities/household-expense.entity';
import { PurchaseList } from '../database/entities/purchase-list.entity';
import { PurchaseItem } from '../database/entities/purchase-item.entity';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';
import { normalizeDateToAppTimezone, todayInAppTimezone } from '../common/dates';
import { reuseByClientId, saveOrReuse } from '../common/utils/client-id';
import { BudgetService } from '../budget/budget.service';

const CATEGORIES = Object.values(HouseholdCategory);
const OUTINGS_CATEGORY = 'Salidas';
const round2 = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class HouseholdExpensesService {
  constructor(
    @InjectRepository(HouseholdExpense) private repo: Repository<HouseholdExpense>,
    @InjectRepository(PurchaseList) private listRepo: Repository<PurchaseList>,
    private houseCurrenciesService: HouseCurrenciesService,
    // Optional so lightweight constructions (tests) keep working; read-only use.
    @Optional() private budgetService?: BudgetService,
  ) {}

  async getMonthData(houseId: string, month: string) {
    if (!houseId) return this.emptyMonth(month);

    // Manual entries (salidas / otros gastos)
    const salidas = await this.repo.find({
      where: { house: { id: houseId }, month },
      order: { date: 'DESC', createdAt: 'DESC' },
    });

    // Grocery purchases grouped by place (from Lista de la Compra)
    const list = await this.listRepo.findOne({
      where: { house: { id: houseId }, name: month },
      relations: ['items'],
    });

    // Purchase items carry their own currency: convert each to the house
    // local currency (rates fetched once per call) before summing.
    const houseCurrencies = await this.houseCurrenciesService.findByHouse(houseId);
    const localCurrency = houseCurrencies.find(c => c.isLocal);
    const rates = await this.houseCurrenciesService.getRates(houseId);

    const comprasPorLugar = this.calcComprasPorLugar(list?.items ?? [], rates, localCurrency?.currencyCode);
    const totalCompras = comprasPorLugar.reduce((s, c) => s + c.totalLocal, 0);
    const unconvertedItems = comprasPorLugar.reduce((s, c) => s + c.unconvertedItems, 0);
    const totalSalidas = salidas.reduce((s, e) => s + Number(e.amountLocal), 0);

    const resumenCategoria = this.calcResumen(salidas, totalCompras);

    // Outings (category Salidas) are compared with the budget's "Salidas" expense; everything
    // else goes to "other expenses". `salidas`/`totalSalidas` keep covering every manual expense
    // so older clients are unaffected.
    const outingRows = salidas.filter(e => e.category === OUTINGS_CATEGORY);
    const otherRows = salidas.filter(e => e.category !== OUTINGS_CATEGORY);
    const outingsTotal = round2(outingRows.reduce((s, e) => s + Number(e.amountLocal), 0));
    const outingsBudget = (await this.budgetService?.getOutingsBudget(houseId)) ?? null;

    // `monedas`: currency picker options for clients (mobile has no direct
    // houseId to call /houses/:houseId/currencies — see design.md "Currency
    // options on mobile").
    return {
      month,
      comprasMercado: comprasPorLugar,
      salidas: salidas.map(e => this.toFrontend(e)),
      outings: {
        items: outingRows.map(e => this.toFrontend(e)),
        total: outingsTotal,
        budget: outingsBudget,
        remaining: outingsBudget == null ? null : round2(outingsBudget - outingsTotal),
        exceeded: outingsBudget != null && outingsTotal > outingsBudget,
      },
      otros: {
        items: otherRows.map(e => this.toFrontend(e)),
        total: round2(otherRows.reduce((s, e) => s + Number(e.amountLocal), 0)),
      },
      resumenCategoria,
      totalCompras: Math.round(totalCompras * 100) / 100,
      totalSalidas: Math.round(totalSalidas * 100) / 100,
      total: Math.round((totalCompras + totalSalidas) * 100) / 100,
      unconvertedItems,
      monedaLocal: localCurrency?.currencyCode ?? 'CUP',
      // `tasa`: rate to the local currency (1 for the local one, null when unknown), so a client can
      // compare an expense in another currency with a budget in the local currency.
      monedas: houseCurrencies.map(c => ({ code: c.currencyCode, symbol: c.symbol, tasa: rates[c.currencyCode] ?? null })),
    };
  }

  private async loadOwned(id: string) {
    const row = await this.repo.findOne({ where: { id }, relations: { house: true } });
    return row ? { row, ownerHouseId: row.house?.id ?? null } : null;
  }

  async create(dto: any, houseId: string) {
    // A retried send of the same client id returns the outing already stored instead of duplicating it.
    const existing = await reuseByClientId(dto.id, houseId, (id) => this.loadOwned(id));
    if (existing) return { ...this.toFrontend(existing), budgetWarning: await this.outingsWarning(existing, houseId) };
    const normalized = this.withNormalizedDate(dto);
    const { monto, moneda } = this.normalizeAmount(normalized);
    const fecha = normalized.fecha;
    const { rate } = await this.houseCurrenciesService.resolveRateToLocal(
      houseId,
      moneda,
      fecha,
    );

    const expense = this.repo.create({
      ...(normalized.id ? { id: normalized.id } : {}),
      date:          fecha,
      description:   normalized.descripcion,
      category:      normalized.categoria ?? HouseholdCategory.SALIDAS,
      amount:        monto,
      currencyCode:  moneda,
      exchangeRate:  rate,
      amountLocal:   Math.round(monto * rate * 100) / 100,
      place:         normalized.lugar,
      notes:         normalized.notas,
      // S4: the stored month always derives from the record's own date; the
      // client-sent `mes` is accepted but never trusted.
      month:         this.monthOf(fecha),
      house:         { id: houseId } as any,
    });
    const saved = await saveOrReuse(
      () => this.repo.save(expense),
      async () => (normalized.id ? (await this.loadOwned(normalized.id))?.row ?? null : null),
    );
    return { ...this.toFrontend(saved), budgetWarning: await this.outingsWarning(saved, houseId) };
  }

  async update(id: string, houseId: string, dto: any) {
    const expense = await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!expense) throw new NotFoundException('Gasto no encontrado');

    const normalized = this.withNormalizedDate(dto);
    const { monto, moneda } = this.normalizeAmount(normalized, expense);
    const newDate = normalized.fecha ?? expense.date;

    // S8: only reconvert when amount, currency or date actually changed; an
    // edit that resends the same values (e.g. only changing notes) keeps the
    // stored snapshot frozen at its original rate.
    const recomputeNeeded =
      Number(monto) !== Number(expense.amount) ||
      moneda !== expense.currencyCode ||
      newDate !== String(expense.date);

    if (recomputeNeeded) {
      const { rate } = await this.houseCurrenciesService.resolveRateToLocal(
        houseId,
        moneda,
        newDate,
      );
      expense.amount = monto;
      expense.currencyCode = moneda;
      expense.exchangeRate = rate;
      expense.amountLocal = Math.round(monto * rate * 100) / 100;
    }

    Object.assign(expense, {
      date:        newDate,
      description: normalized.descripcion  ?? expense.description,
      category:    normalized.categoria    ?? expense.category,
      place:       normalized.lugar        ?? expense.place,
      notes:       normalized.notas        ?? expense.notes,
      // S4: month always follows the stored date, so changing `fecha` moves the
      // record to the right month and a client-sent `mes` can never desync it.
      month:       this.monthOf(newDate),
    });
    const saved = await this.repo.save(expense);
    return { ...this.toFrontend(saved), budgetWarning: await this.outingsWarning(saved, houseId) };
  }

  /**
   * Set when an outing leaves the month's outings above the budget's "Salidas" limit. It only
   * informs: the expense is always saved and the budget is never modified from here.
   */
  private async outingsWarning(
    expense: HouseholdExpense,
    houseId: string,
  ): Promise<{ budget: number; spent: number; exceededBy: number } | null> {
    if (expense.category !== OUTINGS_CATEGORY || !this.budgetService) return null;
    try {
      const budget = await this.budgetService.getOutingsBudget(houseId);
      if (budget == null) return null;
      const rows = await this.repo.find({ where: { house: { id: houseId }, month: expense.month } });
      const spent = round2(
        rows.filter(e => e.category === OUTINGS_CATEGORY).reduce((s, e) => s + Number(e.amountLocal), 0),
      );
      return spent > budget ? { budget, spent, exceededBy: round2(spent - budget) } : null;
    } catch {
      return null;
    }
  }

  async remove(id: string, houseId: string) {
    const expense = await this.repo.findOne({ where: { id, house: { id: houseId } } });
    if (!expense) throw new NotFoundException('Gasto no encontrado');
    await this.repo.remove(expense);
    return { message: 'Gasto eliminado' };
  }

  /**
   * Sums the local-currency snapshot (`amountLocal`) for a house's manual
   * expenses in a given month. Used by SummaryService — never re-converts
   * at read time, only sums the values already persisted at write time.
   */
  async sumLocalForMonth(houseId: string, month: string): Promise<number> {
    const salidas = await this.repo.find({ where: { house: { id: houseId }, month } });
    const total = salidas.reduce((s, e) => s + Number(e.amountLocal), 0);
    return Math.round(total * 100) / 100;
  }

  /**
   * Total local-currency spend registered in this module for a month:
   * manual Salidas (amountLocal snapshots) plus market purchases (Compras,
   * converted item by item with the house rates, exactly as getMonthData).
   * Used by SummaryService's real remaining-money block.
   */
  async sumLocalSpendingForMonth(houseId: string, month: string): Promise<number> {
    if (!houseId) return 0;
    const data = await this.getMonthData(houseId, month);
    return round2((Number(data.totalCompras) || 0) + (Number(data.totalSalidas) || 0));
  }

  /**
   * Normalizes the entered amount/currency from the request DTO, honoring
   * the deprecated `montoCUP` shim (legacy mobile builds): when `montoCUP`
   * is sent instead of `monto`, it is treated as an amount in CUP.
   *
   * @deprecated Remove the `montoCUP` branch once the minimum supported
   * mobile app version submits `monto`/`moneda` natively — see
   * create-household-expense.dto.ts for the paired DTO-side shim.
   *
   * TODO(open follow-up, design.md Open Questions): the exact minimum
   * supported mobile version that triggers this removal has not been
   * decided yet. Removing this branch before every installed mobile build
   * sends `monto`/`moneda` will break create/update for users on old
   * builds (their request will fall through to `monto: 0`).
   */
  private normalizeAmount(
    dto: any,
    existing?: HouseholdExpense,
  ): { monto: number; moneda: string } {
    if (dto.montoCUP !== undefined) {
      return { monto: Number(dto.montoCUP), moneda: 'CUP' };
    }
    if (dto.monto !== undefined) {
      return { monto: Number(dto.monto), moneda: dto.moneda ?? existing?.currencyCode ?? 'CUP' };
    }
    return {
      monto: existing ? Number(existing.amount) : 0,
      moneda: dto.moneda ?? existing?.currencyCode ?? 'CUP',
    };
  }

  // S4: stored dates are always the Havana calendar date (YYYY-MM-DD).
  private withNormalizedDate(dto: any): any {
    if (typeof dto?.fecha !== 'string' || dto.fecha === '') return dto;
    return { ...dto, fecha: normalizeDateToAppTimezone(dto.fecha) };
  }

  /** YYYY-MM of a stored YYYY-MM-DD date. */
  private monthOf(fecha: string): string {
    return String(fecha ?? '').slice(0, 7);
  }

  private toFrontend(e: HouseholdExpense) {
    return {
      id:          e.id,
      fecha:       e.date,
      descripcion: e.description,
      categoria:   e.category,
      // Original category of an expense moved to Salidas by the cleanup (null otherwise).
      categoriaOriginal: e.legacyCategory ?? null,
      monto:       e.amount,
      moneda:      e.currencyCode,
      montoLocal:  e.amountLocal,
      tasaCambio:  e.exchangeRate,
      // @deprecated kept for legacy mobile builds — equals montoLocal now.
      montoCUP:    e.amountLocal,
      lugar:       e.place,
      notas:       e.notes ?? null,
      mes:         e.month,
      createdAt:   e.createdAt,
    };
  }

  /**
   * Groups market purchase items by place in the house local currency. Uses
   * each item's stored `amountLocal` snapshot (S7) so past months never
   * change when rates update; only rows without a snapshot (legacy/
   * pre-backfill or written with no rate) fall back to read-time conversion
   * with `rates` (code → rate to local, null when unknown). Items whose
   * currency has no rate are excluded from the total and counted in
   * `unconvertedItems`. NULL-snapshot rows stay in the total through the
   * fallback and are not labeled "estimado": the API has no estimated-flag
   * pattern, so no UI change is made (documented S8/T8 decision).
   * `totalCUP` is kept as a legacy alias of `totalLocal`.
   */
  private calcComprasPorLugar(
    items: PurchaseItem[],
    rates: Record<string, number | null>,
    localCode?: string,
  ) {
    const map: Record<string, { total: number; unconverted: number }> = {};
    items.forEach(item => {
      const lugar = item.lugar?.trim() || 'Sin especificar';
      const entry = (map[lugar] ??= { total: 0, unconverted: 0 });
      if (item.amountLocal != null) {
        entry.total += Number(item.amountLocal);
        return;
      }
      const code = item.currency || localCode;
      const rate = code && code === localCode ? 1 : code ? rates[code] : undefined;
      if (!rate || rate <= 0) {
        entry.unconverted += 1;
        return;
      }
      entry.total += Number(item.unitPrice || 0) * Number(item.quantity || 0) * rate;
    });
    const today = todayInAppTimezone();
    return Object.entries(map).map(([lugar, { total, unconverted }]) => {
      const totalLocal = Math.round(total * 100) / 100;
      return {
        fecha:    today,
        descripcion: `Compra en ${lugar}`,
        categoria:   'Comida',
        lugar,
        totalLocal,
        totalCUP: totalLocal,
        unconvertedItems: unconverted,
      };
    });
  }

  private calcResumen(salidas: HouseholdExpense[], totalCompras: number) {
    const byCategory: Record<string, number> = {};
    CATEGORIES.forEach(c => (byCategory[c] = 0));
    byCategory['Comida'] = Math.round(totalCompras * 100) / 100;
    salidas.forEach(e => {
      byCategory[e.category] = (byCategory[e.category] ?? 0) + Number(e.amountLocal);
    });
    return Object.entries(byCategory)
      .map(([categoria, totalCUP]) => ({ categoria, totalCUP: Math.round(totalCUP * 100) / 100 }))
      .filter(c => c.totalCUP > 0);
  }

  private emptyMonth(month: string) {
    return {
      month, comprasMercado: [], salidas: [], resumenCategoria: [],
      outings: { items: [], total: 0, budget: null, remaining: null, exceeded: false },
      otros: { items: [], total: 0 },
      totalCompras: 0, totalSalidas: 0, total: 0, unconvertedItems: 0,
      monedaLocal: 'CUP', monedas: [],
    };
  }
}
