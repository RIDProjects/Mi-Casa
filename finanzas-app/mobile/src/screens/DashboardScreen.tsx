import PendingSyncBanner from '../components/PendingSyncBanner';
import { useScreenPolling } from '../hooks/useScreenPolling';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { summaryService } from '../services/summary.service';
import { notificationsService } from '../services/notifications.service';
import { creditCardsService } from '../services/creditCards.service';
import { cuotasService } from '../services/cuotas.service';
import { transactionsService } from '../services/transactions.service';
import { useManualRefresh } from '../hooks/useManualRefresh';
import { useCurrentDate } from '../hooks/useCurrentDate';
import { useAuth } from '../context/AuthContext';
import { hasModule } from '../utils/modules';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius, Tone, toneInk, toneTint } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { RootStackParamList } from '../navigation/types';
import { formatMoney } from '../utils/currency';
import { daysInMonth, parseLocalDate } from '../utils/dates';
import { Card, ErrorState, ProgressBar, ProgressRing, Reveal, Screen, Skeleton } from '../components/ui';
import { StatCard } from '../components/common/StatCard';
import { DebtHealthCard } from '../components/common/DebtHealthCard';
import InstallmentRemindersCard from '../components/common/InstallmentRemindersCard';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    headerText: { flex: 1 },
    greeting: { fontFamily: fonts.title, color: c.onSurface, fontSize: 24, letterSpacing: -0.5 },
    subheading: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 14, marginTop: 2 },
    bellBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.panel,
      borderWidth: 1,
      borderColor: c.border,
    },
    bellBadge: {
      position: 'absolute',
      top: -3,
      right: -3,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      backgroundColor: c.dangerInk,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: c.surface,
    },
    bellBadgeText: { fontFamily: fonts.bold, color: c.surface, fontSize: 10 },
    hero: { backgroundColor: c.brand, borderRadius: radius.lg, padding: 18, overflow: 'hidden' },
    heroGlow: { position: 'absolute', top: -70, right: -50, width: 190, height: 190, borderRadius: 95, backgroundColor: 'rgba(255,255,255,0.10)' },
    heroRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    heroText: { flex: 1, gap: 4 },
    heroEyebrow: { fontFamily: fonts.semibold, color: 'rgba(255,255,255,0.82)', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8 },
    heroBig: { fontFamily: fonts.title, color: c.onBrand, fontSize: 36, letterSpacing: -1 },
    heroSub: { fontFamily: fonts.medium, color: 'rgba(255,255,255,0.88)', fontSize: 13 },
    heroRingBase: { position: 'absolute', width: 84, height: 84, borderRadius: 42, borderWidth: 9, borderColor: 'rgba(255,255,255,0.25)' },
    heroRingValue: { fontFamily: fonts.title, color: c.onBrand, fontSize: 18 },
    heroRingCaption: { fontFamily: fonts.medium, color: 'rgba(255,255,255,0.82)', fontSize: 10 },
    recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    recentLink: { fontFamily: fonts.semibold, color: c.brand, fontSize: 13 },
    recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
    recentIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    recentText: { flex: 1 },
    recentTitle: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 15 },
    recentMeta: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, marginTop: 1 },
    recentAmount: { fontFamily: fonts.title, fontSize: 15 },
    recentDivider: { height: 1, backgroundColor: c.border },
    eyebrow: {
      fontFamily: fonts.semibold,
      color: c.onSurfaceVariant,
      fontSize: 11,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    heroAmount: { fontFamily: fonts.title, fontSize: 30, letterSpacing: -0.8 },
    heroMeta: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 13 },
    ringValue: { fontFamily: fonts.title, color: c.onSurface, fontSize: 18 },
    ringCaption: { fontFamily: fonts.medium, color: c.outline, fontSize: 10 },
    advisory: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      borderWidth: 1,
    },
    advisoryText: { flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
    row: { flexDirection: 'row', gap: 12 },
    quickAccess: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    quickAccessLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
    quickAccessIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    quickAccessTitle: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 15 },
    quickAccessSubtitle: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, marginTop: 1 },
    section: { gap: 10 },
    sectionTitle: { fontFamily: fonts.title, color: c.onSurface, fontSize: 17 },
    sectionList: { gap: 10 },
    miniCard: { gap: 10 },
    miniCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    miniCardHeaderText: { flex: 1 },
    miniCardTitle: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 14 },
    miniCardSubtitle: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, marginTop: 1 },
    miniCardPct: { fontFamily: fonts.title, color: c.onSurfaceVariant, fontSize: 15 },
    miniCardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    miniCardFooterText: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, flexShrink: 1 },
    progressHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
    progressLabel: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 14 },
    progressPercent: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 13 },
    progressLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 10 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
    legendDot: { width: 8, height: 8, borderRadius: 4 },
    legendText: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12, flexShrink: 1 },
  });

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function SkeletonBlocks() {
  return (
    <View testID="dashboard-skeleton" style={{ gap: 14 }}>
      <Skeleton height={132} radius={radius.lg} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Skeleton height={104} radius={radius.lg} style={{ flex: 1 }} />
        <Skeleton height={104} radius={radius.lg} style={{ flex: 1 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Skeleton height={104} radius={radius.lg} style={{ flex: 1 }} />
        <Skeleton height={104} radius={radius.lg} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

export default function DashboardScreen() {
  const pollInterval = useScreenPolling();
  const { user } = useAuth();
  const showCards = hasModule(user, 'tarjetas');
  const showCuotas = hasModule(user, 'cuotas');
  const showVencimientos = hasModule(user, 'vencimientos');
  const navigation = useNavigation<Nav>();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const current = useCurrentDate();
  const monthName = MONTH_NAMES[current.monthNumber - 1];

  const {
    data: summary,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['summary'],
    refetchInterval: pollInterval,
    queryFn: summaryService.get,
    staleTime: 0,
    retry: 1,
  });

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications'],
    refetchInterval: pollInterval,
    queryFn: notificationsService.getAll,
    staleTime: 0,
    retry: 1,
  });

  const { data: creditCards = [] } = useQuery({
    queryKey: ['credit-cards'],
    refetchInterval: pollInterval,
    queryFn: creditCardsService.getAll,
    enabled: showCards,
    staleTime: 0,
    retry: 1,
  });

  const { data: cuotas = [] } = useQuery({
    queryKey: ['cuotas'],
    refetchInterval: pollInterval,
    queryFn: cuotasService.getAll,
    enabled: showCuotas,
    staleTime: 0,
    retry: 1,
  });

  const { data: monthTransactions = [] } = useQuery({
    queryKey: ['transactions-recent', current.year, current.monthNumber],
    refetchInterval: pollInterval,
    queryFn: () => transactionsService.getByMonth(current.year, current.monthNumber),
    staleTime: 0,
    retry: 1,
  });

  const { data: debtHealth } = useQuery({
    queryKey: ['debt-health'],
    refetchInterval: pollInterval,
    queryFn: summaryService.getDebtHealth,
    staleTime: 0,
    retry: 1,
  });

  const { refreshing, onRefresh } = useManualRefresh(refetch);

  const currency = summary?.currency;
  const fmt = (amount: number) => formatMoney(amount, currency);
  const totalIngresos = summary?.totalIngresos ?? 0;
  const totalGastos = summary?.totalGastos ?? 0;
  const balance = summary?.balance ?? (totalIngresos - totalGastos);
  const emergencyFund = summary?.emergencyFund ?? 0;

  // This month's performance (hero, cards, ring, advisory) uses the real month
  // block when the backend provides it; planned budget totals are only a
  // fallback for older/cached responses and are labeled as plan.
  const hasMonthBlock = summary?.monthRemaining != null;
  const monthIncome = summary?.monthIncome;
  const monthSpent = summary?.monthSpent;
  const heroAmount = hasMonthBlock ? summary!.monthRemaining! : balance;
  const performanceIncome = hasMonthBlock ? (monthIncome ?? 0) : totalIngresos;
  const performanceSpent = hasMonthBlock ? (monthSpent ?? 0) : totalGastos;
  const heroSavingsRate = hasMonthBlock
    ? (monthIncome && monthIncome > 0 ? (heroAmount / monthIncome) * 100 : undefined)
    : summary?.savingsRate;

  const isBalancePositive = heroAmount >= 0;
  const balanceTone: Tone = isBalancePositive ? 'ok' : 'danger';
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeCuotas = cuotas.filter((c) => c.paidInstallments < c.totalInstallments);

  const usedRatio = performanceIncome > 0 ? performanceSpent / performanceIncome : 0;
  const usedPct = Math.min(100, Math.round(usedRatio * 100));
  const heroUsedRatio = usedRatio;
  const heroUsedPct = usedPct;

  const isPlanFallback = !hasMonthBlock;
  let advisoryTone: Tone = 'ok';
  let advisoryIcon: keyof typeof Ionicons.glyphMap = 'checkmark-circle-outline';
  let advisoryText = isPlanFallback
    ? 'Según tu presupuesto, tus gastos están bajo control.'
    : 'Vas por buen camino: tus gastos están bajo control este mes.';
  if (performanceIncome <= 0 && performanceSpent <= 0) {
    advisoryTone = 'info';
    advisoryIcon = 'information-circle-outline';
    advisoryText = isPlanFallback
      ? 'Aún no hay movimientos en tu presupuesto. Registra tus ingresos y gastos para ver tu panorama.'
      : 'Aún no hay movimientos este mes. Registra tus ingresos y gastos para ver tu panorama.';
  } else if (heroAmount < 0) {
    advisoryTone = 'danger';
    advisoryIcon = 'alert-circle-outline';
    advisoryText = isPlanFallback
      ? 'Según tu presupuesto, estás gastando más de lo que ingresas.'
      : 'Estás gastando más de lo que ingresas este mes.';
  } else if (usedRatio > 0.8) {
    advisoryTone = 'warn';
    advisoryIcon = 'warning-outline';
    advisoryText = isPlanFallback
      ? 'Según tu presupuesto, ya usaste más del 80% de tus ingresos del mes.'
      : 'Ya usaste más del 80% de tus ingresos del mes.';
  }

  const showSummary = !isLoading && !isError;

  const daysLeft = daysInMonth(current.year, current.monthNumber) - current.day + 1;
  const perDay = heroAmount > 0 && daysLeft > 0 ? heroAmount / daysLeft : 0;
  const recent = [...monthTransactions]
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
    .slice(0, 3);
  const todayStart = parseLocalDate(current.todayISO).getTime();
  const relativeDay = (iso: string): string => {
    const date = parseLocalDate(iso);
    const diff = Math.round((todayStart - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86400000);
    if (diff === 0) return 'Hoy';
    if (diff === 1) return 'Ayer';
    return `${date.getDate()} ${MONTH_NAMES[date.getMonth()].slice(0, 3).toLowerCase()}`;
  };

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <Reveal index={0}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.greeting} numberOfLines={1} adjustsFontSizeToFit>
              {getGreeting()}, {user?.name?.split(' ')[0] ?? 'usuario'}
            </Text>
            <Text style={styles.subheading}>{monthName} {current.year}</Text>
          </View>
          <Pressable
            style={styles.bellBtn}
            onPress={() => navigation.navigate('Notificaciones')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Notificaciones"
          >
            <Ionicons name="notifications-outline" size={22} color={colors.onSurface} />
            {unreadCount > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </Pressable>
        </View>
      </Reveal>

      <PendingSyncBanner
        onPress={() => (navigation.navigate as (screen: string, params: object) => void)('Mas', { screen: 'Sincronizacion' })}
      />

      <InstallmentRemindersCard />

      {isLoading && <SkeletonBlocks />}

      {isError && (
        <Reveal index={1}>
          <Card>
            <ErrorState
              message="No se pudieron cargar tus datos. Revisa tu conexión e inténtalo de nuevo."
              onRetry={() => refetch()}
            />
          </Card>
        </Reveal>
      )}

      {showSummary && (
        <>
          <Reveal index={1}>
            <View style={styles.hero}>
              <View style={styles.heroGlow} pointerEvents="none" />
              <View style={styles.heroRow}>
                <View style={styles.heroText}>
                  <Text style={styles.heroEyebrow}>{isBalancePositive ? 'Te quedan este mes' : 'Te pasaste este mes'}</Text>
                  <Text style={styles.heroBig} numberOfLines={1} adjustsFontSizeToFit>
                    {isBalancePositive ? '+' : ''}{fmt(heroAmount)}
                  </Text>
                  {perDay > 0 ? (
                    <Text style={styles.heroSub}>{fmt(perDay)} por día · faltan {daysLeft} {daysLeft === 1 ? 'día' : 'días'}</Text>
                  ) : null}
                  {heroSavingsRate != null && (
                    <Text style={styles.heroSub}>
                      Tasa de ahorro <Text style={{ fontFamily: fonts.bold }}>{heroSavingsRate.toFixed(1)}%</Text>
                    </Text>
                  )}
                </View>
                <View style={{ width: 84, height: 84, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={styles.heroRingBase} />
                  <ProgressRing value={heroUsedRatio} size={84} thickness={9} color={colors.onBrand}>
                    <Text style={styles.heroRingValue}>{heroUsedPct}%</Text>
                    <Text style={styles.heroRingCaption}>usado</Text>
                  </ProgressRing>
                </View>
              </View>
            </View>
          </Reveal>

          <Reveal index={2}>
            <View
              style={[
                styles.advisory,
                { backgroundColor: toneTint(colors, advisoryTone), borderColor: toneInk(colors, advisoryTone) + '40' },
              ]}
            >
              <Ionicons name={advisoryIcon} size={20} color={toneInk(colors, advisoryTone)} />
              <Text style={[styles.advisoryText, { color: toneInk(colors, advisoryTone) }]}>{advisoryText}</Text>
            </View>
          </Reveal>

          <Reveal index={3} style={{ gap: 12 }}>
            <View style={styles.row}>
              <StatCard title={hasMonthBlock ? 'Ingresos' : 'Ingresos (plan)'} value={fmt(performanceIncome)} icon="trending-up-outline" tone="ok" />
              <StatCard title={hasMonthBlock ? 'Gastos' : 'Gastos (plan)'} value={fmt(performanceSpent)} icon="trending-down-outline" tone="danger" />
            </View>
          </Reveal>
        </>
      )}

      {debtHealth && debtHealth.status !== 'sin_deudas' && (
        <Reveal index={4}>
          <DebtHealthCard data={debtHealth} fmt={fmt} />
        </Reveal>
      )}

      {showVencimientos && (
      <Reveal index={4}>
        <Card onPress={() => navigation.navigate('Vencimientos')}>
          <View style={styles.quickAccess}>
            <View style={styles.quickAccessLeft}>
              <View style={[styles.quickAccessIcon, { backgroundColor: colors.infoTint }]}>
                <Ionicons name="calendar-outline" size={19} color={colors.infoInk} />
              </View>
              <View>
                <Text style={styles.quickAccessTitle}>Vencimientos</Text>
                <Text style={styles.quickAccessSubtitle}>Próximos pagos del hogar</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.outline} />
          </View>
        </Card>
      </Reveal>
      )}

      {recent.length > 0 && (
        <Reveal index={5} style={styles.section}>
          <View style={styles.recentHead}>
            <Text style={styles.sectionTitle}>Últimos movimientos</Text>
            <Pressable onPress={() => navigation.navigate('Movimientos')} accessibilityRole="link" accessibilityLabel="Ver todos los movimientos" hitSlop={8}>
              <Text style={styles.recentLink}>Ver todos</Text>
            </Pressable>
          </View>
          <Card padded={false} style={{ paddingHorizontal: 16 }}>
            {recent.map((tx, i) => {
              const isIncome = tx.tipo !== 'gasto';
              const tone: Tone = isIncome ? 'ok' : 'info';
              return (
                <View key={tx.id}>
                  {i > 0 ? <View style={styles.recentDivider} /> : null}
                  <View style={styles.recentRow}>
                    <View style={[styles.recentIcon, { backgroundColor: toneTint(colors, tone) }]}>
                      <Ionicons name={isIncome ? 'arrow-down-outline' : 'arrow-up-outline'} size={19} color={toneInk(colors, tone)} />
                    </View>
                    <View style={styles.recentText}>
                      <Text style={styles.recentTitle} numberOfLines={1}>{tx.concepto}</Text>
                      <Text style={styles.recentMeta} numberOfLines={1}>
                        {relativeDay(tx.fecha)}{tx.categoria ? ` · ${tx.categoria}` : ''}
                      </Text>
                    </View>
                    <Text style={[styles.recentAmount, { color: isIncome ? toneInk(colors, 'ok') : colors.onSurface }]}>
                      {isIncome ? '+' : '−'}{fmt(Number(tx.monto))}
                    </Text>
                  </View>
                </View>
              );
            })}
          </Card>
        </Reveal>
      )}

      {showCards && creditCards.some((card) => card.tipo !== 'debit') && (
        <Reveal index={5} style={styles.section}>
          <Text style={styles.sectionTitle}>Tarjetas de crédito</Text>
          <View style={styles.sectionList}>
            {creditCards.filter((card) => card.tipo !== 'debit').map((card) => {
              const available = card.lineaCredito - card.saldoActual;
              const utilization = card.utilizationPercent ?? (
                card.lineaCredito > 0
                  ? Math.min(100, (card.saldoActual / card.lineaCredito) * 100)
                  : 0
              );
              const utilTone: Tone = utilization > 80 ? 'danger' : utilization > 50 ? 'warn' : 'ok';
              return (
                <Card key={card.id} style={styles.miniCard}>
                  <View style={styles.miniCardHeader}>
                    <View style={styles.miniCardHeaderText}>
                      <Text style={styles.miniCardTitle} numberOfLines={1}>{card.nombreTarjeta}</Text>
                      <Text style={styles.miniCardSubtitle} numberOfLines={1}>{card.banco}</Text>
                    </View>
                    <Text style={[styles.miniCardPct, { color: toneInk(colors, utilTone) }]}>
                      {utilization.toFixed(0)}%
                    </Text>
                  </View>
                  <ProgressBar value={utilization / 100} tone={utilTone} height={6} />
                  <View style={styles.miniCardFooter}>
                    <Text style={styles.miniCardFooterText}>Disponible: {fmt(available)}</Text>
                    <Text style={styles.miniCardFooterText}>Límite: {fmt(card.lineaCredito)}</Text>
                  </View>
                </Card>
              );
            })}
          </View>
        </Reveal>
      )}

      {showCuotas && activeCuotas.length > 0 && (
        <Reveal index={6} style={styles.section}>
          <Text style={styles.sectionTitle}>Cuotas activas</Text>
          <View style={styles.sectionList}>
            {activeCuotas.map((cuota) => {
              const pct = cuota.totalInstallments > 0
                ? Math.min(100, (cuota.paidInstallments / cuota.totalInstallments) * 100)
                : 0;
              return (
                <Card key={cuota.id} style={styles.miniCard}>
                  <View style={styles.miniCardHeader}>
                    <Text style={[styles.miniCardTitle, { flex: 1 }]} numberOfLines={1}>{cuota.description}</Text>
                    <Text style={styles.miniCardPct}>
                      {cuota.paidInstallments}/{cuota.totalInstallments}
                    </Text>
                  </View>
                  <ProgressBar value={pct / 100} tone="info" height={6} />
                  <Text style={styles.miniCardFooterText}>
                    Cuota mensual: {fmt(cuota.installmentAmount)}
                  </Text>
                </Card>
              );
            })}
          </View>
        </Reveal>
      )}

      {showSummary && performanceIncome > 0 && (
        <Reveal index={7}>
          <Card>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>Ingresos vs Gastos{hasMonthBlock ? '' : ' (plan)'}</Text>
              <Text style={styles.progressPercent}>{usedPct}% usado</Text>
            </View>
            <ProgressBar value={usedRatio} tone={performanceSpent > performanceIncome ? 'danger' : 'info'} />
            <View style={styles.progressLegend}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: colors.okInk }]} />
                <Text style={styles.legendText}>Ingresos: {fmt(performanceIncome)}</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: colors.dangerInk }]} />
                <Text style={styles.legendText}>Gastos: {fmt(performanceSpent)}</Text>
              </View>
            </View>
          </Card>
        </Reveal>
      )}
    </Screen>
  );
}
