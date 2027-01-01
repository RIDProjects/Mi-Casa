import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { HouseCurrency } from '../database/entities/house-currency.entity';
import { ExchangeRate } from '../database/entities/exchange-rate.entity';
import { House } from '../database/entities/house.entity';
import { todayInAppTimezone } from '../common/dates';

/** Smallest storable rate (column scale is 12). */
const MIN_RATE = 0.000000000001;

/** numeric(12,2) and numeric(14,2) maxima used by the conversion columns. */
const MAX_MONEY_12_2 = 9999999999.99;
const MAX_MONEY_14_2 = 999999999999.99;
// numeric(24,12) maximum; in IEEE-754 double it evaluates to 1e12.
const MAX_RATE_24_12 = 1e12;
const MISSING_RATE_MESSAGE_LIMIT = 10;

/** A rate row loaded from `exchange_rates` for the S9 conversion plan. */
export interface LocalRateEntry {
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  date: string;
}

/**
 * S9 conversion factor: how many units of `toCode` one unit of `fromCode` is
 * worth on `onDate`. Same dated precedence as the snapshot lookups (S8, commit
 * d69fe48 / `resolveSnapshotRate`), but choosing the newest date across BOTH
 * directions (direct and inverse, tie -> direct):
 *   1. newest dated rate on/before `onDate` (direct vs inverse by date, tie direct),
 *   2. ONLY as a last resort the earliest dated rate after `onDate` (direct vs
 *      inverse by date, tie direct),
 *   3. null when no rate exists at all (never a fabricated 1).
 */
export function resolveConversionFactor(
  rates: LocalRateEntry[],
  fromCode: string,
  toCode: string,
  onDate: string,
): number | null {
  if (fromCode === toCode) return 1;
  const usable = rates.filter((r) => Number(r.rate) > 0);
  const direct = usable
    .filter((r) => r.fromCurrency === fromCode && r.toCurrency === toCode)
    .sort((a, b) => a.date.localeCompare(b.date));
  const inverse = usable
    .filter((r) => r.fromCurrency === toCode && r.toCurrency === fromCode)
    .sort((a, b) => a.date.localeCompare(b.date));
  const lastOnOrBefore = (list: LocalRateEntry[]): LocalRateEntry | null => {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].date <= onDate) return list[i];
    }
    return null;
  };
  const firstAfter = (list: LocalRateEntry[]): LocalRateEntry | null =>
    list.find((r) => r.date > onDate) ?? null;

  // Choose by date across BOTH directions (direct and inverse), tie -> direct.
  // A stale direct row must never beat a newer inverse row (or vice versa).
  const directBefore = lastOnOrBefore(direct);
  const inverseBefore = lastOnOrBefore(inverse);
  if (directBefore || inverseBefore) {
    if (directBefore && inverseBefore) {
      if (inverseBefore.date > directBefore.date) return 1 / Number(inverseBefore.rate);
      return Number(directBefore.rate); // direct wins ties
    }
    return directBefore ? Number(directBefore.rate) : 1 / Number(inverseBefore!.rate);
  }

  const directAfter = firstAfter(direct);
  const inverseAfter = firstAfter(inverse);
  if (directAfter || inverseAfter) {
    if (directAfter && inverseAfter) {
      if (inverseAfter.date < directAfter.date) return 1 / Number(inverseAfter.rate);
      return Number(directAfter.rate); // direct wins ties
    }
    return directAfter ? Number(directAfter.rate) : 1 / Number(inverseAfter!.rate);
  }
  return null;
}

/**
 * Latest `from → to` factor across all dates, considering both the direct
 * pair and its inverse. The newest DATE wins regardless of direction; on a
 * same-date tie the direct row wins. Returning 1 / inverse.rate keeps the
 * derived "today" rate consistent with `resolveConversionFactor`.
 */
function latestRateOf(rates: LocalRateEntry[], from: string, to: string): number | null {
  if (from === to) return 1;
  const usable = rates.filter((r) => Number(r.rate) > 0);
  let best: { date: string; direct: boolean; value: number } | null = null;
  for (const r of usable) {
    let candidate: { date: string; direct: boolean; value: number } | null = null;
    if (r.fromCurrency === from && r.toCurrency === to) {
      candidate = { date: r.date, direct: true, value: Number(r.rate) };
    } else if (r.fromCurrency === to && r.toCurrency === from) {
      candidate = { date: r.date, direct: false, value: 1 / Number(r.rate) };
    }
    if (!candidate) continue;
    if (
      !best ||
      candidate.date > best.date ||
      (candidate.date === best.date && candidate.direct && !best.direct)
    ) {
      best = candidate;
    }
  }
  return best ? best.value : null;
}

interface PlannedUpdate {
  table: string;
  id: string;
  values: Record<string, any>;
}

export const CURRENCY_META: Record<
  string,
  { name: string; symbol: string; locale: string }
> = {
  CUP: { name: 'Peso Cubano', symbol: '$', locale: 'es-CU' },
  USD: { name: 'Dólar Estadounidense', symbol: 'US$', locale: 'en-US' },
  EUR: { name: 'Euro', symbol: '€', locale: 'es-ES' },
  ARS: { name: 'Peso Argentino', symbol: '$', locale: 'es-AR' },
  MXN: { name: 'Peso Mexicano', symbol: '$', locale: 'es-MX' },
  CLP: { name: 'Peso Chileno', symbol: '$', locale: 'es-CL' },
  COP: { name: 'Peso Colombiano', symbol: '$', locale: 'es-CO' },
  PEN: { name: 'Sol Peruano', symbol: 'S/', locale: 'es-PE' },
  BRL: { name: 'Real Brasileño', symbol: 'R$', locale: 'pt-BR' },
  GBP: { name: 'Libra Esterlina', symbol: '£', locale: 'en-GB' },
};

@Injectable()
export class HouseCurrenciesService {
  private readonly logger = new Logger(HouseCurrenciesService.name);

  constructor(
    @InjectRepository(HouseCurrency)
    private repo: Repository<HouseCurrency>,
    @InjectRepository(ExchangeRate)
    private ratesRepo: Repository<ExchangeRate>,
    private dataSource: DataSource,
  ) {}

  async findByHouse(houseId: string): Promise<HouseCurrency[]> {
    return this.repo.find({
      where: { house: { id: houseId }, isActive: true },
      order: { isLocal: 'DESC', currencyCode: 'ASC' },
    });
  }

  async add(
    houseId: string,
    dto: {
      currencyCode: string;
      currencyName: string;
      symbol: string;
      locale?: string;
      isLocal?: boolean;
    },
  ): Promise<HouseCurrency> {
    return this.dataSource.transaction(async (manager) => {
      if (dto.isLocal) {
        // Changing the local currency of a house that already has one needs
        // the rate rebase done by `setLocal` — not a bare flag flip.
        const currentLocal = await manager.findOne(HouseCurrency, {
          where: { house: { id: houseId }, isLocal: true },
        });
        if (currentLocal && currentLocal.currencyCode !== dto.currencyCode) {
          throw new BadRequestException(
            'La casa ya tiene una moneda local. Agrega la moneda y usa "Hacer local" para cambiarla',
          );
        }
      }
      const currency = manager.create(HouseCurrency, {
        ...dto,
        house: { id: houseId },
      });
      return manager.save(HouseCurrency, currency);
    });
  }

  /**
   * Makes `currencyId` the house's local currency (L1), converting EVERY
   * persisted amount that was expressed in the previous local currency (L0)
   * with the rate L0→L1 of each record's own date (S9: user choice "Convertir
   * todo al cambiarla"), atomically inside this one DB transaction:
   *
   *  - the table/column/date inventory lives in `convertAllToNewLocal`;
   *  - amounts in a foreign currency keep their own amount and currency: only
   *    their local snapshot and their rate to the local currency are recomputed;
   *  - a missing L0→L1 rate aborts the WHOLE change with a Spanish 400 that
   *    lists what is missing (the transaction rolls back, flags included);
   *  - when every needed rate exists, all converted rows, the derived rates
   *    (L0→L1, X→L1 dated today) and the `isLocal` flags are written in the
   *    same transaction.
   *
   * Audit: the schema has no audit table, so the conversion is logged with the
   * Nest logger (old/new currency, number of converted amounts per table).
   *
   * Concurrency: the house row is locked first (serializes switches), then the
   * `isLocal` flags are flipped BEFORE reading/converting rows, so any writer
   * that resolves the local currency with a transaction manager and holds the
   * `FOR SHARE` lock on the old local row blocks until this transaction commits
   * (and a writer already holding it forces this transaction to wait before
   * converting, so its row is converted too). Converted rows are then locked
   * with `SELECT ... FOR UPDATE` in a fixed table order before reading their
   * current values, so a concurrent committed edit is never overwritten with a
   * stale value.
   *
   * Idempotent: switching to the currency that is already local is a no-op, and
   * switching to a different row with the same code as the current local
   * (L1 == L0) is refused with a 400 instead of flipping flags without
   * converting anything.
   *
   * Rates are stored with scale 12 (numeric 24,12), so small inverse rates
   * (1 CUP = 0.001092896175 USD) keep their precision. A converted rate that
   * would round to 0 is clamped to the smallest representable value,
   * 0.000000000001, because a 0 rate would zero out amounts and break divisions.
   */
  async setLocal(houseId: string, currencyId: string): Promise<HouseCurrency> {
    return this.dataSource.transaction(async (manager) => {
      // Serialize concurrent switches on the same house: the second caller
      // blocks here until the first commits, then re-reads the (already
      // switched) local currency below and takes the "already local" no-op.
      const house = await manager.findOne(House, {
        where: { id: houseId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!house) throw new NotFoundException('Casa no encontrada');

      const target = await manager.findOne(HouseCurrency, {
        where: { id: currencyId, house: { id: houseId } },
      });
      if (!target) throw new NotFoundException('Moneda no encontrada');

      const current = await manager.findOne(HouseCurrency, {
        where: { house: { id: houseId }, isLocal: true },
        order: { createdAt: 'ASC' },
      });

      if (current && current.id === target.id) return target;

      if (current && current.currencyCode === target.currencyCode) {
        // L1 == L0 on a different row: there is nothing to convert and no way
        // to tell which row the house really uses — refuse instead of flipping
        // flags on the wrong row.
        throw new BadRequestException(
          `La moneda ${target.currencyCode} ya es la moneda local de la casa`,
        );
      }

      // Flip the flags first inside this transaction: acquiring the row lock on
      // the house currencies serializes against writers that resolve the local
      // currency with a FOR SHARE lock (once they pass their transaction
      // manager). Any error below rolls the whole transaction back, flags too.
      await manager.update(HouseCurrency, { house: { id: houseId } }, { isLocal: false });
      await manager.update(
        HouseCurrency,
        { id: currencyId, house: { id: houseId } },
        { isLocal: true },
      );

      if (current) {
        await this.convertAllToNewLocal(
          manager,
          houseId,
          current.currencyCode,
          target.currencyCode,
        );
      }

      return { ...target, isLocal: true } as HouseCurrency;
    });
  }

  /**
   * S9 conversion inventory (old local L0 → new local L1). Each row is
   * converted with the L0→L1 rate of its own date, resolved with
   * `resolveConversionFactor` (newest date on/before the record date across
   * direct and inverse, tie direct; earliest later rate only as a last resort).
   * Every converted table is read with `SELECT ... FOR UPDATE` in this fixed
   * order before computing new values, so concurrent committed edits are seen
   * and never overwritten with stale values.
   *
   * | table / columns                                                  | date used                              |
   * | ---------------------------------------------------------------- | -------------------------------------- |
   * | transactions.amount + snapshot (local rows keep original)        | record `date`                          |
   * | household_expenses.amountLocal, .exchangeRate (amount unchanged) | record `date`                         |
   * | purchase_items.amountLocal, .exchangeRate (unitPrice unchanged) | item `createdAt` (America/Havana, T7)  |
   * | debts.amount, .minimumPayment, .monthlyPayment                   | hoy (present balance/terms)            |
   * | debt_payments.amount                                            | payment `createdAt` (America/Havana)   |
   * | credit_cards.currentBalance, .creditLimit, .minimumPayment      | hoy (present balance)                  |
   * | loans.initialDebt, .currentDebt, .monthlyPayment                | hoy (present balance)                  |
   * | cuotas.totalAmount, .installmentAmount                          | `startDate`                            |
   * | savings_goals.goalAmount, .currentSavings                      | hoy (present target/balance)           |
   * | emergency_funds.currentBalance, expense_categories.monthlyAmount | hoy (present balances/targets)        |
   * | assets.value                                                    | hoy (present value)                    |
   * | investments.amount/currency                                     | NOT converted (explicit denomination)  |
   * | net_worth_snapshots.totalAssets, .totalLiabilities, .netWorth   | `snapshotDate`                         |
   * | installment_confirmations.amount_local                          | pending: hoy; confirmed/dismissed: `createdAt` |
   * | recurring_transactions.amount                                   | hoy (template for current/future)      |
   * | budget_expenses.amount, income_sources.amount (only currencyCode NULL) | hoy (present plan)              |
   * | purchase_lists.budget (only localCurrencyCode NULL or L0)       | hoy (present list budget)              |
   *
   * Rows honestly labelled with their own foreign currency are untouched;
   * purchase_items with a NULL snapshot (legacy unresolved) stay NULL.
   * Notification texts and installment_confirmations.payment_reference stay
   * as historical text/JSON and are intentionally not rewritten (they record
   * what was sent/paid in the old currency at that moment).
   */
  private async convertAllToNewLocal(
    manager: EntityManager,
    houseId: string,
    oldCode: string,
    newCode: string,
  ): Promise<void> {
    const today = todayInAppTimezone();
    const rateRows =
      (await manager.find(ExchangeRate, { where: { house: { id: houseId } } })) ?? [];
    const rates: LocalRateEntry[] = rateRows.map((r) => ({
      fromCurrency: r.fromCurrency,
      toCurrency: r.toCurrency,
      rate: Number(r.rate),
      date: String(r.date).slice(0, 10),
    }));

    const factorCache = new Map<string, number | null>();
    const factorAt = (date: string): number | null => {
      if (!factorCache.has(date)) {
        factorCache.set(date, resolveConversionFactor(rates, oldCode, newCode, date));
      }
      return factorCache.get(date) ?? null;
    };

    const planned: PlannedUpdate[] = [];
    const missing = new Map<string, { label: string; date: string }>();
    const has = (value: any): boolean => value !== null && value !== undefined;
    const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
    const roundRate = (n: number): number => Math.max(Number(n.toFixed(12)), MIN_RATE);
    const onlyChanges = (row: any, proposed: Record<string, any>): Record<string, any> => {
      const changed: Record<string, any> = {};
      for (const [column, value] of Object.entries(proposed)) {
        if (value === null) {
          if (row[column] !== null && row[column] !== undefined) changed[column] = null;
          continue;
        }
        const currentValue = row[column];
        if (
          currentValue === null ||
          currentValue === undefined ||
          Number(currentValue) !== Number(value)
        ) {
          changed[column] = value;
        }
      }
      return changed;
    };
    const push = (table: string, id: string, values: Record<string, any>): void => {
      if (Object.keys(values).length > 0) planned.push({ table, id, values });
    };
    const convertRow = (
      table: string,
      label: string,
      id: string,
      date: string,
      build: (factor: number) => Record<string, any>,
    ): void => {
      const factor = factorAt(date);
      if (factor === null) {
        missing.set(`${label}|${date}`, { label, date });
        return;
      }
      push(table, id, build(factor));
    };
    const rowsOf = async (sql: string): Promise<any[]> => {
      const rows = await manager.query(sql, [houseId]);
      return Array.isArray(rows) ? rows : [];
    };
    const money = (row: any, column: string, factor: number): number =>
      round2(Number(row[column]) * factor);
    const rateOf = (row: any, column: string, factor: number): number =>
      roundRate(Number(row[column]) * factor);

    // 1) Movimientos: local `amount` with the record date rate; foreign
    //    `originalAmount`/`currencyCode` kept; `exchangeRate` recomputed to the
    //    new local currency. Local rows without their own currency keep their
    //    exact original: currencyCode = old local, originalAmount = old amount
    //    and exchangeRate = factor, so switching back restores them exactly.
    //    Rows whose currency is already the new local become plain local rows
    //    (all three snapshot columns NULL, invariant "all three null for local").
    for (const row of await rowsOf(
      `SELECT "id", "date"::text AS rec_date, "amount", "originalAmount", "currencyCode", "exchangeRate"
         FROM "transactions" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('transactions', 'movimientos', row.id, String(row.rec_date), (factor) => {
        if (row.currencyCode === newCode) {
          return onlyChanges(row, {
            amount: round2(Number(has(row.originalAmount) ? row.originalAmount : row.amount)),
            originalAmount: null,
            currencyCode: null,
            exchangeRate: null,
          });
        }
        if (!has(row.currencyCode)) {
          const oldAmount = round2(Number(row.amount));
          return onlyChanges(row, {
            amount: round2(oldAmount * factor),
            originalAmount: oldAmount,
            currencyCode: oldCode,
            exchangeRate: roundRate(factor),
          });
        }
        const proposed: Record<string, any> = { amount: money(row, 'amount', factor) };
        if (has(row.exchangeRate)) proposed.exchangeRate = rateOf(row, 'exchangeRate', factor);
        return onlyChanges(row, proposed);
      });
    }

    // 2) Salidas (household_expenses): `amount`/`currencyCode` untouched;
    //    `amountLocal`/`exchangeRate` converted with the record date.
    for (const row of await rowsOf(
      `SELECT "id", "date"::text AS rec_date, "amount", "currencyCode", "amountLocal", "exchangeRate"
         FROM "household_expenses" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('household_expenses', 'salidas del hogar', row.id, String(row.rec_date), (factor) => {
        if (row.currencyCode === newCode) {
          return onlyChanges(row, {
            amountLocal: round2(Number(row.amount)),
            exchangeRate: 1,
          });
        }
        return onlyChanges(row, {
          amountLocal: money(row, 'amountLocal', factor),
          exchangeRate: rateOf(row, 'exchangeRate', factor),
        });
      });
    }

    // 3) Compra items (S7/T7): snapshot (`amountLocal`/`exchangeRate`) with the
    //    item date (`createdAt` in America/Havana, same rule as the T7
    //    backfill). Items whose `currency` is NULL were implicitly in the old
    //    local currency: they are labelled with `oldCode` so their `unitPrice`
    //    is never read as the new local currency. Items already in the new
    //    local need no rate: `amountLocal = quantity * unitPrice`. Legacy NULL
    //    snapshots stay NULL.
    for (const row of await rowsOf(
      `SELECT pi."id",
              to_char(pi."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Havana', 'YYYY-MM-DD') AS rec_date,
              pi."quantity", pi."unitPrice", pi."currency", pi."amountLocal", pi."exchangeRate"
         FROM "purchase_items" pi
         JOIN "purchase_lists" pl ON pl."id" = pi."list_id"
        WHERE pl."house_id" = $1 FOR UPDATE OF pi`,
    )) {
      if (!has(row.amountLocal)) continue;
      if (row.currency === newCode) {
        push(
          'purchase_items',
          row.id,
          onlyChanges(row, {
            amountLocal: round2(Number(row.quantity) * Number(row.unitPrice)),
            exchangeRate: 1,
          }),
        );
        continue;
      }
      convertRow('purchase_items', 'productos de Compra', row.id, String(row.rec_date), (factor) => {
        const proposed: Record<string, any> = { amountLocal: money(row, 'amountLocal', factor) };
        if (has(row.exchangeRate)) proposed.exchangeRate = rateOf(row, 'exchangeRate', factor);
        if (!has(row.currency)) proposed.currency = oldCode;
        return onlyChanges(row, proposed);
      });
    }

    // 4) Deudas: present balance and present payment terms -> today.
    for (const row of await rowsOf(
      `SELECT "id", "amount", "minimumPayment", "monthlyPayment" FROM "debts" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('debts', 'deudas', row.id, today, (factor) => {
        const proposed: Record<string, any> = { amount: money(row, 'amount', factor) };
        if (has(row.minimumPayment)) proposed.minimumPayment = money(row, 'minimumPayment', factor);
        if (has(row.monthlyPayment)) proposed.monthlyPayment = money(row, 'monthlyPayment', factor);
        return onlyChanges(row, proposed);
      });
    }

    // 5) Abonos de deuda: historical payment -> its `createdAt` date (Havana).
    for (const row of await rowsOf(
      `SELECT dp."id",
              to_char(dp."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Havana', 'YYYY-MM-DD') AS rec_date,
              dp."amount"
         FROM "debt_payments" dp
         JOIN "debts" d ON d."id" = dp."debt_id"
        WHERE d."house_id" = $1 FOR UPDATE OF dp`,
    )) {
      convertRow('debt_payments', 'abonos de deudas', row.id, String(row.rec_date), (factor) =>
        onlyChanges(row, { amount: money(row, 'amount', factor) }),
      );
    }

    // 6) Tarjetas: present balance/limit/minimum -> today.
    for (const row of await rowsOf(
      `SELECT "id", "currentBalance", "creditLimit", "minimumPayment" FROM "credit_cards" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('credit_cards', 'tarjetas', row.id, today, (factor) => {
        const proposed: Record<string, any> = {
          currentBalance: money(row, 'currentBalance', factor),
          creditLimit: money(row, 'creditLimit', factor),
        };
        if (has(row.minimumPayment)) proposed.minimumPayment = money(row, 'minimumPayment', factor);
        return onlyChanges(row, proposed);
      });
    }

    // 7) Préstamos: present debt/payment -> today (initialDebt too, so the
    //    paid-progress ratio stays in one currency at one rate).
    for (const row of await rowsOf(
      `SELECT "id", "initialDebt", "currentDebt", "monthlyPayment" FROM "loans" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('loans', 'préstamos', row.id, today, (factor) =>
        onlyChanges(row, {
          initialDebt: money(row, 'initialDebt', factor),
          currentDebt: money(row, 'currentDebt', factor),
          monthlyPayment: money(row, 'monthlyPayment', factor),
        }),
      );
    }

    // 8) Cuotas: amounts were fixed on the purchase date -> `startDate`.
    for (const row of await rowsOf(
      `SELECT "id", "startDate"::text AS rec_date, "totalAmount", "installmentAmount" FROM "cuotas" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('cuotas', 'cuotas', row.id, String(row.rec_date), (factor) =>
        onlyChanges(row, {
          totalAmount: money(row, 'totalAmount', factor),
          installmentAmount: money(row, 'installmentAmount', factor),
        }),
      );
    }

    // 9) Metas de ahorro: present target/balance -> today.
    for (const row of await rowsOf(
      `SELECT "id", "goalAmount", "currentSavings" FROM "savings_goals" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('savings_goals', 'metas de ahorro', row.id, today, (factor) =>
        onlyChanges(row, {
          goalAmount: money(row, 'goalAmount', factor),
          currentSavings: money(row, 'currentSavings', factor),
        }),
      );
    }

    // 10) Fondo de emergencia (balance and its monthly category targets) -> today.
    for (const row of await rowsOf(
      `SELECT "id", "currentBalance" FROM "emergency_funds" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('emergency_funds', 'fondo de emergencia', row.id, today, (factor) =>
        onlyChanges(row, { currentBalance: money(row, 'currentBalance', factor) }),
      );
    }
    for (const row of await rowsOf(
      `SELECT ec."id", ec."monthlyAmount"
         FROM "expense_categories" ec
         JOIN "emergency_funds" ef ON ef."id" = ec."fund_id"
        WHERE ef."house_id" = $1 FOR UPDATE OF ec`,
    )) {
      convertRow('expense_categories', 'categorías del fondo', row.id, today, (factor) =>
        onlyChanges(row, { monthlyAmount: money(row, 'monthlyAmount', factor) }),
      );
    }

    // 11) Activos: present value -> today.
    for (const row of await rowsOf(
      `SELECT "id", "value" FROM "assets" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('assets', 'activos', row.id, today, (factor) =>
        onlyChanges(row, { value: money(row, 'value', factor) }),
      );
    }

    // 12) Inversiones: `investments.currency` is the explicit denomination of
    //     the holding, so changing the house local currency does NOT convert
    //     or relabel them. A USD investment stays USD 50 even while USD is the
    //     house local and after switching back to CUP (and a CUP investment
    //     stays honestly labelled CUP instead of becoming "new local").
    //     This table has no original-currency columns to keep apart from the
    //     explicit `currency`, and S9's conversion list excludes investments.

    // 13) Patrimonio (snapshots): converted with `snapshotDate`.
    for (const row of await rowsOf(
      `SELECT "id", "snapshotDate"::text AS rec_date, "totalAssets", "totalLiabilities", "netWorth" FROM "net_worth_snapshots" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('net_worth_snapshots', 'patrimonio', row.id, String(row.rec_date), (factor) =>
        onlyChanges(row, {
          totalAssets: money(row, 'totalAssets', factor),
          totalLiabilities: money(row, 'totalLiabilities', factor),
          netWorth: money(row, 'netWorth', factor),
        }),
      );
    }

    // 14) Recordatorios de cuotas (T10): pending reminders are converted with
    //     the SAME today rate as their obligation's current balance; confirmed
    //     or dismissed reminders are historical and keep their due-date rate
    //     (`createdAt` in America/Havana). Notification texts and
    //     `payment_reference` JSON remain historical text/JSON untouched.
    for (const row of await rowsOf(
      `SELECT "id", "status",
              to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Havana', 'YYYY-MM-DD') AS rec_date,
              "amount_local"
         FROM "installment_confirmations"
        WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      const date = row.status === 'pending' ? today : String(row.rec_date);
      convertRow('installment_confirmations', 'recordatorios de cuotas', row.id, date, (factor) =>
        onlyChanges(row, { amount_local: money(row, 'amount_local', factor) }),
      );
    }

    // 15) Recurrentes: template for the current/future months -> today.
    for (const row of await rowsOf(
      `SELECT "id", "amount" FROM "recurring_transactions" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      convertRow('recurring_transactions', 'transacciones recurrentes', row.id, today, (factor) =>
        onlyChanges(row, { amount: money(row, 'amount', factor) }),
      );
    }

    // 16) Líneas de presupuesto e ingresos: only the lines stored implicitly in
    //     the local currency (currencyCode NULL) are converted; lines with
    //     their own currencyCode stay. Present plan -> today.
    for (const row of await rowsOf(
      `SELECT be."id", be."amount", be."currencyCode"
         FROM "budget_expenses" be
         JOIN "budget_categories" bc ON bc."id" = be."category_id"
         JOIN "budgets" b ON b."id" = bc."budget_id"
        WHERE b."house_id" = $1 FOR UPDATE OF be`,
    )) {
      if (has(row.currencyCode)) continue;
      convertRow('budget_expenses', 'líneas de presupuesto', row.id, today, (factor) =>
        onlyChanges(row, { amount: money(row, 'amount', factor) }),
      );
    }
    for (const row of await rowsOf(
      `SELECT i."id", i."amount", i."currencyCode"
         FROM "income_sources" i
         JOIN "budgets" b ON b."id" = i."budget_id"
        WHERE b."house_id" = $1 FOR UPDATE OF i`,
    )) {
      if (has(row.currencyCode)) continue;
      convertRow('income_sources', 'fuentes de ingreso', row.id, today, (factor) =>
        onlyChanges(row, { amount: money(row, 'amount', factor) }),
      );
    }

    // 17) Listas de compra: the stored budget is implicit local when
    //     localCurrencyCode is NULL (or still the old local). Lists with
    //     another currency stay. Present list budget -> today.
    for (const row of await rowsOf(
      `SELECT "id", "budget", "localCurrencyCode" FROM "purchase_lists" WHERE "house_id" = $1 FOR UPDATE`,
    )) {
      if (has(row.localCurrencyCode) && row.localCurrencyCode !== oldCode) continue;
      convertRow('purchase_lists', 'listas de compra', row.id, today, (factor) => {
        const proposed: Record<string, any> = { budget: money(row, 'budget', factor) };
        if (row.localCurrencyCode === oldCode) proposed.localCurrencyCode = newCode;
        return onlyChanges(row, proposed);
      });
    }

    if (missing.size > 0) {
      const all = [...missing.values()];
      const shown = all.slice(0, MISSING_RATE_MESSAGE_LIMIT);
      const extra = all.length - shown.length;
      const detail =
        shown
          .map((m) => `${m.label} (${m.date === today ? `hoy ${m.date}` : m.date})`)
          .join(', ') + (extra > 0 ? ` y ${extra} más` : '');
      throw new BadRequestException(
        `No se puede cambiar la moneda local de ${oldCode} a ${newCode}: falta la tasa de cambio ${oldCode} → ${newCode} para convertir: ${detail}`,
      );
    }

    // Validate numeric(12,2)/(14,2) limits before writing anything: an
    // overflow must be a Spanish 400, never a raw Postgres 500.
    for (const update of planned) {
      for (const [column, value] of Object.entries(update.values)) {
        if (value === null || value === undefined) continue;
        if (typeof value !== 'number' && typeof value !== 'string') continue;
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) continue;
        const max =
          update.table === 'net_worth_snapshots'
            ? MAX_MONEY_14_2
            : column === 'exchangeRate'
              ? MAX_RATE_24_12
              : MAX_MONEY_12_2;
        if (Math.abs(numeric) > max) {
          throw new BadRequestException(
            `El importe convertido es demasiado grande para la moneda local ${newCode}`,
          );
        }
      }
    }

    try {
      for (const update of planned) {
        const columns = Object.keys(update.values);
        const assignments = columns.map((column, index) => `"${column}" = $${index + 2}`).join(', ');
        await manager.query(`UPDATE "${update.table}" SET ${assignments} WHERE "id" = $1`, [
          update.id,
          ...columns.map((column) => update.values[column]),
        ]);
      }

      await this.saveDerivedRates(manager, houseId, oldCode, newCode, rates, today);
    } catch (error: any) {
      if (
        error?.code === '22003' ||
        /numeric field overflow|numeric value out of range/i.test(String(error?.message ?? ''))
      ) {
        throw new BadRequestException(
          `El importe convertido es demasiado grande para la moneda local ${newCode}`,
        );
      }
      throw error;
    }

    const counts = new Map<string, number>();
    for (const update of planned) {
      counts.set(update.table, (counts.get(update.table) ?? 0) + 1);
    }
    const detail =
      counts.size > 0
        ? [...counts.entries()].map(([table, n]) => `${table}=${n}`).join(', ')
        : 'sin importes que convertir';
    this.logger.log(
      `Moneda local de la casa ${houseId} cambiada: ${oldCode} → ${newCode}; ${planned.length} importes convertidos con la tasa de la fecha de cada registro (${detail})`,
    );
  }

  /**
   * Rates for the currencies that survive the switch, dated today:
   *   - X→L1 = rate(X→L0) * factorToday, where factorToday is the SAME
   *     L0→L1 factor (newest date across direct/inverse, tie direct) used for
   *     today's conversions,
   *   - L0→L1 = factorToday.
   * A rate the user already saved for the same pair and today is kept (never
   * overwritten) and, because the selector above already considers it, is the
   * one used for today's conversions.
   */
  private async saveDerivedRates(
    manager: EntityManager,
    houseId: string,
    oldCode: string,
    newCode: string,
    rates: LocalRateEntry[],
    today: string,
  ): Promise<void> {
    const factorToday = resolveConversionFactor(rates, oldCode, newCode, today);
    if (factorToday === null) return;

    const currencies =
      (await manager.find(HouseCurrency, {
        where: { house: { id: houseId }, isActive: true },
      })) ?? [];

    for (const other of currencies) {
      if (other.currencyCode === oldCode || other.currencyCode === newCode) continue;
      const rateXO = latestRateOf(rates, other.currencyCode, oldCode);
      if (rateXO === null) continue;
      await this.saveRateForDate(
        manager,
        houseId,
        other.currencyCode,
        newCode,
        rateXO * factorToday,
        today,
      );
    }
    await this.saveRateForDate(manager, houseId, oldCode, newCode, factorToday, today);
  }

  private async saveRateForDate(
    manager: EntityManager,
    houseId: string,
    from: string,
    to: string,
    rate: number,
    date: string,
  ): Promise<void> {
    const rounded = Math.max(Number(rate.toFixed(12)), MIN_RATE);
    const existing = await manager.findOne(ExchangeRate, {
      where: { house: { id: houseId }, fromCurrency: from, toCurrency: to, date },
    });
    // Keep a rate the user already saved for the same pair and date.
    if (existing) return;
    const row = manager.create(ExchangeRate, {
      fromCurrency: from,
      toCurrency: to,
      rate: rounded,
      date,
      house: { id: houseId },
    });
    await manager.save(ExchangeRate, row);
  }

  async remove(houseId: string, currencyId: string): Promise<void> {
    const c = await this.repo.findOne({
      where: { id: currencyId, house: { id: houseId } },
    });
    if (!c) throw new NotFoundException('Moneda no encontrada');
    if (c.isLocal)
      throw new BadRequestException('No se puede eliminar la moneda local');
    await this.repo.remove(c);
  }

  /**
   * House local currency lookup. When a transaction `manager` is passed the
   * local-currency row is locked FOR SHARE (`pessimistic_read`), so a money
   * writer that resolves the local currency and writes the movement in the
   * same transaction serializes with `setLocal`'s flag flip: either the
   * writer commits before the flip and its row is included in the conversion,
   * or it waits and resolves the new local currency.
   *
   * Residual risk: writers that do NOT pass a transaction manager read the
   * local currency with a plain SELECT and persist outside this lock; a
   * concurrent `setLocal` can flip the local currency between both steps, so
   * those writers should be moved to a single transaction using this manager
   * overload (outside this module).
   */
  async getLocalCurrency(houseId: string, manager?: EntityManager): Promise<HouseCurrency | null> {
    if (manager) {
      return manager.findOne(HouseCurrency, {
        where: { house: { id: houseId }, isLocal: true },
        lock: { mode: 'pessimistic_read' },
      });
    }
    return this.repo.findOne({
      where: { house: { id: houseId }, isLocal: true },
    });
  }

  /**
   * Returns a map of currencyCode → rate-in-terms-of-local-currency.
   * The local currency always has rate 1. A currency with no usable rate
   * (neither X→local nor the inverse local→X) maps to `null` — never a
   * fabricated 1 — so clients can show the original amount instead.
   */
  async getRates(houseId: string): Promise<Record<string, number | null>> {
    const currencies = await this.findByHouse(houseId);
    const local = currencies.find((c) => c.isLocal);
    if (!local) return {};

    const rates: Record<string, number | null> = { [local.currencyCode]: 1 };

    for (const c of currencies.filter((x) => !x.isLocal)) {
      const direct = await this.findLatestRate(houseId, c.currencyCode, local.currencyCode);
      if (direct) {
        rates[c.currencyCode] = Number(direct.rate);
        continue;
      }
      const inverse = await this.findLatestRate(houseId, local.currencyCode, c.currencyCode);
      rates[c.currencyCode] = inverse && Number(inverse.rate) > 0 ? 1 / Number(inverse.rate) : null;
    }
    return rates;
  }

  private findLatestRate(houseId: string, from: string, to: string): Promise<ExchangeRate | null> {
    return this.ratesRepo.findOne({
      where: { house: { id: houseId }, fromCurrency: from, toCurrency: to },
      order: { date: 'DESC' },
    });
  }

  /**
   * Resolves the rate to convert `code` → the house's local currency, valid
   * on `onDate`. Used by the household-expenses and transactions write paths
   * (create and update) to compute the persisted local-currency snapshot.
   *
   * S8: every write-time snapshot follows the same rule as Compra items
   * (`resolveSnapshotRate`): local currency = 1; otherwise the newest rate
   * on/before the record date (direct, else inverse); only as a last resort
   * the earliest later rate (direct, else inverse); never the newest overall
   * rate and never a fabricated 1. Salidas and transactions hard-fail with a
   * 400 in Spanish when no rate exists (their tables require a snapshot);
   * Compra items keep their existing nullable-snapshot flow instead.
   *
   * When `manager` is supplied the local-currency lookup (and the rate
   * lookup) run on that transaction manager and the local-currency row is
   * locked FOR SHARE, serializing with `setLocal`'s flag flip. Callers that
   * omit `manager` keep the residual race documented on `getLocalCurrency`.
   */
  async resolveRateToLocal(
    houseId: string,
    code: string,
    onDate: string,
    manager?: EntityManager,
  ): Promise<{ localCode: string; rate: number }> {
    const local = await this.getLocalCurrency(houseId, manager);
    if (!local) {
      throw new BadRequestException('La casa no tiene una moneda local configurada');
    }

    if (code === local.currencyCode) {
      return { localCode: local.currencyCode, rate: 1 };
    }

    const currency = manager
      ? await manager.findOne(HouseCurrency, {
          where: { house: { id: houseId }, currencyCode: code, isActive: true },
        })
      : await this.repo.findOne({
          where: { house: { id: houseId }, currencyCode: code, isActive: true },
        });
    if (!currency) {
      throw new BadRequestException(
        `La moneda ${code} no está activa en esta casa`,
      );
    }

    const resolved = await this.lookupSnapshotRate(
      houseId, code, local.currencyCode, onDate, manager,
    );
    if (!resolved) {
      throw new BadRequestException(
        `No hay tasa de cambio configurada para ${code} → ${local.currencyCode} en la fecha ${onDate}`,
      );
    }
    return { localCode: local.currencyCode, rate: resolved.rate };
  }

  /**
   * Resolves the rate to convert `code` → the house local currency for a
   * historical snapshot dated `onDate` (S7):
   *   1. local currency (or no currency) → 1,
   *   2. newest rate on/before `onDate` (direct, else inverse),
   *   3. ONLY as a last resort, the earliest rate after `onDate` (flagged
   *      in `usedLaterRate`) — never the newest overall rate,
   *   4. null when the house has no local currency or no rate exists at all
   *      (never fabricates a rate of 1).
   */
  async resolveSnapshotRate(
    houseId: string,
    code: string | null | undefined,
    onDate: string,
    manager?: EntityManager,
  ): Promise<{ localCode: string; rate: number; usedLaterRate: boolean } | null> {
    const local = await this.getLocalCurrency(houseId, manager);
    if (!local) return null;
    if (!code || code === local.currencyCode) {
      return { localCode: local.currencyCode, rate: 1, usedLaterRate: false };
    }
    const resolved = await this.lookupSnapshotRate(
      houseId, code, local.currencyCode, onDate, manager,
    );
    if (!resolved) return null;
    return { localCode: local.currencyCode, ...resolved };
  }

  /** One rate-resolution rule for all write-time snapshots (S8). */
  private async lookupSnapshotRate(
    houseId: string,
    from: string,
    to: string,
    onDate: string,
    manager?: EntityManager,
  ): Promise<{ rate: number; usedLaterRate: boolean } | null> {
    const directOnOrBefore = await this.findDatedRate(houseId, from, to, onDate, 'onOrBefore', manager);
    if (directOnOrBefore) {
      return { rate: Number(directOnOrBefore.rate), usedLaterRate: false };
    }
    const inverseOnOrBefore = await this.findDatedRate(houseId, to, from, onDate, 'onOrBefore', manager);
    if (inverseOnOrBefore) {
      return { rate: 1 / Number(inverseOnOrBefore.rate), usedLaterRate: false };
    }

    const directAfter = await this.findDatedRate(houseId, from, to, onDate, 'after', manager);
    if (directAfter) {
      return { rate: Number(directAfter.rate), usedLaterRate: true };
    }
    const inverseAfter = await this.findDatedRate(houseId, to, from, onDate, 'after', manager);
    if (inverseAfter) {
      return { rate: 1 / Number(inverseAfter.rate), usedLaterRate: true };
    }
    return null;
  }

  /** Newest rate with date <= onDate, or earliest rate after onDate. */
  private async findDatedRate(
    houseId: string,
    from: string,
    to: string,
    onDate: string,
    mode: 'onOrBefore' | 'after',
    manager?: EntityManager,
  ): Promise<ExchangeRate | null> {
    const rateRepo = manager ? manager.getRepository(ExchangeRate) : this.ratesRepo;
    const qb = rateRepo
      .createQueryBuilder('er')
      .where('er.house_id = :houseId', { houseId })
      .andWhere('er.fromCurrency = :from', { from })
      .andWhere('er.toCurrency = :to', { to });
    if (mode === 'onOrBefore') {
      qb.andWhere('er.date <= :onDate', { onDate }).orderBy('er.date', 'DESC');
    } else {
      qb.andWhere('er.date > :onDate', { onDate }).orderBy('er.date', 'ASC');
    }
    const row = await qb.getOne();
    return row && Number(row.rate) > 0 ? row : null;
  }

  async upsertRate(
    houseId: string,
    dto: {
      fromCurrency: string;
      toCurrency: string;
      rate: number;
      rateType?: string;
      source?: string;
    },
  ): Promise<ExchangeRate> {
    const today = todayInAppTimezone();

    const existing = await this.ratesRepo.findOne({
      where: {
        house: { id: houseId },
        fromCurrency: dto.fromCurrency,
        toCurrency: dto.toCurrency,
        date: today,
      },
    });

    if (existing) {
      existing.rate = dto.rate;
      existing.rateType = dto.rateType ?? existing.rateType;
      existing.source = dto.source ?? existing.source;
      return this.ratesRepo.save(existing);
    }

    const newRate = this.ratesRepo.create({
      ...dto,
      house: { id: houseId },
      date: today,
    });
    return this.ratesRepo.save(newRate);
  }
}