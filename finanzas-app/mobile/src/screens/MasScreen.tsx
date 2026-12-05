import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { MasStackParamList, RootStackParamList } from '../navigation/types';
import { useAuth } from '../context/AuthContext';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { hasModule, ModuleKey } from '../utils/modules';
import { Card, PageHeader, Reveal, Screen } from '../components/ui';
import { netWorthService } from '../services/netWorth.service';
import { emergencyFundService } from '../services/emergencyFund.service';
import { summaryService } from '../services/summary.service';
import { useMoney } from '../hooks/useMoney';
import { loadOutbox, useOutbox } from '../offline/outbox';

type Nav = NativeStackNavigationProp<MasStackParamList & RootStackParamList>;
type Destination = keyof (MasStackParamList & RootStackParamList);

interface Entry {
  label: string;
  hint: string;
  icon: keyof typeof Ionicons.glyphMap;
  to: Destination;
  /** Module key; entries without one are always shown. */
  module?: ModuleKey;
}

interface Group {
  title: string;
  entries: Entry[];
}

// Navigation from the hub reaches both this stack and the root stack (React Navigation bubbles up).
export const MAS_GROUPS: Group[] = [
  {
    title: 'Finanzas',
    entries: [
      { label: 'Movimientos', hint: 'Libro de todos tus ingresos y gastos', icon: 'swap-horizontal-outline', to: 'Movimientos', module: 'transacciones' },
      { label: 'Metas', hint: 'Tus metas de ahorro', icon: 'trophy-outline', to: 'MetasList', module: 'ahorros' },
      { label: 'Tarjetas de crédito', hint: 'Límites, saldos y uso', icon: 'card-outline', to: 'Tarjetas', module: 'tarjetas' },
      { label: 'Cuotas', hint: 'Compras a plazos', icon: 'layers-outline', to: 'Cuotas', module: 'cuotas' },
    ],
  },
  {
    title: 'Ahorro y patrimonio',
    entries: [
      { label: 'Fondo de emergencia', hint: 'Cobertura en meses', icon: 'shield-checkmark-outline', to: 'FondoEmergencia', module: 'fondo-emergencia' },
      { label: 'Patrimonio', hint: 'Activos, pasivos y evolución', icon: 'trending-up-outline', to: 'Patrimonio', module: 'patrimonio' },
    ],
  },
  {
    title: 'Hogar',
    entries: [
      { label: 'Lista de compras', hint: 'Compras del hogar', icon: 'cart-outline', to: 'ShoppingList', module: 'compras' },
      { label: 'Gastos del hogar', hint: 'Detalle por lugar: mercado, salidas, shopper', icon: 'receipt-outline', to: 'ExpenseRegistry', module: 'registro-gastos' },
    ],
  },
  {
    title: 'Calendario',
    entries: [{ label: 'Vencimientos', hint: 'Próximos pagos del hogar', icon: 'calendar-outline', to: 'Vencimientos', module: 'vencimientos' }],
  },
  {
    title: 'Cuenta',
    entries: [
      { label: 'Sincronización', hint: 'Lo guardado sin conexión', icon: 'sync-outline', to: 'Sincronizacion' },
      { label: 'Perfil y ajustes', hint: 'Apariencia, privacidad y sesión', icon: 'person-outline', to: 'Perfil' },
    ],
  },
];

const createStyles = (c: ThemeColors) => ({
  group: { gap: 8 },
  groupTitle: { fontFamily: fonts.semibold, fontSize: 11, color: c.onSurfaceVariant, textTransform: 'uppercase' as const, letterSpacing: 1, paddingHorizontal: 4 },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 14, paddingVertical: 12, paddingHorizontal: 14 },
  rowBorder: { borderTopWidth: 1, borderTopColor: c.border },
  icon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.infoTint, alignItems: 'center' as const, justifyContent: 'center' as const },
  label: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  hint: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, marginTop: 1 },
  live: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurface },
});

const WEEK_DAYS = 7;

/** "2,5 meses" / "1 mes": one decimal at most, comma as separator. */
function formatMonths(months: number): string {
  const rounded = Math.round(months * 10) / 10;
  return `${String(rounded).replace('.', ',')} ${rounded === 1 ? 'mes' : 'meses'}`;
}

/**
 * Live value shown at the right of some entries. Each one reuses the query key of its own screen, so
 * the cache is shared; a failure just hides the value, and a module the edition hides is never asked for.
 */
function useLiveValues(has: (module: ModuleKey) => boolean): Partial<Record<Destination, string>> {
  const fmt = useMoney();
  const netWorth = useQuery({
    queryKey: ['net-worth'],
    queryFn: () => netWorthService.getOverview(),
    enabled: has('patrimonio'),
    retry: false,
  });
  const coverage = useQuery({
    queryKey: ['emergency-fund-coverage'],
    queryFn: () => emergencyFundService.getCoverage(),
    enabled: has('fondo-emergencia'),
    retry: false,
  });
  const bills = useQuery({
    queryKey: ['upcoming-bills'],
    queryFn: () => summaryService.getUpcomingBills(),
    enabled: has('vencimientos'),
    retry: false,
  });

  const values: Partial<Record<Destination, string>> = {};
  const worth = netWorth.data?.summary?.netWorth;
  if (typeof worth === 'number') values.Patrimonio = fmt(worth);
  const months = coverage.data?.monthsCovered;
  if (typeof months === 'number') values.FondoEmergencia = formatMonths(months);
  const thisWeek = (bills.data ?? []).filter((b) => b.daysUntilDue <= WEEK_DAYS).length;
  if (thisWeek > 0) values.Vencimientos = `${thisWeek} esta semana`;
  return values;
}

export default function MasScreen() {
  const navigation = useNavigation<Nav>();
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const live = useLiveValues((module) => hasModule(user, module));
  const outbox = useOutbox();
  useEffect(() => {
    void loadOutbox();
  }, []);
  const pendingCount = outbox.filter((op) => op.userId === user?.id).length;
  if (pendingCount > 0) live.Sincronizacion = `${pendingCount} pendiente${pendingCount === 1 ? '' : 's'}`;

  const visibleGroups = MAS_GROUPS.map((group) => ({
    ...group,
    entries: group.entries.filter((entry) => !entry.module || hasModule(user, entry.module)),
  })).filter((group) => group.entries.length > 0);

  return (
    <Screen>
      <Reveal index={0}>
        <PageHeader title="Más" subtitle={user?.name ? `Sesión de ${user.name}` : undefined} />
      </Reveal>
      {visibleGroups.map((group, groupIndex) => (
        <Reveal key={group.title} index={groupIndex + 1}>
          <View style={styles.group}>
            <Text style={styles.groupTitle}>{group.title}</Text>
            <Card padded={false}>
              {group.entries.map((entry, i) => (
                <Pressable
                  key={entry.to}
                  accessibilityRole="button"
                  accessibilityLabel={entry.label}
                  onPress={() => (navigation.navigate as (screen: Destination) => void)(entry.to)}
                  style={({ pressed }) => [styles.row, i > 0 && styles.rowBorder, pressed && { opacity: 0.7 }]}
                >
                  <View style={styles.icon}>
                    <Ionicons name={entry.icon} size={20} color={colors.infoInk} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>{entry.label}</Text>
                    <Text style={styles.hint}>{entry.hint}</Text>
                  </View>
                  {!!live[entry.to] && <Text style={styles.live}>{live[entry.to]}</Text>}
                  <Ionicons name="chevron-forward" size={18} color={colors.outline} />
                </Pressable>
              ))}
            </Card>
          </View>
        </Reveal>
      ))}
    </Screen>
  );
}
