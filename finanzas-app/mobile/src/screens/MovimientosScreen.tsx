import { useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Pressable, RefreshControl, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { transactionsService } from '../services/transactions.service';
import { Transaction } from '../types';
import { formatMoney } from '../utils/currency';
import { useMoney } from '../hooks/useMoney';
import { addMonthsClamped, parseLocalDate } from '../utils/dates';
import { useCurrentDate } from '../hooks/useCurrentDate';
import { useManualRefresh } from '../hooks/useManualRefresh';
import { RootStackParamList } from '../navigation/types';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { Card, EmptyState, ErrorState, Reveal, Screen, Skeleton } from '../components/ui';
import PendingOpsCard from '../components/PendingOpsCard';
import { METODO_OPTIONS } from './MovimientoFormScreen';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const labelOf = (options: { value: string; label: string }[], value?: string | null): string =>
  options.find((option) => option.value === value)?.label ?? value ?? '';

const formatDay = (fecha: string): string => {
  if (!fecha) return '—';
  const date = parseLocalDate(fecha.split('T')[0]);
  return `${String(date.getDate()).padStart(2, '0')} ${SHORT_MONTHS[date.getMonth()]}`;
};

type Filter = 'todos' | 'gastos' | 'ingresos';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'gastos', label: 'Gastos' },
  { value: 'ingresos', label: 'Ingresos' },
];

interface DayGroup {
  key: string;
  label: string;
  items: Transaction[];
}

const dayKey = (fecha: string): string => (fecha ? fecha.split('T')[0] : '');

/** "Hoy", "Ayer" or "23 nov": the movements of one day share a header. */
const dayLabel = (key: string, today: Date): string => {
  if (!key) return '—';
  const date = parseLocalDate(key);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(today) - start(date)) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  return formatDay(key);
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    listContent: { padding: 16, paddingBottom: 24, gap: 10 },
    header: { gap: 14, marginBottom: 4 },
    monthSelector: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10 },
    monthArrow: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      backgroundColor: c.surfaceContainer,
    },
    monthCenter: { alignItems: 'center' },
    monthName: { fontFamily: fonts.title, color: c.onSurface, fontSize: 19 },
    monthYear: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 13 },
    chips: { flexDirection: 'row', gap: 8 },
    chip: {
      minHeight: 40,
      paddingHorizontal: 16,
      borderRadius: 99,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surfaceContainer,
      borderWidth: 1,
      borderColor: c.border,
    },
    chipOn: { backgroundColor: c.brand, borderColor: c.brand },
    chipText: { fontFamily: fonts.semibold, color: c.onSurfaceVariant, fontSize: 13 },
    chipTextOn: { color: c.onBrand },
    summaryCard: { gap: 12 },
    summaryLabel: {
      fontFamily: fonts.semibold,
      color: c.onSurfaceVariant,
      fontSize: 11,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    summaryAmount: { fontFamily: fonts.title, fontSize: 32, letterSpacing: -0.8 },
    summaryCols: { flexDirection: 'row', gap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border },
    summaryCol: { flex: 1, gap: 2 },
    summaryColLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    summaryRowText: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 13 },
    summaryRowValue: { fontFamily: fonts.title, fontSize: 17, flexShrink: 1 },
    sectionTitle: { fontFamily: fonts.title, color: c.onSurface, fontSize: 17 },
    dayHeader: { fontFamily: fonts.bold, color: c.onSurfaceVariant, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 4, marginBottom: 6 },
    group: { marginBottom: 6 },
    groupCard: { paddingHorizontal: 16 },
    itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
    itemIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    itemContent: { flex: 1, gap: 2 },
    itemName: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 15 },
    itemMeta: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    itemAmountCol: { alignItems: 'flex-end', flexShrink: 0, gap: 2 },
    itemAmount: { fontFamily: fonts.title, fontSize: 15 },
    itemOriginal: { fontFamily: fonts.regular, color: c.outline, fontSize: 11 },
    itemDivider: { height: 1, backgroundColor: c.border },
    deleteBtn: { padding: 10 },
    skeleton: { gap: 14 },
  });

function TransactionRow({
  item,
  onEdit,
  onDelete,
}: {
  item: Transaction;
  onEdit: (item: Transaction) => void;
  onDelete: (item: Transaction) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const isIncome = item.tipo !== 'gasto';
  const ink = isIncome ? colors.okInk : colors.dangerInk;
  const tint = isIncome ? colors.okTint : colors.dangerTint;
  const meta = [item.categoria, labelOf(METODO_OPTIONS, item.metodoPago), item.nombreTarjeta]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.itemRow}>
      <Pressable style={[styles.itemRow, { flex: 1 }]} onPress={() => onEdit(item)} accessibilityRole="button">
        <View style={[styles.itemIcon, { backgroundColor: tint }]}>
          <Ionicons name={isIncome ? 'arrow-down-outline' : 'arrow-up-outline'} size={19} color={ink} />
        </View>
        <View style={styles.itemContent}>
          <Text style={styles.itemName} numberOfLines={2}>{item.concepto}</Text>
          {!!meta && <Text style={styles.itemMeta} numberOfLines={1}>{meta}</Text>}
        </View>
        <View style={styles.itemAmountCol}>
          <Text style={[styles.itemAmount, { color: ink }]}>
            {isIncome ? '+' : '-'}{fmt(Number(item.monto))}
          </Text>
          {!!item.moneda && item.montoOriginal != null && (
            <Text style={styles.itemOriginal}>{formatMoney(Number(item.montoOriginal), item.moneda)}</Text>
          )}
        </View>
      </Pressable>
      <TouchableOpacity style={styles.deleteBtn} onPress={() => onDelete(item)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Eliminar movimiento">
        <Ionicons name="trash-outline" size={16} color={colors.outline} />
      </TouchableOpacity>
    </View>
  );
}

function SkeletonBlocks() {
  const styles = useThemedStyles(createStyles);
  return (
    <View testID="movimientos-skeleton" style={styles.skeleton}>
      <Skeleton height={72} radius={radius.lg} />
      <Skeleton height={170} radius={radius.lg} />
      <Skeleton height={64} radius={radius.lg} />
      <Skeleton height={64} radius={radius.lg} />
    </View>
  );
}

export default function MovimientosScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const navigation = useNavigation<Nav>();
  const qc = useQueryClient();
  const current = useCurrentDate();
  // null = follow the Havana calendar month; a month the user picked stays put
  // when the calendar month rolls over (S5).
  const [pickedMonth, setPickedMonth] = useState<{ year: number; month: number } | null>(null);
  const year = pickedMonth?.year ?? current.year;
  const month = pickedMonth?.month ?? current.monthNumber;
  const [filter, setFilter] = useState<Filter>('todos');

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['transactions', year, month],
    queryFn: () => transactionsService.getByMonth(year, month),
    staleTime: 0,
    retry: 1,
  });
  const { refreshing, onRefresh } = useManualRefresh(refetch);

  const transactions = data ?? [];

  // Same rule as the web page: everything that is not a "gasto" is income.
  const { ingresos, gastos } = useMemo(() => {
    let income = 0;
    let expenses = 0;
    (data ?? []).forEach((t) => {
      if (t.tipo === 'gasto') expenses += Number(t.monto);
      else income += Number(t.monto);
    });
    return { ingresos: income, gastos: expenses };
  }, [data]);
  const balance = ingresos - gastos;

  const groups = useMemo<DayGroup[]>(() => {
    const visible = (data ?? []).filter((t) =>
      filter === 'todos' ? true : filter === 'gastos' ? t.tipo === 'gasto' : t.tipo !== 'gasto',
    );
    const byDay = new Map<string, Transaction[]>();
    visible.forEach((t) => {
      const key = dayKey(t.fecha);
      byDay.set(key, [...(byDay.get(key) ?? []), t]);
    });
    const today = parseLocalDate(current.todayISO);
    return [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
      .map(([key, items]) => ({ key, label: dayLabel(key, today), items }));
  }, [data, filter, current.todayISO]);

  const deleteMut = useMutation({
    mutationFn: (id: string) => transactionsService.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['summary'] });
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || err?.message || 'No se pudo eliminar';
      Alert.alert('Error', Array.isArray(msg) ? msg.join(', ') : msg);
    },
  });

  const confirmDelete = (item: Transaction) => {
    Alert.alert('Eliminar movimiento', `¿Eliminar "${item.concepto}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: () => deleteMut.mutate(item.id) },
    ]);
  };

  const stepMonth = (delta: number) => {
    const next = addMonthsClamped(year, month, 1, delta);
    setPickedMonth({ year: next.year, month: next.month });
  };
  const prevMonth = () => stepMonth(-1);
  const nextMonth = () => stepMonth(1);

  const monthSelector = (
    <Reveal index={0}>
      <Card padded={false} style={styles.monthSelector}>
        <TouchableOpacity style={styles.monthArrow} onPress={prevMonth} accessibilityRole="button" accessibilityLabel="Mes anterior">
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </TouchableOpacity>
        <View style={styles.monthCenter}>
          <Text style={styles.monthName}>{MONTH_NAMES[month - 1]}</Text>
          <Text style={styles.monthYear}>{year}</Text>
        </View>
        <TouchableOpacity style={styles.monthArrow} onPress={nextMonth} accessibilityRole="button" accessibilityLabel="Mes siguiente">
          <Ionicons name="chevron-forward" size={22} color={colors.onSurface} />
        </TouchableOpacity>
      </Card>
    </Reveal>
  );

  if (isLoading) {
    return (
      <Screen edges={['bottom']}>
        <SkeletonBlocks />
      </Screen>
    );
  }

  if (isError && !data) {
    return (
      <Screen edges={['bottom']} refreshing={refreshing} onRefresh={onRefresh}>
        {monthSelector}
        <Card>
          <ErrorState
            message="No se pudieron cargar los movimientos. Revisa tu conexión e inténtalo de nuevo."
            onRetry={() => refetch()}
          />
        </Card>
      </Screen>
    );
  }

  const ListHeader = (
    <View style={styles.header}>
      {monthSelector}

      <Reveal index={1}>
        <Card style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Balance del mes</Text>
          <Text
            style={[styles.summaryAmount, { color: balance < 0 ? colors.dangerInk : colors.onSurface }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {balance < 0 ? '-' : ''}{fmt(Math.abs(balance))}
          </Text>
          <View style={styles.summaryCols}>
            <View style={styles.summaryCol}>
              <View style={styles.summaryColLabel}>
                <Ionicons name="arrow-up-circle-outline" size={16} color={colors.okInk} />
                <Text style={styles.summaryRowText}>Ingresos</Text>
              </View>
              <Text style={[styles.summaryRowValue, { color: colors.okInk }]} numberOfLines={1} adjustsFontSizeToFit>{fmt(ingresos)}</Text>
            </View>
            <View style={styles.summaryCol}>
              <View style={styles.summaryColLabel}>
                <Ionicons name="arrow-down-circle-outline" size={16} color={colors.dangerInk} />
                <Text style={styles.summaryRowText}>Gastos</Text>
              </View>
              <Text style={[styles.summaryRowValue, { color: colors.dangerInk }]} numberOfLines={1} adjustsFontSizeToFit>{fmt(gastos)}</Text>
            </View>
          </View>
        </Card>
      </Reveal>

      <PendingOpsCard kinds={['transaction']} />

      <Reveal index={2}>
        <View style={styles.chips} accessibilityRole="tablist">
          {FILTERS.map((option) => {
            const on = filter === option.value;
            return (
              <Pressable
                key={option.value}
                style={[styles.chip, on && styles.chipOn]}
                onPress={() => setFilter(option.value)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Filtro ${option.label}`}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Reveal>
    </View>
  );

  return (
    <Screen scroll={false} edges={['bottom']}>
      <FlatList
        data={groups}
        keyExtractor={(group) => group.key}
        renderItem={({ item: group, index }) => (
          <Reveal index={Math.min(index, 6) + 3} style={styles.group}>
            <Text style={styles.dayHeader}>{group.label}</Text>
            <Card padded={false} style={styles.groupCard}>
              {group.items.map((tx, i) => (
                <View key={tx.id}>
                  {i > 0 ? <View style={styles.itemDivider} /> : null}
                  <TransactionRow
                    item={tx}
                    onEdit={(t) => navigation.navigate('MovimientoForm', { transaction: t })}
                    onDelete={confirmDelete}
                  />
                </View>
              ))}
            </Card>
          </Reveal>
        )}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={
          <Card>
            <EmptyState
              icon="swap-vertical-outline"
              title="Sin movimientos"
              subtitle={`No hay transacciones en ${MONTH_NAMES[month - 1]} ${year}`}
            />
          </Card>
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
      />
    </Screen>
  );
}
