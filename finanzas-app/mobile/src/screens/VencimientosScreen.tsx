import { useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { summaryService } from '../services/summary.service';
import { UpcomingBill } from '../types';
import { useMoney } from '../hooks/useMoney';
import { useManualRefresh } from '../hooks/useManualRefresh';
import { parseLocalDate } from '../utils/dates';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius, toneInk, toneTint } from '../theme/tokens';
import type { ThemeColors, Tone } from '../theme/tokens';
import { Card, EmptyState, ErrorState, Reveal, Screen, Skeleton } from '../components/ui';

const TYPE_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  credit_card: 'card-outline',
  loan: 'business-outline',
  cuota: 'receipt-outline',
};

// Filter chips of the design: bill type -> label ("Deudas" are the loans).
const TYPE_FILTERS: { key: string; label: string }[] = [
  { key: 'credit_card', label: 'Tarjetas' },
  { key: 'cuota', label: 'Cuotas' },
  { key: 'loan', label: 'Deudas' },
];

/** Bills due within this many days go in the "Esta semana" group. */
const WEEK_DAYS = 7;

type Row = { kind: 'header'; key: string; title: string; total: number } | { kind: 'bill'; key: string; bill: UpcomingBill };

function urgencyTone(daysUntilDue: number): Tone {
  if (daysUntilDue <= 3) return 'danger';
  if (daysUntilDue <= 7) return 'warn';
  return 'info';
}

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    listContent: { padding: 16, paddingBottom: 32, gap: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 18, paddingRight: 14 },
    iconWrap: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowContent: { flex: 1, gap: 2 },
    rowName: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 14 },
    rowDate: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    rowRight: { alignItems: 'flex-end', gap: 2 },
    rowAmount: { fontFamily: fonts.title, color: c.onSurface, fontSize: 14 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
    chip: { paddingHorizontal: 14, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surfaceContainer },
    chipActive: { borderColor: c.brand, backgroundColor: c.panel },
    chipText: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 13 },
    chipTextActive: { color: c.onSurface, fontFamily: fonts.semibold },
    groupHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 6 },
    groupTitle: { fontFamily: fonts.semibold, color: c.onSurfaceVariant, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8 },
    groupTotal: { fontFamily: fonts.title, color: c.onSurface, fontSize: 15 },
    rowDays: { fontFamily: fonts.semibold, fontSize: 11 },
  });

function BillRow({ bill }: { bill: UpcomingBill }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const tone = urgencyTone(bill.daysUntilDue);
  const ink = toneInk(colors, tone);
  const icon = TYPE_ICON[bill.type] ?? 'calendar-outline';

  return (
    <Card padded={false} accent={ink}>
      <View style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: toneTint(colors, tone) }]}>
          <Ionicons name={icon} size={18} color={ink} />
        </View>
        <View style={styles.rowContent}>
          <Text style={styles.rowName} numberOfLines={1}>{bill.name}</Text>
          <Text style={styles.rowDate}>
            Vence {parseLocalDate(bill.dueDate).toLocaleDateString('es-CU', {
              day: 'numeric',
              month: 'short',
            })}
          </Text>
        </View>
        <View style={styles.rowRight}>
          <Text style={styles.rowAmount}>{fmt(bill.amount)}</Text>
          <Text style={[styles.rowDays, { color: ink }]}>
            {bill.daysUntilDue <= 0 ? 'Hoy' : `${bill.daysUntilDue} días`}
          </Text>
        </View>
      </View>
    </Card>
  );
}

function SkeletonBlocks() {
  return (
    <View testID="vencimientos-skeleton" style={{ gap: 10 }}>
      <Skeleton height={64} radius={radius.lg} />
      <Skeleton height={64} radius={radius.lg} />
      <Skeleton height={64} radius={radius.lg} />
      <Skeleton height={64} radius={radius.lg} />
    </View>
  );
}

export default function VencimientosScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const {
    data: bills = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['upcoming-bills'],
    queryFn: () => summaryService.getUpcomingBills(),
    staleTime: 0,
    retry: 1,
  });

  const { refreshing, onRefresh } = useManualRefresh(refetch);
  const fmt = useMoney();
  const [filter, setFilter] = useState<string | null>(null);

  // Chips only for the types that exist, and only when there is something to choose between.
  const presentFilters = TYPE_FILTERS.filter((f) => bills.some((b) => b.type === f.key));
  const shown = filter ? bills.filter((b) => b.type === filter) : bills;
  const week = shown.filter((b) => b.daysUntilDue <= WEEK_DAYS);
  const later = shown.filter((b) => b.daysUntilDue > WEEK_DAYS);
  const sum = (list: UpcomingBill[]) => list.reduce((s, b) => s + Number(b.amount || 0), 0);
  const rows: Row[] = [];
  const addGroup = (id: string, title: string, list: UpcomingBill[]) => {
    if (list.length === 0) return;
    rows.push({ kind: 'header', key: `h-${id}`, title, total: sum(list) });
    list.forEach((bill, i) => rows.push({ kind: 'bill', key: `${bill.type}-${bill.name}-${id}-${i}`, bill }));
  };
  addGroup('week', 'Esta semana', week);
  addGroup('later', 'Después', later);

  if (isLoading) {
    return (
      <Screen edges={['bottom']}>
        <SkeletonBlocks />
      </Screen>
    );
  }

  if (isError && bills.length === 0) {
    return (
      <Screen edges={['bottom']} refreshing={refreshing} onRefresh={onRefresh}>
        <Card>
          <ErrorState
            message="No se pudieron cargar los vencimientos. Revisa tu conexión e inténtalo de nuevo."
            onRetry={() => refetch()}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen scroll={false} edges={['bottom']}>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.key}
        renderItem={({ item, index }) =>
          item.kind === 'header' ? (
            <View style={styles.groupHeader}>
              <Text style={styles.groupTitle}>{item.title}</Text>
              <Text style={styles.groupTotal}>{fmt(item.total)}</Text>
            </View>
          ) : (
            <Reveal index={Math.min(index, 7)}>
              <BillRow bill={item.bill} />
            </Reveal>
          )
        }
        ListHeaderComponent={
          presentFilters.length > 1 ? (
            <View style={styles.chipRow}>
              {[{ key: null as string | null, label: 'Todos' }, ...presentFilters].map((f) => {
                const active = filter === f.key;
                return (
                  <TouchableOpacity
                    key={f.label}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setFilter(f.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : undefined
        }
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
        ListEmptyComponent={
          <Card>
            <EmptyState
              icon="calendar-outline"
              title="Sin vencimientos próximos"
              subtitle="No hay pagos programados en los próximos 30 días"
            />
          </Card>
        }
      />
    </Screen>
  );
}
