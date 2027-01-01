import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Layout from '../components/layout/Layout';
import { OnboardingBanner } from '../components/ui/OnboardingBanner';
import { useQuery } from 'react-query';
import { debtsAPI, budgetAPI, transactionsAPI, summaryAPI, insightsAPI, investmentsAPI } from '../services/api';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import StatCard from '../components/ui/StatCard';
import { useAuthStore } from '../store/auth.store';
import { CurrencyToggle } from '../components/ui/CurrencyToggle';
import { HealthScore } from '../components/ui/HealthScore';
import { DebtHealthCard } from '../components/ui/DebtHealthCard';
import { ErrorState } from '../components/ui/ErrorState';
import { useCurrencyFormatter } from '../lib/currency';
import { useCountUp } from '../hooks/useCountUp';
import {
  TrendingUp, TrendingDown, Receipt, Banknote, Landmark, Target, ArrowDownLeft, ArrowUpRight,
  Scale, BarChart3, PiggyBank, ShieldCheck, Hash, Home, AlertTriangle,
  ArrowRight, BookOpen, ShoppingCart, Bug, Printer,
} from 'lucide-react';
import { Skeleton } from '../components/ui/Skeleton';
import { ProgressBar } from '../components/ui/ProgressBar';
import { MONTHS } from '../lib/format';
import { hourLocal } from '../lib/dates';
import { useVisibleMonth } from '../hooks/useVisibleMonth';
import { CHART_TOOLTIP, CHART_TOOLTIP_LABEL, CHART_TOOLTIP_ITEM } from '../lib/chart';
import { computeRealMonthAdvisory, AdvisoryStatus } from '../lib/dashboardAdvisory';

const safeNum = (n: unknown): number => { const v = Number(n); return Number.isFinite(v) ? v : 0; };

const ADVISORY: Record<AdvisoryStatus, { label: string; sub: string; bg: string; text: string; dot: string }> = {
  ok:      { label: 'En camino con tus metas',   sub: 'Tus gastos reales de este mes están dentro de tus ingresos.',   bg: 'bg-success/10 border border-success/25 ',     text: 'text-ok-ink ', dot: 'bg-success' },
  warning: { label: 'Cuidado con los gastos',    sub: 'Ya gastaste más del 80% de los ingresos reales de este mes.',   bg: 'bg-warning/10 border border-warning/25 ',           text: 'text-warn-ink ',   dot: 'bg-warning' },
  danger:  { label: 'Gastos superan ingresos',   sub: 'Tus gastos reales de este mes superan tus ingresos.',           bg: 'bg-danger/10 border border-danger/25 ',                   text: 'text-danger-ink ',       dot: 'bg-danger' },
};
const ADVISORY_PLAN: Record<AdvisoryStatus, { label: string; sub: string; bg: string; text: string; dot: string }> = {
  ok:      { label: 'En camino con tus metas',   sub: 'Según tu presupuesto, tus gastos están dentro del plan.',        bg: 'bg-success/10 border border-success/25 ',     text: 'text-ok-ink ', dot: 'bg-success' },
  warning: { label: 'Cuidado con los gastos',    sub: 'Según tu presupuesto, estás cerca del límite mensual planificado.', bg: 'bg-warning/10 border border-warning/25 ',           text: 'text-warn-ink ',   dot: 'bg-warning' },
  danger:  { label: 'Gastos superan ingresos',   sub: 'Según tu presupuesto, los gastos del plan superan los ingresos.', bg: 'bg-danger/10 border border-danger/25 ',                   text: 'text-danger-ink ',       dot: 'bg-danger' },
};

function thermometerLabel(pct: number) { return pct > 100 ? '¡Superado!' : pct > 80 ? 'Cerca del límite' : 'Todo bajo control'; }

const PIE_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#f97316'];

export default function Dashboard() {
  const router = useRouter();
  const { hasPermission, isAdminGlobal, isAuthenticated, user } = useAuthStore();
  const { fmt: cfmt } = useCurrencyFormatter();
  const { year: currentYear, month: currentMonth } = useVisibleMonth();
  const currentMonthPad  = String(currentMonth).padStart(2, '0');
  const currentMonthName = MONTHS.find(m => m.value === currentMonthPad)?.label ?? '';
  const h = hourLocal();
  const greeting = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';

  useEffect(() => {
    if (isAuthenticated && isAdminGlobal()) router.replace('/admin');
  }, [isAuthenticated, isAdminGlobal, router]);

  const { data: debtsSummary, isLoading: loadingDebts } = useQuery(
    'debtsSummary',
    () => debtsAPI.getSummary(),
    { enabled: hasPermission('debts', 'view'), select: d => d.data },
  );
  const { data: budgetData, isError: isBudgetDataError, refetch: refetchBudgetData } = useQuery('budgetDashboard', () => budgetAPI.getAll(), { select: d => d.data });
  const firstBudget   = Array.isArray(budgetData) ? budgetData[0] : undefined;
  const budgetSummary = firstBudget?.summary as
    | { totalMonthlyIncome: number; totalMonthlyExpenses: number; available: number; savingsTargetAmount: number; antExpensesTotal: number; advisory: AdvisoryStatus }
    | undefined;
  const savingsPercent = (firstBudget as any)?.savingsTargetPercent ?? 0;

  const { data: globalSummary, isError: isGlobalSummaryError, refetch: refetchGlobalSummary } = useQuery('globalSummary', () => summaryAPI.getGlobal().then(r => r.data), { retry: false, staleTime: 60000 });
  const { data: insights, isError: isInsightsError, refetch: refetchInsights }      = useQuery('dashboardInsights', () => insightsAPI.get().then(r => r.data), { retry: false, staleTime: 60000 });
  const { data: txSummary, isError: isTxSummaryError, refetch: refetchTxSummary }     = useQuery(
    ['transactionsDashboard', currentYear, currentMonth, budgetSummary?.totalMonthlyIncome, budgetSummary?.totalMonthlyExpenses],
    () => transactionsAPI.getSummary(currentYear, currentMonth, budgetSummary?.totalMonthlyIncome, budgetSummary?.totalMonthlyExpenses),
    { select: d => d.data as { totalIncome: number; totalExpenses: number; expectedExpenses: number } },
  );
  const { data: allInvestments, isError: isInvestmentsError, refetch: refetchInvestments } = useQuery('investments', () => investmentsAPI.getAll().then(r => r.data), { retry: false, staleTime: 60000 });
  const { data: allDebts, isError: isDebtsError, refetch: refetchDebts }       = useQuery('debts', () => debtsAPI.getAll().then(r => r.data ?? []), { retry: false, staleTime: 60000, enabled: hasPermission('debts', 'view') });

  const netWorth     = safeNum((globalSummary as any)?.netWorth?.total ?? 0);
  const netWorthAnim = useCountUp(netWorth, 1800, netWorth !== 0);
  const balance      = debtsSummary?.balance ?? 0;
  const txPct        = txSummary && txSummary.expectedExpenses > 0 ? (txSummary.totalExpenses / txSummary.expectedExpenses) * 100 : 0;

  const planAdvisoryStatus: AdvisoryStatus = budgetSummary?.advisory
    ?? (budgetSummary ? (budgetSummary.available < 0 ? 'danger' : budgetSummary.totalMonthlyExpenses / budgetSummary.totalMonthlyIncome > 0.8 ? 'warning' : 'ok') : 'ok');
  const realMonthAdvisoryStatus = computeRealMonthAdvisory((globalSummary as any)?.month);
  const advisoryStatus: AdvisoryStatus = realMonthAdvisoryStatus ?? planAdvisoryStatus;
  const advisoryContent = realMonthAdvisoryStatus ? ADVISORY[advisoryStatus] : ADVISORY_PLAN[advisoryStatus];

  const investList  = Array.isArray(allInvestments) ? (allInvestments as any[]) : [];
  const debtList    = Array.isArray(allDebts) ? (allDebts as any[]) : [];
  const avgDebtCost = debtList.length > 0 ? debtList.reduce((s: number, d: any) => s + (Number(d.interestRate) || 0), 0) / debtList.length : 0;
  const avgInvestReturn = investList.length > 0 ? investList.reduce((s: number, i: any) => s + (Number(i.tna ?? i.rate) || 0), 0) / investList.length : 0;

  const { categoryPieData, pieMissingRates } = useMemo(() => {
    if (!firstBudget?.categories) return { categoryPieData: [], pieMissingRates: [] as string[] };
    const PERIOD_DIV: Record<string, number> = { daily: 1/30, weekly: 1/4, biweekly: 1/2, monthly: 1, bimonthly: 2, quarterly: 3, fourmonthly: 4, semiannual: 6, annual: 12 };
    const rates = (firstBudget as any).rates as Record<string, number | null> | undefined;
    const localCode = (firstBudget as any).localCurrency as string | null | undefined;
    const missing = new Set<string>();
    const data = (firstBudget.categories as any[])
      .map((cat: any) => ({
        name: cat.name,
        value: (cat.expenses ?? []).reduce((s: number, e: any) => {
          const monthly = Number(e.amount) / (PERIOD_DIV[e.periodicity] ?? 1);
          const code = e.currencyCode;
          if (!rates || !code || (localCode && code === localCode)) return s + monthly;
          const rate = rates[code];
          if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
            missing.add(code);
            return s;
          }
          return s + monthly * rate;
        }, 0),
      }))
      .filter((d: any) => d.value > 0)
      .sort((a: any, b: any) => b.value - a.value)
      .slice(0, 6);
    return { categoryPieData: data, pieMissingRates: Array.from(missing).sort() };
  }, [firstBudget]);

  if (loadingDebts) {
    return (
      <Layout>
        <div className="space-y-6" aria-busy="true" aria-label="Cargando dashboard">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-40 w-full !rounded-2xl" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24 !rounded-[14px]" />)}
          </div>
        </div>
      </Layout>
    );
  }

  const netWorthPositive = netWorth >= 0;

  return (
    <Layout>
      <OnboardingBanner
        hasBudget={!!firstBudget}
        hasTransactions={(txSummary?.totalIncome ?? 0) + (txSummary?.totalExpenses ?? 0) > 0}
        hasGoals={((globalSummary as any)?.savingsGoals?.count ?? 0) > 0}
        ready={budgetData !== undefined && globalSummary !== undefined && txSummary !== undefined}
      />

      {/* ── Header ── */}
      <div className="mb-8 flex items-start justify-between flex-wrap gap-3">
        <div>
          <p className="text-sm text-on-surface-variant font-medium">{greeting}, {user?.name?.split(' ')[0]}</p>
          <h1 className="font-page-title text-page-title text-on-surface tracking-tight mt-0.5">
            {currentMonthName} {currentYear}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <CurrencyToggle />
          <button
            onClick={() => window.print()}
            className="btn-secondary !min-h-[34px] !px-3 no-print"
          >
            <Printer size={14} /> PDF
          </button>
        </div>
      </div>

      {/* ── HERO: Patrimonio neto ── */}
      {isGlobalSummaryError && (
        <div className="mb-6"><ErrorState message="No se pudo cargar el patrimonio neto" onRetry={() => refetchGlobalSummary()} /></div>
      )}
      {globalSummary && (
        <div className="mb-6 rounded-2xl p-6 border border-border-light bg-panel shadow-premium animate-fade-up">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            {/* Net worth hero */}
            <div>
              <p className="text-xs font-semibold text-outline uppercase tracking-widest mb-2">Patrimonio neto</p>
              <div className={`fin-hero ${netWorthPositive ? 'text-ok-ink ' : 'text-danger-ink '}`}>
                {netWorthPositive ? '' : '–'}{cfmt(Math.abs(netWorthAnim))}
              </div>
              {netWorth !== 0 && (
                <p className="text-xs text-outline mt-2">
                  Activos – Deudas totales
                </p>
              )}
            </div>

            {/* Global KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 min-w-0">
              {[
                { label: 'Total deudas',  value: cfmt(safeNum((globalSummary as any).debts?.total ?? 0)),               color: 'text-danger-ink ' },
                { label: 'Ahorro metas',  value: cfmt(safeNum((globalSummary as any).savingsGoals?.totalSaved ?? 0)),   color: 'text-ok-ink ' },
                { label: 'Cuotas/mes',    value: cfmt(safeNum((globalSummary as any).loans?.monthlyPayments ?? 0)),     color: 'text-warn-ink ' },
                { label: 'Salud fin.',    value: insights ? `${(insights as any).savingsRate?.toFixed(0) ?? 0}% ahorro` : '—', color: 'text-info-ink ' },
              ].map(k => (
                <div key={k.label} className="text-center">
                  <p className="text-[11px] text-outline font-medium uppercase tracking-wide mb-1">{k.label}</p>
                  <p className={`text-lg font-bold fin-number ${k.color}`}>{k.value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Budget KPIs ── */}
      {isBudgetDataError && (
        <div className="mb-6"><ErrorState message="No se pudo cargar el presupuesto" onRetry={() => refetchBudgetData()} /></div>
      )}
      {budgetSummary && (
        <div className="mb-6 animate-stagger-1">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
            <StatCard title="Ingresos" value={cfmt(budgetSummary.totalMonthlyIncome)}   icon={<Banknote size={20} />} color="green" />
            <StatCard title="Gastos" value={cfmt(budgetSummary.totalMonthlyExpenses)}  icon={<Receipt size={20} />} color="yellow" />
            <StatCard title="Disponible" value={cfmt(Math.abs(budgetSummary.available))}  icon={<Landmark size={20} />} color={budgetSummary.available >= 0 ? 'green' : 'red'} subtitle={budgetSummary.available < 0 ? 'En déficit' : undefined} />
            <StatCard title={`Meta ahorro (${savingsPercent}%)`} value={cfmt(budgetSummary.savingsTargetAmount)} icon={<Target size={20} />} color="blue" />
          </div>

          {/* Advisory */}
          <div className={`flex items-center gap-3 px-4 py-3 rounded-xl ${advisoryContent.bg}`}>
            <div className={`w-2 h-2 rounded-full shrink-0 ${advisoryContent.dot}`} />
            <div>
              <p className={`font-semibold text-sm ${advisoryContent.text}`}>{advisoryContent.label}</p>
              <p className={`text-xs opacity-75 mt-0.5 ${advisoryContent.text}`}>{advisoryContent.sub}</p>
            </div>
          </div>
        </div>
      )}

      {/* ── Debts row ── */}
      {hasPermission('debts', 'view') && debtsSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6 animate-stagger-2">
          <StatCard title="Me deben" value={cfmt(debtsSummary.totalTheyOweMe)} icon={<ArrowDownLeft size={20} />} color="green" />
          <StatCard title="Debo" value={cfmt(debtsSummary.totalIOwe)}       icon={<ArrowUpRight size={20} />} color="red" />
          <StatCard title="Balance" value={cfmt(balance)} icon={balance >= 0 ? <Scale size={20} /> : <AlertTriangle size={20} />} color={balance >= 0 ? 'green' : 'red'} />
        </div>
      )}

      {/* ── Debt health ── */}
      {hasPermission('debts', 'view') && (
        <div className="mb-6">
          <DebtHealthCard />
        </div>
      )}

      {/* ── Health Score ── */}
      <div className="mb-6">
        <HealthScore />
      </div>

      {/* ── Debt vs Investment alert ── */}
      {(isInvestmentsError || isDebtsError) && (
        <div className="mb-5">
          <ErrorState
            message={isInvestmentsError && isDebtsError ? 'No se pudieron cargar inversiones ni deudas' : isInvestmentsError ? 'No se pudieron cargar las inversiones' : 'No se pudieron cargar las deudas'}
            onRetry={() => { if (isInvestmentsError) refetchInvestments(); if (isDebtsError) refetchDebts(); }}
          />
        </div>
      )}
      {avgDebtCost > 0 && avgInvestReturn > 0 && avgDebtCost > avgInvestReturn && (
        <div className="mb-5 p-4 bg-warning/10 border border-warning/25 rounded-xl">
          <p className="font-semibold text-warn-ink text-sm">
            Tu deuda te cuesta más que lo que rinden tus inversiones
          </p>
          <p className="text-xs text-warn-ink mt-1">
            Costo deudas: {avgDebtCost.toFixed(1)}% TNA — Retorno inversiones: {avgInvestReturn.toFixed(1)}% TNA
          </p>
        </div>
      )}

      {/* ── Cards grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        {/* Transactions */}
        {isTxSummaryError && (
          <ErrorState message="No se pudo cargar el resumen de transacciones" onRetry={() => refetchTxSummary()} />
        )}
        {txSummary && (
          <div className="bg-panel rounded-2xl border border-border-light shadow-premium p-5">
            <h2 className="text-sm font-semibold text-on-surface mb-4 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-outline" /> Transacciones — {currentMonthName}
            </h2>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-on-surface-variant flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-ok-ink" /> Ingresos reales
                </span>
                <span className="font-bold text-ok-ink fin-number">{cfmt(txSummary.totalIncome)}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-on-surface-variant flex items-center gap-1.5">
                  <TrendingDown className="w-3.5 h-3.5 text-danger-ink" /> Gastos reales
                </span>
                <span className="font-bold text-danger-ink fin-number">{cfmt(txSummary.totalExpenses)}</span>
              </div>
              {txSummary.expectedExpenses > 0 && (
                <ProgressBar className="pt-1" tone="spend" value={txPct} label={thermometerLabel(txPct)} />
              )}
            </div>
          </div>
        )}

        {/* Ant expenses */}
        {budgetSummary && budgetSummary.antExpensesTotal > 0 && (
          <div className="bg-warning/10 border border-warning/25 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-warn-ink mb-4 flex items-center gap-2">
              <Bug className="w-4 h-4" /> Gastos Hormiga del presupuesto
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-surface-gray rounded-xl p-3 text-center">
                <p className="text-[11px] text-on-surface-variant mb-1 uppercase tracking-wide font-medium">Presupuesto/mes</p>
                <p className="text-xl font-bold text-warn-ink fin-number">{cfmt(budgetSummary.antExpensesTotal)}</p>
              </div>
              <div className="bg-surface-gray rounded-xl p-3 text-center">
                <p className="text-[11px] text-on-surface-variant mb-1 uppercase tracking-wide font-medium">Máximo/día</p>
                <p className="text-xl font-bold text-warn-ink fin-number">{cfmt(budgetSummary.antExpensesTotal / 30)}</p>
              </div>
            </div>
            <p className="text-xs text-warn-ink mt-3">
              Pequeños gastos frecuentes que acumulan sin que te des cuenta.
            </p>
          </div>
        )}

        {/* Pie chart */}
        {(categoryPieData.length > 0 || pieMissingRates.length > 0) && (
          <div className="bg-panel rounded-2xl border border-border-light shadow-premium p-5">
            <h2 className="text-sm font-semibold text-on-surface mb-2">Gastos por categoría</h2>
            {pieMissingRates.length > 0 && (
              <p className="text-xs text-warn-ink mb-2">
                Sin tasa de cambio para {pieMissingRates.join(', ')}: esas categorías no se suman al gráfico.
              </p>
            )}
            {categoryPieData.length > 0 && (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie animationDuration={1200} animationEasing="ease-out" data={categoryPieData} cx="50%" cy="50%" innerRadius={55} outerRadius={80} dataKey="value" paddingAngle={3}>
                    {categoryPieData.map((_: any, idx: number) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => cfmt(v)} contentStyle={CHART_TOOLTIP} labelStyle={CHART_TOOLTIP_LABEL} itemStyle={CHART_TOOLTIP_ITEM} />
                  <Legend iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {/* Hogar quick links */}
        {hasPermission('purchases', 'view') && (
          <div className="bg-panel rounded-2xl border border-border-light shadow-premium p-5">
            <h2 className="text-sm font-semibold text-on-surface mb-3 flex items-center gap-2"><Home className="w-4 h-4 text-outline" /> Hogar</h2>
            <div className="space-y-1">
              {[
                { href: '/purchases', icon: <ShoppingCart className="w-4 h-4" />, label: 'Lista de la Compra', sub: 'Mercado, precios, totales por lugar' },
                { href: '/registro-gastos', icon: <BookOpen className="w-4 h-4" />, label: 'Registro de Gastos', sub: 'Salidas y gastos del hogar' },
              ].map(l => (
                <Link key={l.href} href={l.href}
                  className="flex items-center justify-between p-3 rounded-xl hover:bg-surface-gray transition-all duration-150 group active:scale-[0.99]">
                  <div className="flex items-center gap-3">
                    <span className="text-outline group-hover:text-primary transition-colors duration-150">{l.icon}</span>
                    <div>
                      <p className="text-sm font-medium text-on-surface">{l.label}</p>
                      <p className="text-xs text-outline">{l.sub}</p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-outline group-hover:text-primary group-hover:translate-x-0.5 transition-all duration-150" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── Insights ── */}
      {isInsightsError && (
        <div className="mb-6"><ErrorState message="No se pudo cargar el resumen inteligente" onRetry={() => refetchInsights()} /></div>
      )}
      {insights && (
        <div className="mb-6">
          <p className="text-[11px] font-semibold text-outline uppercase tracking-widest mb-3">Resumen inteligente</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard title="Promedio mensual" value={cfmt((insights as any).monthlyAverageExpenses)}            icon={<BarChart3 size={20} />} color="yellow" />
            <StatCard title="Tasa de ahorro" value={`${(insights as any).savingsRate?.toFixed(1) ?? 0}%`}           icon={<PiggyBank size={20} />} color="green" />
            <StatCard title="Fondo emergencia" value={`${(insights as any).monthsOfEmergencyFund?.toFixed(1) ?? 0} m`} icon={<ShieldCheck size={20} />} color="blue" />
            <StatCard title="Transacciones mes" value={`${(insights as any).transactionCount ?? 0}`}                   icon={<Hash size={20} />} color="gray" />
          </div>
        </div>
      )}

    </Layout>
  );
}
