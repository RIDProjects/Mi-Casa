import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AutoDebtLine, BudgetCategory } from '../types';
import { BudgetStackParamList } from '../navigation/types';
import { useMoney } from '../hooks/useMoney';
import { useManualRefresh } from '../hooks/useManualRefresh';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius, Tone, toneInk, toneTint } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import PendingOpsCard, { usePendingCount } from '../components/PendingOpsCard';
import { ActionBar, Button, Card, EmptyState, ErrorState, PageHeader, ProgressBar, ProgressRing, Reveal, Screen, Skeleton } from '../components/ui';
import CategoryNameModal from './budget/CategoryNameModal';
import PlanParamsModal from './budget/PlanParamsModal';
import { categoryAutoLines, categoryMonthlyTotal, Rates, toLocal } from './budget/shared';
import { useBudgetQuery } from './budget/useBudgetQuery';
import { useBudgetSpending } from './budget/useBudgetSpending';

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    alertBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      borderWidth: 1,
    },
    alertText: { flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
    heroRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    heroText: { flex: 1, gap: 4 },
    eyebrow: {
      fontFamily: fonts.semibold,
      color: c.onSurfaceVariant,
      fontSize: 11,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    heroAmount: { fontFamily: fonts.title, color: c.onSurface, fontSize: 30, letterSpacing: -0.8 },
    ringValue: { fontFamily: fonts.title, color: c.onSurface, fontSize: 18 },
    ringCaption: { fontFamily: fonts.medium, color: c.outline, fontSize: 10 },
    legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 14 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
    legendDot: { width: 8, height: 8, borderRadius: 4 },
    legendText: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, flexShrink: 1 },
    availableRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      marginTop: 14,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    availableLabel: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 13 },
    availableValue: { fontFamily: fonts.title, fontSize: 17, flexShrink: 1 },
    section: { gap: 10 },
    sectionTitle: { fontFamily: fonts.title, color: c.onSurface, fontSize: 17 },
    list: { gap: 10 },
    catCard: { gap: 10 },
    catPct: { fontFamily: fonts.semibold, color: c.onSurfaceVariant, fontSize: 12 },
    unassignedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    unassignedLabel: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 13, flex: 1 },
    unassignedValue: { fontFamily: fonts.title, color: c.onSurface, fontSize: 15 },
    unassignedHint: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, marginTop: 6 },
    catHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    catName: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 14, flex: 1 },
    catTotal: { fontFamily: fonts.title, color: c.onSurface, fontSize: 15 },
    catFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    catFooterText: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    flex: { flex: 1 },
    scrollContent: { padding: 16, paddingBottom: 32, gap: 14 },
    incomeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    incomeIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    incomeText: { flex: 1, gap: 2 },
    incomeTitle: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 15 },
    incomeMeta: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    incomeTotal: { fontFamily: fonts.title, fontSize: 16 },
    planCard: { gap: 12 },
    planRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    planLabel: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 13, flex: 1 },
    planValue: { fontFamily: fonts.title, color: c.onSurface, fontSize: 15, flexShrink: 1 },
  });

/** Share of a category's budget already spent; a category with no budget counts as fully used once it has spend. */
const categoryUsed = (spent: number, budgeted: number) => (budgeted > 0 ? spent / budgeted : spent > 0 ? 1 : 0);

function CategoryCard({ cat, autoLines, rates, total, spent, onPress }: { cat: BudgetCategory; autoLines: AutoDebtLine[]; rates: Rates; total: number; spent: number | null; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const monthlyTotal = categoryMonthlyTotal(cat, rates) + autoLines.reduce((s, l) => s + Number(l.monthlyAmount), 0);
  const count = cat.expenses.length + autoLines.length;
  const share = total > 0 ? monthlyTotal / total : 0;
  const hasSpend = spent != null;
  const used = hasSpend ? categoryUsed(spent, monthlyTotal) : 0;
  const over = hasSpend && spent > monthlyTotal;
  const tone: Tone = over ? 'danger' : used > 0.8 ? 'warn' : 'info';

  return (
    <Card style={styles.catCard} onPress={onPress}>
      <View style={styles.catHeader}>
        <Text style={styles.catName} numberOfLines={2}>{cat.name}</Text>
        <Text style={styles.catTotal}>{hasSpend ? `${fmt(spent)} de ${fmt(monthlyTotal)}` : `${fmt(monthlyTotal)}/mes`}</Text>
      </View>
      <ProgressBar value={hasSpend ? used : share} tone={hasSpend ? tone : 'info'} height={6} />
      <View style={styles.catFooter}>
        <Text style={styles.catFooterText}>
          {count} {count === 1 ? 'gasto' : 'gastos'}
        </Text>
        {hasSpend ? (
          <Text
            testID={over ? `budget-over-${cat.id}` : undefined}
            style={[styles.catPct, over && { color: toneInk(colors, 'danger') }]}
          >
            {/* kept as one string so the percentage is a single text node */}
            <Text testID={`budget-pct-${cat.id}`}>{monthlyTotal > 0 ? `${Math.round(used * 100)}%` : '—'}</Text>
          </Text>
        ) : (
          <Text style={styles.catFooterText}>{(share * 100).toFixed(0)}% del total</Text>
        )}
      </View>
    </Card>
  );
}

function SkeletonBlocks() {
  return (
    <View testID="budget-skeleton" style={{ gap: 14 }}>
      <Skeleton height={150} radius={radius.lg} />
      <Skeleton height={86} radius={radius.lg} />
      <Skeleton height={86} radius={radius.lg} />
    </View>
  );
}

export default function BudgetScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const navigation = useNavigation<NativeStackNavigationProp<BudgetStackParamList>>();
  const [addingCategory, setAddingCategory] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const { data: budget, isLoading, isError, refetch } = useBudgetQuery();
  const { data: spending } = useBudgetSpending();

  const { refreshing, onRefresh } = useManualRefresh(refetch);

  const hasPending = usePendingCount(['budget-income', 'budget-category', 'budget-expense']) > 0;

  const header = (
    <>
      <Reveal index={0}>
        <PageHeader
          title="Presupuesto"
          subtitle={budget ? `${budget.name}${budget.year ? ` — ${budget.year}` : ''}` : undefined}
        />
      </Reveal>
      {hasPending ? <PendingOpsCard kinds={['budget-income', 'budget-category', 'budget-expense']} /> : null}
    </>
  );

  if (isLoading) {
    return (
      <Screen>
        {header}
        <SkeletonBlocks />
      </Screen>
    );
  }

  if (isError) {
    return (
      <Screen refreshing={refreshing} onRefresh={onRefresh}>
        {header}
        <Reveal index={1}>
          <Card>
            <ErrorState
              message="No se pudo cargar el presupuesto. Revisa tu conexión e inténtalo de nuevo."
              onRetry={() => refetch()}
            />
          </Card>
        </Reveal>
      </Screen>
    );
  }

  if (!budget) {
    return (
      <Screen refreshing={refreshing} onRefresh={onRefresh}>
        {header}
        <Reveal index={1}>
          <Card>
            <EmptyState
              icon="pie-chart-outline"
              title="Sin presupuesto activo"
              subtitle="Crea un presupuesto desde la app web para verlo acá"
            />
          </Card>
        </Reveal>
      </Screen>
    );
  }

  const { summary } = budget;
  const overBudget = summary?.alerts?.overBudget ?? false;
  const income = summary?.totalMonthlyIncome ?? 0;
  const expenses = summary?.totalMonthlyExpenses ?? 0;
  const available = summary?.available ?? 0;
  const usedRatio = income > 0 ? Math.min(1, expenses / income) : 0;
  const usedPct = Math.round(usedRatio * 100);
  const heroTone: Tone = overBudget ? 'danger' : usedRatio > 0.8 ? 'warn' : 'ok';
  const categories = budget.categories ?? [];
  const incomeSources = budget.incomeSources ?? [];
  const incomeSourcesTotal = incomeSources.reduce((sum, i) => sum + (toLocal(Number(i.amount), i.currencyCode, budget.rates) ?? 0), 0);
  const missingRates = summary?.missingRates ?? [];
  const plan = summary?.plan ?? null;
  const planRows: { label: string; value: number }[] = plan
    ? [
        { label: 'Meta FI', value: plan.fiTarget },
        { label: 'Inversión mín./mes', value: plan.minMonthlyInvestment },
        { label: 'Fondo de emergencia', value: plan.emergencyFundTarget },
        { label: 'Ocio/mes', value: plan.entertainmentBudget },
        { label: 'Tope gastos fijos', value: plan.fixedExpensesCap },
      ]
    : [];
  const autoLinesOf = (cat: BudgetCategory) => categoryAutoLines(cat, budget);
  // Real spend per category (design 04); null keeps the budget-only view.
  const spentById = spending ? new Map(spending.categories.map((c) => [c.categoryId, c.spent])) : null;
  const monthlyOf = (cat: BudgetCategory) =>
    categoryMonthlyTotal(cat, budget.rates) + autoLinesOf(cat).reduce((a, l) => a + Number(l.monthlyAmount), 0);
  const spentOf = (cat: BudgetCategory): number | null => (spentById ? spentById.get(cat.id) ?? 0 : null);
  const spentTotal = spending?.total ?? 0;
  const freeAmount = income - spentTotal;
  const spentRatio = income > 0 ? Math.min(1, spentTotal / income) : 0;
  const spentTone: Tone = spentTotal > income ? 'danger' : spentRatio > 0.8 ? 'warn' : 'ok';
  const orderedCategories = spentById
    ? [...categories].sort((a, b) => categoryUsed(spentOf(b) ?? 0, monthlyOf(b)) - categoryUsed(spentOf(a) ?? 0, monthlyOf(a)))
    : categories;
  const categoriesTotal = categories.reduce(
    (s, cat) => s + categoryMonthlyTotal(cat, budget.rates) + autoLinesOf(cat).reduce((a, l) => a + Number(l.monthlyAmount), 0),
    0,
  );

  return (
    <Screen scroll={false}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />
        }
      >
      {header}

      {overBudget && (
        <Reveal index={1}>
          <View
            style={[
              styles.alertBanner,
              { backgroundColor: toneTint(colors, 'danger'), borderColor: toneInk(colors, 'danger') + '40' },
            ]}
          >
            <Ionicons name="warning-outline" size={20} color={toneInk(colors, 'danger')} />
            <Text style={[styles.alertText, { color: toneInk(colors, 'danger') }]}>
              Los gastos superan los ingresos
            </Text>
          </View>
        </Reveal>
      )}

      {missingRates.length > 0 && (
        <Reveal index={1}>
          <View
            style={[
              styles.alertBanner,
              { backgroundColor: toneTint(colors, 'warn'), borderColor: toneInk(colors, 'warn') + '40' },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={20} color={toneInk(colors, 'warn')} />
            <Text style={[styles.alertText, { color: toneInk(colors, 'warn') }]}>
              Sin tasa de cambio para {missingRates.join(', ')}: esas líneas no se suman a los totales.
            </Text>
          </View>
        </Reveal>
      )}

      {spending && (
        <Reveal index={2}>
          <Card accent={toneInk(colors, spentTone)}>
            <View style={styles.heroRow}>
              <View style={styles.heroText}>
                <Text style={styles.eyebrow}>Ingreso del mes</Text>
                <Text style={styles.heroAmount} numberOfLines={1} adjustsFontSizeToFit>
                  {fmt(income)}
                </Text>
                <Text style={styles.availableLabel}>
                  {fmt(spentTotal)} gastados · {fmt(freeAmount)} libres
                </Text>
              </View>
              <ProgressRing value={spentRatio} size={84} thickness={9} color={toneInk(colors, spentTone)}>
                <Text style={styles.ringValue}>{Math.round(spentRatio * 100)}%</Text>
                <Text style={styles.ringCaption}>gastado</Text>
              </ProgressRing>
            </View>
          </Card>
        </Reveal>
      )}

      {!spending && (
      <Reveal index={2}>
        <Card accent={toneInk(colors, heroTone)}>
          <View style={styles.heroRow}>
            <View style={styles.heroText}>
              <Text style={styles.eyebrow}>Total presupuestado (mensual)</Text>
              <Text style={styles.heroAmount} numberOfLines={1} adjustsFontSizeToFit>
                {fmt(expenses)}
              </Text>
            </View>
            <ProgressRing value={usedRatio} size={84} thickness={9} color={toneInk(colors, heroTone)}>
              <Text style={styles.ringValue}>{usedPct}%</Text>
              <Text style={styles.ringCaption}>de ingresos</Text>
            </ProgressRing>
          </View>
          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.okInk }]} />
              <Text style={styles.legendText}>Ingresos: {fmt(income)}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.dangerInk }]} />
              <Text style={styles.legendText}>Gastos: {fmt(expenses)}</Text>
            </View>
          </View>
          <View style={styles.availableRow}>
            <Text style={styles.availableLabel}>Disponible</Text>
            <Text
              style={[styles.availableValue, { color: toneInk(colors, available >= 0 ? 'ok' : 'danger') }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {fmt(available)}
            </Text>
          </View>
        </Card>
      </Reveal>
      )}

      <Reveal index={3}>
        <Card onPress={() => navigation.navigate('IncomeSources')}>
          <View style={styles.incomeRow}>
            <View style={[styles.incomeIcon, { backgroundColor: toneTint(colors, 'ok') }]}>
              <Ionicons name="wallet-outline" size={19} color={toneInk(colors, 'ok')} />
            </View>
            <View style={styles.incomeText}>
              <Text style={styles.incomeTitle}>Ingresos</Text>
              <Text style={styles.incomeMeta}>
                {incomeSources.length} {incomeSources.length === 1 ? 'fuente' : 'fuentes'}
              </Text>
            </View>
            <Text style={[styles.incomeTotal, { color: toneInk(colors, 'ok') }]}>{fmt(incomeSourcesTotal)}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.outline} />
          </View>
        </Card>
      </Reveal>

      {plan && (
        <Reveal index={4}>
          <Card style={styles.planCard}>
            <Text style={styles.sectionTitle}>Plan financiero</Text>
            {planRows.map((row) => (
              <View key={row.label} style={styles.planRow}>
                <Text style={styles.planLabel}>{row.label}</Text>
                <Text style={styles.planValue} numberOfLines={1} adjustsFontSizeToFit>{fmt(row.value)}</Text>
              </View>
            ))}
            <Button label="Editar parámetros" icon="options-outline" variant="secondary" onPress={() => setEditingPlan(true)} />
          </Card>
        </Reveal>
      )}

      {categories.length > 0 && (
        <Reveal index={5} style={styles.section}>
          <Text style={styles.sectionTitle}>Categorías</Text>
          <View style={styles.list}>
            {orderedCategories.map((cat) => (
              <CategoryCard
                key={cat.id}
                cat={cat}
                autoLines={autoLinesOf(cat)}
                rates={budget.rates}
                total={categoriesTotal}
                spent={spentOf(cat)}
                onPress={() => navigation.navigate('CategoryDetail', { categoryId: cat.id })}
              />
            ))}
          </View>
          {spending && spending.unassigned > 0 && (
            <Card>
              <View style={styles.unassignedRow}>
                <Text style={styles.unassignedLabel}>Sin categoría de presupuesto</Text>
                <Text style={styles.unassignedValue}>{fmt(spending.unassigned)}</Text>
              </View>
              <Text style={styles.unassignedHint}>
                Gastos del mes cuya categoría no coincide con ninguna del presupuesto.
              </Text>
            </Card>
          )}
        </Reveal>
      )}
      </ScrollView>

      <ActionBar label="Nueva categoría" onPress={() => setAddingCategory(true)} />
      <CategoryNameModal visible={addingCategory} budgetId={budget.id} onClose={() => setAddingCategory(false)} />
      {plan && <PlanParamsModal visible={editingPlan} budget={budget} onClose={() => setEditingPlan(false)} />}
    </Screen>
  );
}
