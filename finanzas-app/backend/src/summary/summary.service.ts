import { BadRequestException, Injectable } from '@nestjs/common';
import { BudgetService } from '../budget/budget.service';
import { DebtsService } from '../debts/debts.service';
import { CreditCardsService, isCreditCard } from '../credit-cards/credit-cards.service';
import { LoansService } from '../loans/loans.service';
import { SavingsGoalsService } from '../savings-goals/savings-goals.service';
import { NetWorthService } from '../net-worth/net-worth.service';
import { EmergencyFundService } from '../emergency-fund/emergency-fund.service';
import { CuotasService } from '../cuotas/cuotas.service';
import { TransactionsService } from '../transactions/transactions.service';
import { InvestmentsService } from '../investments/investments.service';
import { HouseCurrenciesService } from '../house-currencies/house-currencies.service';
import { HouseholdExpensesService } from '../household-expenses/household-expenses.service';
import { InstallmentRemindersService } from '../installment-reminders/installment-reminders.service';
import { TransactionType } from '../database/entities/transaction.entity';
import { clampDay, currentMonthInAppTimezone, daysBetween, shiftMonth, todayInAppTimezone } from '../common/dates';

export interface UpcomingBill {
  type: string;
  name: string;
  amount: number;
  dueDate: string;
  daysUntilDue: number;
}

@Injectable()
export class SummaryService {
  constructor(
    private readonly budgetService: BudgetService,
    private readonly debtsService: DebtsService,
    private readonly creditCardsService: CreditCardsService,
    private readonly loansService: LoansService,
    private readonly savingsGoalsService: SavingsGoalsService,
    private readonly netWorthService: NetWorthService,
    private readonly emergencyFundService: EmergencyFundService,
    private readonly cuotasService: CuotasService,
    private readonly transactionsService: TransactionsService,
    private readonly investmentsService: InvestmentsService,
    private readonly houseCurrenciesService: HouseCurrenciesService,
    private readonly householdExpensesService: HouseholdExpensesService,
    private readonly installmentRemindersService: InstallmentRemindersService,
  ) {}

  // Next occurrence (today included) of a monthly due day, as YYYY-MM-DD.
  // Days 29-31 are clamped to the end of short months.
  private nextMonthlyDueDate(today: string, day: number): string {
    const [year, month] = today.split('-').map(Number);
    const candidate = clampDay(year, month, day);
    if (candidate >= today) return candidate;
    const nextMonth = month === 12 ? 1 : month + 1;
    return clampDay(month === 12 ? year + 1 : year, nextMonth, day);
  }

  async getUpcomingBills(houseId: string, days = 30): Promise<UpcomingBill[]> {
    const today = todayInAppTimezone();

    const bills: UpcomingBill[] = [];
    const pushIfInWindow = (type: string, name: string, amount: number, dueDate: string) => {
      const daysUntilDue = daysBetween(today, dueDate);
      if (daysUntilDue < 0 || daysUntilDue > days) return;
      bills.push({ type, name, amount, dueDate, daysUntilDue });
    };

    const cards: any[] = (await this.creditCardsService.findByHouse(houseId)).filter(isCreditCard);
    for (const card of cards) {
      const day = parseInt(card.fechaPago, 10);
      if (!day || isNaN(day)) continue;
      pushIfInWindow(
        'credit_card',
        `${card.banco} - ${card.nombreTarjeta}`,
        Number(card.saldoActual ?? 0),
        this.nextMonthlyDueDate(today, day),
      );
    }

    const loans: any[] = await this.loansService.findByHouse(houseId);
    for (const loan of loans) {
      if (!loan.cuotaMensual) continue;
      pushIfInWindow(
        'loan',
        `${loan.tipo} - ${loan.institucion}`,
        Number(loan.cuotaMensual),
        this.nextMonthlyDueDate(today, loan.diaPago ?? 1),
      );
    }

    const cuotas = await this.cuotasService.getActiveCuotas(houseId);
    for (const cuota of cuotas) {
      pushIfInWindow('cuota', cuota.description, Number(cuota.installmentAmount), cuota.nextPaymentDate);
    }

    return bills.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  async getSummary(houseId: string) {
    const [budgets, debtsSummary, allCards, loans, goals, funds] = await Promise.all([
      this.budgetService.findByHouse(houseId, 1),
      this.debtsService.getSummary(houseId),
      this.creditCardsService.findByHouse(houseId),
      this.loansService.findByHouse(houseId),
      this.savingsGoalsService.findByHouse(houseId),
      this.emergencyFundService.findAll(houseId),
    ]);

    // Debit cards are record-only: they never count as debt.
    const cards = allCards.filter(isCreditCard);
    const latestBudget = budgets[0];
    const budgetSummary = (latestBudget as any)?.summary ?? {
      totalMonthlyIncome: 0,
      totalMonthlyExpenses: 0,
      available: 0,
      savingsTargetAmount: 0,
      advisory: 'ok' as const,
    };

    const totalCardDebt = cards.reduce((s: number, c: any) => s + Number(c.saldoActual ?? 0), 0);
    const totalCardLimit = cards.reduce((s: number, c: any) => s + Number(c.lineaCredito ?? 0), 0);
    const utilizationPct = totalCardLimit > 0
      ? Math.round((totalCardDebt / totalCardLimit) * 1000) / 10
      : 0;

    const totalLoanDebt = loans.reduce((s: number, l: any) => s + Number(l.deudaActual ?? 0), 0);
    const monthlyLoanPayments = loans.reduce((s: number, l: any) => s + Number(l.cuotaMensual ?? 0), 0);

    const totalGoalTarget = goals.reduce((s: number, g: any) => s + Number(g.montoMeta ?? 0), 0);
    const totalGoalSaved = goals.reduce((s: number, g: any) => s + Number(g.ahorrosActuales ?? 0), 0);

    const netWorth = await this.netWorthService.getNetWorthSummary(houseId, totalCardDebt, totalLoanDebt);

    const latestFund = funds[0] as any;
    const efCalc = latestFund?.calculations ?? {
      optimalFund: 0,
      totalMonthlyExpenses: 0,
    };

    const latestEF = await this.emergencyFundService.getLatest(houseId);
    const efCurrentBalance = Number(latestEF?.currentBalance ?? 0);
    const efMonthlyExpenses = efCalc.totalMonthlyExpenses > 0 ? efCalc.totalMonthlyExpenses : 0;
    const efMonthsCovered = efMonthlyExpenses > 0
      ? Math.round((efCurrentBalance / efMonthlyExpenses) * 10) / 10
      : 0;

    const localCurrency = await this.houseCurrenciesService.getLocalCurrency(houseId);
    const exchangeRates = await this.houseCurrenciesService.getRates(houseId);

    // Household expenses total for the current month, already denominated
    // in the house's local currency (amountLocal, snapshotted at write time
    // — no re-conversion here). Market purchases (totalCompras/totalCUP) are
    // explicitly out of scope for this change — see household-expenses
    // module's summary.service.ts comment near totalCompras.
    const currentMonth = currentMonthInAppTimezone();
    const householdExpensesTotal = await this.householdExpensesService.sumLocalForMonth(
      houseId,
      currentMonth,
    );

    const realMonth = await this.computeRealMonth(houseId, budgetSummary, currentMonth);

    return {
      budget: {
        totalIncome: budgetSummary.totalMonthlyIncome,
        totalExpenses: budgetSummary.totalMonthlyExpenses,
        available: budgetSummary.available,
        savingsTarget: budgetSummary.savingsTargetAmount,
        advisory: budgetSummary.advisory,
      },
      month: {
        income: realMonth.income,
        spent: realMonth.spent,
        remaining: realMonth.remaining,
      },
      debts: {
        total: debtsSummary.totalIOwe,
        count: debtsSummary.activeDebts,
      },
      creditCards: {
        totalDebt: Math.round(totalCardDebt * 100) / 100,
        totalLimit: Math.round(totalCardLimit * 100) / 100,
        utilizationPct,
      },
      loans: {
        totalDebt: Math.round(totalLoanDebt * 100) / 100,
        monthlyPayments: Math.round(monthlyLoanPayments * 100) / 100,
      },
      savingsGoals: {
        count: goals.length,
        totalTarget: Math.round(totalGoalTarget * 100) / 100,
        totalSaved: Math.round(totalGoalSaved * 100) / 100,
      },
      netWorth: {
        total: netWorth.netWorth,
        assets: netWorth.totalAssets,
        liabilities: netWorth.totalDebts,
      },
      emergencyFund: {
        target: Math.round(efCalc.optimalFund * 100) / 100,
        current: Math.round(efCurrentBalance * 100) / 100,
        monthsCovered: efMonthsCovered,
      },
      cuotas: await this.cuotasService.getMonthlyCommitment(houseId),
      householdExpenses: {
        month: currentMonth,
        total: householdExpensesTotal,
      },
      localCurrency: localCurrency?.currencyCode ?? 'CUP',
      localCurrencySymbol: localCurrency?.symbol ?? '$',
      exchangeRates,
    };
  }

  /**
   * Real money left this month (same rule as GET /summary `month`):
   * budget monthly income minus what was really spent this month in the
   * house local currency — gasto movements (amount is already local, see
   * TransactionsService.resolveAmounts) + household Compras/Salidas +
   * debt abonos + confirmed installment reminders (cuotas, loans, card minimums;
   * the reminders service excludes debt confirmations because debt abonos are
   * already counted from debt_payments above). Each source is independent (no
   * writes create rows in another), so nothing is counted twice.
   */
  private async computeRealMonth(houseId: string, budgetSummary: any, currentMonth = currentMonthInAppTimezone()) {
    const [year, monthNumber] = currentMonth.split('-').map(Number);
    const [monthTransactions, householdSpendingTotal, debtPaidTotal, remindersSpendingTotal] = await Promise.all([
      this.transactionsService.findByMonth(houseId, year, monthNumber),
      this.householdExpensesService.sumLocalSpendingForMonth(houseId, currentMonth),
      this.debtsService.sumPaidForMonth(houseId, currentMonth),
      this.installmentRemindersService.sumConfirmedForMonth(houseId, currentMonth),
    ]);
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const monthExpenseMovements = ((monthTransactions as any[]) ?? [])
      .filter((t: any) => t.tipo === 'gasto' && String(t.fecha ?? '').slice(0, 7) === currentMonth)
      .reduce((s: number, t: any) => s + (Number(t.monto) || 0), 0);
    const income = round2(Number(budgetSummary?.totalMonthlyIncome) || 0);
    const spent = round2(
      monthExpenseMovements +
        (Number(householdSpendingTotal) || 0) +
        (Number(debtPaidTotal) || 0) +
        (Number(remindersSpendingTotal) || 0),
    );
    const remaining = round2(income - spent);
    return { income, spent, remaining };
  }

  async getSpendingInsights(houseId: string) {
    // Window: the current calendar month plus the 5 previous ones, computed in
    // the app timezone (America/Havana) with clamped month arithmetic
    // (shiftMonth) — never Date.setMonth, which overflows on the 29th-31st
    // (e.g. 31 Mar minus 1 month = 3 Mar) — nor UTC toISOString.
    // The partial current month IS included in the totals, as it was before;
    // each average divides by the number of months of the window that
    // actually have records of that kind (never a hardcoded 6), so a house
    // with fewer months of history is not understated. If there are no
    // records at all the average is 0.
    const startDate = `${shiftMonth(currentMonthInAppTimezone(), -5)}-01`;
    const endDate = todayInAppTimezone();

    const transactions = await this.transactionsService.findByRange(houseId, startDate, endDate);

    const expenseTxs = transactions.filter(t => t.type === TransactionType.EXPENSE);
    const incomeTxs = transactions.filter(
      t => t.type === TransactionType.FIXED_INCOME || t.type === TransactionType.VARIABLE_INCOME,
    );

    const totalExpenses = expenseTxs.reduce((s, t) => s + Number(t.amount), 0);
    const totalIncome = incomeTxs.reduce((s, t) => s + Number(t.amount), 0);

    const monthsCovered = (rows: { date?: string | Date }[]) =>
      new Set(rows.map(t => String(t.date ?? '').slice(0, 7)).filter(Boolean)).size;
    const expenseMonths = monthsCovered(expenseTxs);
    const incomeMonths = monthsCovered(incomeTxs);

    const monthlyAverageExpenses = expenseMonths > 0 ? totalExpenses / expenseMonths : 0;
    const monthlyAverageIncome = incomeMonths > 0 ? totalIncome / incomeMonths : 0;

    const catMap: Record<string, number> = {};
    for (const t of expenseTxs) {
      const key = t.category || 'Sin categoría';
      catMap[key] = (catMap[key] || 0) + Number(t.amount);
    }
    const topCategories = Object.entries(catMap)
      .map(([name, total]) => ({
        name,
        total: Math.round(total * 100) / 100,
        pct: totalExpenses > 0 ? Math.round((total / totalExpenses) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    const savingsRate = monthlyAverageIncome > 0
      ? Math.round(((monthlyAverageIncome - monthlyAverageExpenses) / monthlyAverageIncome) * 1000) / 10
      : 0;

    // Emergency fund months covered use the fund's current balance (latest
    // saved record), never the target (optimalFund).
    const latestFund = await this.emergencyFundService.getLatest(houseId);
    const efBalance = Number((latestFund as any)?.currentBalance ?? 0);
    const monthsOfEmergencyFund = monthlyAverageExpenses > 0
      ? Math.round((efBalance / monthlyAverageExpenses) * 10) / 10
      : 0;

    return {
      monthlyAverageExpenses: Math.round(monthlyAverageExpenses * 100) / 100,
      monthlyAverageIncome: Math.round(monthlyAverageIncome * 100) / 100,
      topCategories,
      savingsRate,
      monthsOfEmergencyFund,
      transactionCount: transactions.length,
    };
  }

  async getHealthScore(houseId: string) {
    let score = 0;
    const breakdown: Record<string, { points: number; max: number; label: string; status: string }> = {};

    // 1. Savings rate (25 pts) — real current month (same rule as /summary.month):
    // budget monthly income minus real spending (movements + household + debt
    // payments), never the planned `budget.summary.available` surplus.
    const budgets = await this.budgetService.findByHouse(houseId, 1);
    if (budgets.length > 0) {
      const summary = (budgets[0] as any).summary;
      const realMonth = await this.computeRealMonth(houseId, summary);
      const income = realMonth.income;
      const savingsRate = income > 0 ? (realMonth.remaining / income) * 100 : 0;
      const savPts = savingsRate >= 20 ? 25 : savingsRate >= 10 ? 15 : savingsRate > 0 ? 5 : 0;
      score += savPts;
      breakdown.savings = {
        points: savPts,
        max: 25,
        label: 'Tasa de ahorro',
        status: savingsRate >= 20 ? 'excelente' : savingsRate >= 10 ? 'bueno' : 'mejorar',
      };
    } else {
      breakdown.savings = { points: 0, max: 25, label: 'Tasa de ahorro', status: 'sin datos' };
    }

    // 2. Emergency fund (25 pts)
    const latestEFRecord = await this.emergencyFundService.getLatest(houseId);
    const efBalance = Number(latestEFRecord?.currentBalance ?? 0);
    const budgetSummaryForEF = budgets.length > 0 ? (budgets[0] as any).summary : null;
    const monthlyExpForEF = budgetSummaryForEF?.totalMonthlyExpenses ?? 0;
    const efMonthsCoveredScore = monthlyExpForEF > 0 ? efBalance / monthlyExpForEF : 0;
    const efPts = efMonthsCoveredScore >= 6 ? 25 : efMonthsCoveredScore >= 3 ? 15 : efMonthsCoveredScore >= 1 ? 5 : 0;
    score += efPts;
    // Structural coverage keeps the planned monthly expenses baseline from the
    // budget; the label makes that planned baseline explicit (not this month's real spend).
    breakdown.emergencyFund = {
      points: efPts,
      max: 25,
      label: 'Fondo de emergencia (base: plan)',
      status: efMonthsCoveredScore >= 6 ? 'excelente' : efMonthsCoveredScore >= 3 ? 'bueno' : efMonthsCoveredScore >= 1 ? 'básico' : 'sin fondo',
    };

    // 3. Credit card utilization (20 pts)
    const cards: any[] = (await this.creditCardsService.findByHouse(houseId)).filter(isCreditCard);
    let cuPts = 0;
    if (cards.length > 0) {
      const totalDebt = cards.reduce((s, c) => s + Number(c.saldoActual ?? 0), 0);
      const totalLimit = cards.reduce((s, c) => s + Number(c.lineaCredito ?? 0), 0);
      const utilization = totalLimit > 0 ? (totalDebt / totalLimit) * 100 : 0;
      cuPts = utilization < 30 ? 20 : utilization < 60 ? 10 : utilization < 90 ? 5 : 0;
      score += cuPts;
      breakdown.creditUtil = {
        points: cuPts,
        max: 20,
        label: 'Uso de tarjetas',
        status: utilization < 30 ? 'excelente' : utilization < 60 ? 'bueno' : 'mejorar',
      };
    } else {
      breakdown.creditUtil = { points: 0, max: 20, label: 'Uso de tarjetas', status: 'sin datos' };
    }

    // 4. Debt-to-income ratio (20 pts)
    const loans: any[] = await this.loansService.findByHouse(houseId);
    const monthlyIncome = budgets.length > 0 ? ((budgets[0] as any).summary?.totalMonthlyIncome ?? 0) : 0;
    const totalMonthlyDebt = loans.reduce((s, l) => s + Number(l.cuotaMensual ?? 0), 0);
    let dtiPts = 0;
    if (monthlyIncome > 0) {
      const dtiRatio = (totalMonthlyDebt / monthlyIncome) * 100;
      dtiPts = dtiRatio < 36 ? 20 : dtiRatio < 50 ? 10 : 0;
      score += dtiPts;
      breakdown.debtToIncome = {
        points: dtiPts,
        max: 20,
        label: 'Ratio deuda/ingreso',
        status: dtiRatio < 36 ? 'excelente' : dtiRatio < 50 ? 'bueno' : 'mejorar',
      };
    } else {
      breakdown.debtToIncome = { points: 0, max: 20, label: 'Ratio deuda/ingreso', status: 'sin datos' };
    }

    // 5. Has investments (10 pts)
    const investments = await this.investmentsService.findAll(houseId);
    const invPts = investments.length > 0 ? 10 : 0;
    score += invPts;
    breakdown.investments = {
      points: invPts,
      max: 10,
      label: 'Inversiones',
      status: investments.length > 0 ? 'excelente' : 'mejorar',
    };

    const badge = score >= 81 ? 'Excelente' : score >= 61 ? 'Saludable' : score >= 41 ? 'Básico' : 'Crítico';
    const badgeColor = score >= 81 ? 'green' : score >= 61 ? 'blue' : score >= 41 ? 'amber' : 'red';

    return { score, badge, badgeColor, breakdown };
  }

  /**
   * Real spend of a month per budget category, in the house local currency.
   *
   * A budget category gets the month's `gasto` movements whose category has the same name
   * (case and spaces ignored; with duplicate names, the first category). The category named "Comida" also gets the month's market
   * purchases and Salidas, because the shopping and outings budget lines live inside it.
   * Anything that matches no budget category is reported as `unassigned`.
   * Read-only: nothing is stored.
   */
  async getBudgetSpending(houseId: string, month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) {
      throw new BadRequestException('El mes debe tener el formato AAAA-MM');
    }
    if (!houseId) return { month, categories: [], unassigned: 0, total: 0 };

    const [year, monthNumber] = month.split('-').map(Number);
    const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
    const round2 = (n: number) => Math.round(n * 100) / 100;

    const [budgets, transactions, household] = await Promise.all([
      this.budgetService.findByHouse(houseId, 1),
      this.transactionsService.findByMonth(houseId, year, monthNumber),
      this.householdExpensesService.getMonthData(houseId, month),
    ]);

    const categories: { id: string; name: string }[] = (budgets[0] as any)?.categories ?? [];
    // Two categories can share a name: the spend goes to the first one only, so it is never counted twice.
    const firstIdByName = new Map<string, string>();
    for (const c of categories) if (!firstIdByName.has(norm(c.name))) firstIdByName.set(norm(c.name), c.id);
    const spentById = new Map<string, number>();
    let unassigned = 0;
    const add = (name: string, amount: number) => {
      const id = firstIdByName.get(norm(name));
      if (id) spentById.set(id, (spentById.get(id) ?? 0) + amount);
      else unassigned += amount;
    };

    for (const t of transactions) {
      if (t.tipo !== 'gasto') continue;
      add(t.categoria ?? '', Number(t.monto) || 0);
    }
    // Market purchases and Salidas belong to the "Comida" budget category.
    const foodExtra = (Number(household?.totalCompras) || 0) + (Number(household?.totalSalidas) || 0);
    if (foodExtra > 0) add('Comida', foodExtra);

    const rows = categories.map((c) => ({
      categoryId: c.id,
      name: c.name,
      spent: round2(spentById.get(c.id) ?? 0),
    }));
    const total = round2(rows.reduce((s, r) => s + r.spent, 0) + unassigned);
    return { month, categories: rows, unassigned: round2(unassigned), total };
  }
}
