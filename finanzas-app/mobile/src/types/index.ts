// ─── Auth ────────────────────────────────────────────────────────────────────

// Backend (auth.service.ts login/register/getProfile) returns a `roles`
// array of Role entities (each with a `name`), never a singular `role`
// string field — this is the actual response contract.
export interface UserRole {
  id: string;
  name: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  roles?: UserRole[];
  /** ISO-2 residence country; explicit null = not answered yet. */
  country?: string | null;
  /** Enabled module keys for the user's edition; absent on old backends (show everything). */
  modules?: string[];
}

export interface AuthResponse {
  access_token: string;
  user: User;
}

export interface LoginDto {
  email: string;
  password: string;
}

// ─── Debts ───────────────────────────────────────────────────────────────────

export type DebtType = 'they_owe_me' | 'i_owe';

/** Order in which what is owed to me is applied against the debts I owe. */
export type DebtPriority = 'alta' | 'media' | 'baja';

export interface Debt {
  id: string;
  personName: string;
  amount: number;
  note?: string;
  type: DebtType;
  /** Rows created before the field existed arrive without it (treated as media). */
  priority?: DebtPriority;
  isPaid: boolean;
  /** Sum of the abonos (partial payments); `amount` is what is still owed. */
  paidAmount?: number;
  /** Share already paid of the original total, 0-100. */
  progress?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DebtsSummary {
  totalTheyOweMe: number;
  totalIOwe: number;
  balance: number;
}

export interface CreateDebtDto {
  personName: string;
  amount: number;
  note?: string;
  type: DebtType;
  priority?: DebtPriority;
}

export type DebtCoverageStatus = 'cubierta' | 'parcial' | 'pendiente';

/** GET /debts/offset: what is owed to me applied against my debts by priority. */
export interface DebtOffset {
  owedToMe: number;
  items: {
    id: string;
    label: string;
    priority: DebtPriority;
    amount: number;
    covered: number;
    pending: number;
    status: DebtCoverageStatus;
  }[];
  totalCovered: number;
  /** What the uncovered part of the debts sends to the budget. */
  totalPending: number;
  remainingPool: number;
}

// ─── Transactions ────────────────────────────────────────────────────────────

export type TransactionType = 'gasto' | 'ingreso_fijo' | 'ingreso_variable';
export type PaymentMethod = 'efectivo' | 'transferencia' | 'tarjeta';
export type TransactionCategory =
  | 'Comida'
  | 'Transporte'
  | 'Hogar'
  | 'Salud'
  | 'Ocio'
  | 'Salidas'
  | 'Shopper'
  | 'Otros';

export const TRANSACTION_CATEGORIES: TransactionCategory[] = [
  'Comida',
  'Transporte',
  'Hogar',
  'Salud',
  'Ocio',
  'Salidas',
  'Shopper',
  'Otros',
];

// Backend (transactions.service.ts `toFrontend`) returns Spanish field names.
// `monto` comes from a decimal column and may arrive as a string; `categoria`
// is one of the web's expense categories (free string, empty for income).
export interface Transaction {
  id: string;
  tipo: TransactionType;
  concepto: string;
  categoria?: string | null;
  monto: number | string;
  /** Set only for foreign-currency rows; `monto` is always the local-currency value. */
  moneda?: string | null;
  montoOriginal?: number | string | null;
  tasaCambio?: number | string | null;
  metodoPago?: PaymentMethod | null;
  nombreTarjeta?: string | null;
  fecha: string;
  notas?: string | null;
  createdAt?: string;
}

export interface TransactionPayload {
  tipo: TransactionType;
  concepto: string;
  categoria: string;
  monto: number;
  /** Currency of `monto`; omitted means the house local currency. */
  moneda?: string;
  metodoPago: PaymentMethod;
  nombreTarjeta: string;
  fecha: string;
  notas: string;
}

export interface CreateTransactionDto {
  tipo: TransactionType;
  concepto: string;
  categoria: TransactionCategory;
  monto: number;
  metodoPago: PaymentMethod;
  fecha: string;
}

// ─── Shopping List (estado local, no persiste en API) ────────────────────────

export interface ShoppingItem {
  id: string;
  producto: string;
  cantidad: number;
  precio: number;
  tienda: string;
}

// ─── Household Expenses (Registro de Gastos, CUP) ─────────────────────────────
// Backend: Controller('household-expenses'). House resuelta server-side.

export type HouseholdCategory = TransactionCategory;

export interface HouseholdExpense {
  id: string;
  fecha: string;
  descripcion: string;
  categoria: HouseholdCategory;
  monto: number;
  moneda: string;
  montoLocal: number;
  tasaCambio: number;
  /** @deprecated Equal to montoLocal. Kept for app builds predating multi-currency support. */
  montoCUP: number;
  lugar: string | null;
  /** Optional free-text note. Absent on older backends. */
  notas?: string | null;
  mes: string;
  createdAt: string;
}

export interface CreateHouseholdExpenseDto {
  fecha: string;
  descripcion: string;
  categoria?: HouseholdCategory;
  monto: number;
  moneda: string;
  /** @deprecated Send `monto`/`moneda` instead. Treated as moneda='CUP' by the backend. */
  montoCUP?: number;
  lugar?: string;
  notas?: string;
  mes: string;
}

// Fila agregada de compras del mercado (derivada de la Lista de Compras, sin id propio)
export interface HouseholdComprasPorLugar {
  fecha: string;
  descripcion: string;
  categoria: string;
  lugar: string;
  /** Converted to the house local currency. Absent on older backends. */
  totalLocal?: number;
  /** @deprecated legacy alias of totalLocal. */
  totalCUP: number;
  unconvertedItems?: number;
}

export interface HouseholdResumenCategoria {
  categoria: string;
  totalCUP: number;
}

/** Present on create/update responses when a Salidas expense pushes the month over its budget. */
export interface HouseholdBudgetWarning {
  budget: number;
  spent: number;
  exceededBy: number;
}

export type HouseholdExpenseSaved = HouseholdExpense & {
  budgetWarning?: HouseholdBudgetWarning | null;
};

/** Outings (category Salidas) block with the read-only monthly budget. */
export interface HouseholdOutings {
  items: HouseholdExpense[];
  total: number;
  budget: number | null;
  remaining: number | null;
  exceeded: boolean;
}

export interface HouseholdOtros {
  items: HouseholdExpense[];
  total: number;
}

export interface HouseholdExpensesMonth {
  month: string;
  comprasMercado: HouseholdComprasPorLugar[];
  salidas: HouseholdExpense[];
  resumenCategoria: HouseholdResumenCategoria[];
  totalCompras: number;
  totalSalidas: number;
  total: number;
  /** Absent on backends predating the outings budget. */
  outings?: HouseholdOutings;
  /** Absent on backends predating the outings budget. */
  otros?: HouseholdOtros;
  /** Market purchase items excluded from totals for lack of an exchange rate. */
  unconvertedItems?: number;
  /** House's local currency code (e.g. 'CUP'). Absent on responses from
   * backend builds predating this change. */
  monedaLocal?: string;
  /** Currencies available for this house's currency picker. */
  /** `tasa`: rate to the local currency (1 for the local one, null when unknown). */
  monedas?: { code: string; symbol: string; tasa?: number | null }[];
}

// ─── Purchases (Lista de la Compra) ────────────────────────────────────────────
// Backend: Controller('purchases'). Modelo de dos niveles: lista mensual -> items.

export type PurchaseStatus = 'pending' | 'purchased' | 'cancelled';

export interface PurchaseItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  currency: string | null;
  lugar: string | null;
  status: PurchaseStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseListSummary {
  total: number;
  budget: number;
  remaining: number | null;
  status: string;
  purchased: number;
  pending: number;
  count: number;
  /** Currencies whose items were left out of `total` because the house has no rate for them. */
  missingRates?: string[];
}

export interface PurchaseList {
  id: string;
  name: string;
  description: string | null;
  budget: number;
  localCurrencyCode: string | null;
  syncWithBudget?: boolean;
  /** True when the budget is derived live from the budget module. */
  budgetSynced?: boolean;
  items: PurchaseItem[];
  createdAt: string;
  updatedAt: string;
  summary?: PurchaseListSummary;
}

export interface CreatePurchaseListDto {
  name: string;
  description?: string;
  budget?: number;
  localCurrencyCode?: string;
}

export interface CreatePurchaseItemDto {
  name: string;
  quantity?: number;
  unitPrice?: number;
  currency?: string;
  lugar?: string;
  status?: PurchaseStatus;
}

// ─── Budget spending ─────────────────────────────────────────────────────────

/** Real spend of a month per budget category (GET /summary/budget-spending), in the house local currency. */
export interface BudgetSpending {
  month: string;
  categories: { categoryId: string; name: string; spent: number }[];
  /** Spend whose category matches no budget category. */
  unassigned: number;
  total: number;
}

// ─── Aggregations ────────────────────────────────────────────────────────────

export interface CategoryTotal {
  category: TransactionCategory;
  total: number;
  percentage: number;
}

// ─── Dashboard Summary ───────────────────────────────────────────────────────

export interface MonthlySummary {
  month: number;
  year: number;
  totalIngresos: number;
  totalGastos: number;
  balance: number;
  emergencyFund?: number;
  savingsRate?: number;
  currency?: string;
}

// ─── Budget ──────────────────────────────────────────────────────────────────

export type Periodicity =
  | 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly'
  | 'quarterly' | 'fourmonthly' | 'semiannual' | 'annual';

export interface BudgetExpense {
  id: string;
  name: string;
  amount: number;
  periodicity: Periodicity;
  isFixed: boolean;
  isCreditCard: boolean;
  isAntExpense: boolean;
  /** Null/absent = house local currency. */
  currencyCode?: string | null;
}

export interface BudgetIncomeSource {
  id: string;
  name: string;
  type: string;
  amount: number;
  /** Null/absent = house local currency. */
  currencyCode?: string | null;
}

export interface BudgetCategory {
  id: string;
  name: string;
  sortOrder: number;
  isDefault: boolean;
  expenses: BudgetExpense[];
}

export interface BudgetPlan {
  rule: '50-30-20' | '70-20-10';
  fiTarget: number;
  minMonthlyInvestment: number;
  emergencyFundTarget: number;
  entertainmentBudget: number;
  fixedExpensesCap: number;
}

export interface BudgetSummary {
  totalMonthlyIncome: number;
  totalMonthlyExpenses: number;
  available: number;
  savingsTargetAmount: number;
  antExpensesTotal: number;
  advisory: 'ok' | 'warning' | 'danger';
  alerts: {
    overBudget: boolean;
    nearLimit: boolean;
    savingsShortfall: number;
    antExpensesWarning: boolean;
  };
  plan: BudgetPlan | null;
  /** Currencies whose lines were left out of the totals because the house has no rate for them. */
  missingRates?: string[];
}

/** One monthly obligation fed automatically into the budget "Deudas" category. */
export interface AutoDebtLine {
  source: 'debt' | 'loan' | 'cuota' | 'card';
  id: string;
  label: string;
  monthlyAmount: number;
  balance: number;
  estimated: boolean;
  interestRate: number;
}

export type DebtHealthStatus = 'sin_deudas' | 'bien' | 'atencion' | 'riesgo';
export type DebtHorizon = 'ninguno' | 'corto' | 'mediano' | 'largo' | 'no_alcanza';

/** GET /summary/debt-health */
export interface DebtHealth {
  status: DebtHealthStatus;
  debtToIncomePercent: number | null;
  monthlyIncome: number;
  monthlyDebtService: number;
  available: number;
  extraPayment: number;
  totalBalance: number;
  monthsToPayoff: number;
  horizon: DebtHorizon;
  feasible: boolean;
  lines: AutoDebtLine[];
}

export interface Budget {
  id: string;
  name: string;
  year: number | null;
  savingsTargetPercent: number;
  rule: '50-30-20' | '70-20-10';
  /** Plan overrides; null means "use the default". May arrive as decimal strings. */
  fiMultiplier?: number | string | null;
  minInvestmentPercent?: number | string | null;
  emergencyFundMonths?: number | string | null;
  entertainmentPercent?: number | string | null;
  fixedExpensesCapPercent?: number | string | null;
  incomeSources: BudgetIncomeSource[];
  categories: BudgetCategory[];
  autoDebtLines?: AutoDebtLine[];
  /** Active house currencies for the line pickers. */
  currencies?: { code: string; symbol: string }[];
  localCurrency?: string | null;
  /** Latest rate to local per currency; null when the house has none. */
  rates?: Record<string, number | null>;
  summary: BudgetSummary;
}

// ─── Savings Goals ───────────────────────────────────────────────────────────

// Backend (savings-goals.service.ts `toFrontend`) returns Spanish field
// names — this is the actual response contract, not request-body-only.
export interface SavingsGoal {
  id: string;
  nombre: string;
  montoMeta: number;
  ahorrosActuales: number;
  mesesParaAhorrarla: number;
  tasaInteres: number;
  emoji?: string;
  createdAt: string;
  updatedAt: string;
  monthlyContribution: number;
  progress: number;
}

// ─── Upcoming Bills ──────────────────────────────────────────────────────────

export interface UpcomingBill {
  type: string;
  name: string;
  amount: number;
  dueDate: string;
  daysUntilDue: number;
}

// ─── Notifications (in-app) ─────────────────────────────────────────────────

export interface AppNotification {
  id: string;
  message: string;
  title: string | null;
  body: string | null;
  type: string;
  isRead: boolean;
  createdAt: string;
}

// ─── Credit Cards ────────────────────────────────────────────────────────────

export type CardPaymentType = 'full' | 'minimum' | 'stopped' | 'partial';

// Debit cards are record-only (bank, name, balance) and never count as debt.
// Rows without `tipo` are credit.
export type CardType = 'credit' | 'debit';

// Backend (credit-cards.service.ts `toFrontend`) returns Spanish field
// names — this is the actual response contract, not request-body-only.
export interface CreditCard {
  id: string;
  tipo?: CardType;
  banco: string;
  nombreTarjeta: string;
  tasaAnual: number;
  saldoActual: number;
  lineaCredito: number;
  fechaCorte: string | null;
  fechaPago: string | null;
  tipoPago: CardPaymentType;
  /** Optional minimum payment typed by the user; null when not set. */
  pagoMinimo?: number | null;
  createdAt: string;
  updatedAt: string;
  utilizationPercent: number;
  advisory: string;
}

// Body of POST/PUT /credit-cards (CreateCreditCardDto). fechaCorte/fechaPago
// are day-of-month strings.
export interface CreditCardPayload {
  tipo?: CardType;
  banco: string;
  nombreTarjeta: string;
  saldoActual: number;
  // Credit-only fields; omitted for debit cards.
  tasaAnual?: number;
  lineaCredito?: number;
  fechaCorte?: string;
  fechaPago?: string;
  tipoPago?: CardPaymentType;
  /** null clears a previously saved minimum payment. */
  pagoMinimo?: number | null;
}

// ─── Cuotas ──────────────────────────────────────────────────────────────────

export interface Cuota {
  id: string;
  description: string;
  totalAmount: number;
  totalInstallments: number;
  paidInstallments: number;
  installmentAmount: number;
  store: string | null;
  cardLast4: string | null;
  startDate: string;
  withInterest: boolean;
  interestRate: number;
  createdAt: string;
  updatedAt: string;
  // Computed by the backend (CuotasService.computeFields).
  remainingInstallments?: number;
  remainingAmount?: number;
  nextPaymentDate?: string;
  isCompleted?: boolean;
}

// Body of POST/PUT /cuotas (CreateCuotaDto). The backend reads cardLastFour
// but returns the column as cardLast4.
export interface CuotaPayload {
  description: string;
  store?: string;
  totalAmount: number;
  totalInstallments: number;
  installmentAmount: number;
  startDate: string;
  withInterest: boolean;
  interestRate?: number;
  cardLastFour?: string;
}

// GET /emergency-fund (EmergencyFundService.findAll). Decimal columns can
// arrive as strings.
export interface EmergencyFundCategory {
  id?: string;
  name: string;
  monthlyAmount: number | string;
}

export interface EmergencyFundCalculations {
  totalMonthlyExpenses: number;
  optimalFund: number;
  minimumFund: number;
  monthlySavingsRequired: number;
  monthsToOptimal: number;
}

export interface EmergencyFund {
  id: string;
  name: string;
  targetMonths: number;
  minimumMonths: number;
  savingPeriodMonths: number;
  currentBalance?: number | string | null;
  syncWithBudget?: boolean;
  /** True when categories and target months are derived live from the budget. */
  budgetSynced?: boolean;
  categories?: EmergencyFundCategory[];
  calculations?: EmergencyFundCalculations;
}

export type EmergencyCoverageStatus = 'safe' | 'low' | 'critical';

// GET /emergency-fund/coverage (balance of the latest fund vs. 3-month average expenses).
export interface EmergencyFundCoverage {
  balance: number;
  monthlyExpenses: number;
  monthsCovered: number;
  targetMonths: number;
  status: EmergencyCoverageStatus;
}

export type NetWorthAssetType = 'physical' | 'cash';

// Asset as returned by GET /net-worth (NetWorthService.toFrontend).
export interface NetWorthAsset {
  id: string;
  nombre: string;
  valorEstimado: number | string;
  assetType: NetWorthAssetType;
  notas?: string | null;
}

// GET /net-worth. totalDebts is whatever the client passed as query params.
export interface NetWorthSummary {
  physicalAssets: number;
  cashAssets: number;
  totalAssets: number;
  totalDebts: number;
  netWorth: number;
  assets: NetWorthAsset[];
}

// A debt counted against the net worth (credit card balance or loan debt).
export interface NetWorthLiability {
  id: string;
  nombre: string;
  monto: number;
  kind: 'card' | 'loan';
}

export interface NetWorthOverview {
  summary: NetWorthSummary;
  liabilities: NetWorthLiability[];
}

// GET /net-worth/history (most recent month first); month is YYYY-MM-DD.
export interface NetWorthHistoryPoint {
  month: string;
  netWorth: number;
  assets: number;
  liabilities: number;
}
