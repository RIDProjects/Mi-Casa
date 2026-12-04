import { useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../../theme/ThemeContext';
import { fonts, radius } from '../../theme/tokens';
import type { ThemeColors } from '../../theme/tokens';
import { Badge, Card, ProgressBar } from '../ui';
import { Debt, DebtPriority, DebtCoverageStatus } from '../../types';
import { useMoney } from '../../hooks/useMoney';

const PRIORITY_LABEL: Record<DebtPriority, string> = { alta: 'Prioridad alta', media: 'Prioridad media', baja: 'Prioridad baja' };
const PRIORITY_TONE: Record<DebtPriority, 'danger' | 'warn' | 'neutral'> = { alta: 'danger', media: 'warn', baja: 'neutral' };
const COVERAGE_TONE: Record<DebtCoverageStatus, 'ok' | 'warn' | 'neutral'> = { cubierta: 'ok', parcial: 'warn', pendiente: 'neutral' };

interface Props {
  debt: Debt;
  /** How much of this debt is covered by what is owed to me (debts I owe only). */
  coverage?: { status: DebtCoverageStatus; pending: number };
  onMarkPaid: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (id: string) => void;
  /** When given, the card offers the Abonar action. */
  onAddPayment?: (debt: Debt) => void;
}


const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    content: { flex: 1, paddingVertical: 14, paddingLeft: 18, paddingRight: 8, gap: 6 },
    top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    name: { flex: 1, fontFamily: fonts.semibold, color: c.onSurface, fontSize: 15 },
    amount: { fontFamily: fonts.title, fontSize: 16 },
    bottom: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    note: { flex: 1, fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    progressBlock: { gap: 4 },
    progressText: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    abonarBtn: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1.5, borderColor: c.border },
    abonarText: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 12 },
    paidIconBtn: { paddingHorizontal: 6 },
    swipeHint: { paddingRight: 12 },
    actionsContainer: { flexDirection: 'row', alignItems: 'center', marginLeft: 8, gap: 6 },
    actionBtn: {
      width: 64,
      paddingVertical: 16,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      borderRadius: radius.md,
    },
    paidBtn: { backgroundColor: c.okInk },
    deleteBtn: { backgroundColor: c.dangerInk },
    actionText: { fontFamily: fonts.bold, color: c.surface, fontSize: 10 },
  });

type DebtCardStyles = ReturnType<typeof createStyles>;

function RightActions({
  translation,
  styles,
  iconColor,
  onMarkPaid,
  onDelete,
}: {
  translation: SharedValue<number>;
  styles: DebtCardStyles;
  iconColor: string;
  onMarkPaid: () => void;
  onDelete: () => void;
}) {
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(translation.value, [-140, 0], [1, 0.8], Extrapolation.CLAMP) }],
  }));

  return (
    <View style={styles.actionsContainer}>
      <Animated.View style={animatedStyle}>
        <TouchableOpacity style={[styles.actionBtn, styles.paidBtn]} onPress={onMarkPaid} activeOpacity={0.8}>
          <Ionicons name="checkmark-circle-outline" size={20} color={iconColor} />
          <Text style={styles.actionText}>Pagada</Text>
        </TouchableOpacity>
      </Animated.View>
      <Animated.View style={animatedStyle}>
        <TouchableOpacity style={[styles.actionBtn, styles.deleteBtn]} onPress={onDelete} activeOpacity={0.8}>
          <Ionicons name="trash-outline" size={20} color={iconColor} />
          <Text style={styles.actionText}>Eliminar</Text>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

export default function DebtCard({ debt, coverage, onMarkPaid, onDelete, onEdit, onAddPayment }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const swipeableRef = useRef<SwipeableMethods>(null);
  const isTheyOweMe = debt.type === 'they_owe_me';

  const handleMarkPaid = () => {
    swipeableRef.current?.close();
    Alert.alert(
      'Marcar como pagada',
      `¿Confirmar que ${isTheyOweMe ? debt.personName + ' te pagó' : 'le pagaste a ' + debt.personName}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          style: 'default',
          onPress: () => onMarkPaid(debt.id),
        },
      ],
    );
  };

  const handleDelete = () => {
    swipeableRef.current?.close();
    Alert.alert(
      'Eliminar deuda',
      `¿Eliminar la deuda de ${debt.personName}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => onDelete(debt.id),
        },
      ],
    );
  };

  const renderRightActions = (_progress: SharedValue<number>, translation: SharedValue<number>) => (
    <RightActions
      translation={translation}
      styles={styles}
      iconColor={colors.surface}
      onMarkPaid={handleMarkPaid}
      onDelete={handleDelete}
    />
  );

  return (
    <Swipeable
      ref={swipeableRef}
      renderRightActions={renderRightActions}
      rightThreshold={40}
      friction={2}
    >
      <Card
        padded={false}
        accent={isTheyOweMe ? colors.brand : colors.dangerInk}
        onPress={() => onEdit(debt.id)}
      >
        <View style={styles.row}>
          <View style={styles.content}>
            <View style={styles.top}>
              <Text style={styles.name} numberOfLines={1}>{debt.personName}</Text>
              <Text style={[styles.amount, { color: isTheyOweMe ? colors.okInk : colors.dangerInk }]}>
                {isTheyOweMe ? '+' : '-'} {fmt(debt.amount)}
              </Text>
            </View>
            <View style={styles.bottom}>
              <Badge label={isTheyOweMe ? 'Me deben' : 'Les debo'} tone={isTheyOweMe ? 'info' : 'danger'} />
              {!isTheyOweMe && (
                <Badge label={PRIORITY_LABEL[debt.priority ?? 'media']} tone={PRIORITY_TONE[debt.priority ?? 'media']} />
              )}
              {!isTheyOweMe && coverage && (
                <Badge
                  label={
                    coverage.status === 'parcial'
                      ? `Parcial · faltan ${fmt(coverage.pending)}`
                      : coverage.status === 'cubierta' ? 'Cubierta' : 'Pendiente'
                  }
                  tone={COVERAGE_TONE[coverage.status]}
                />
              )}
              {debt.note ? (
                <Text style={styles.note} numberOfLines={1}>
                  {debt.note}
                </Text>
              ) : null}
            </View>
            {(debt.paidAmount ?? 0) > 0 && (
              <View style={styles.progressBlock}>
                <ProgressBar value={(debt.progress ?? 0) / 100} tone="ok" height={6} />
                <Text style={styles.progressText}>
                  {`${Math.round(debt.progress ?? 0)}% pagado · abonado ${fmt(Number(debt.paidAmount))}`}
                </Text>
              </View>
            )}
            {onAddPayment && (
              <TouchableOpacity
                style={styles.abonarBtn}
                onPress={(e) => {
                  e?.stopPropagation?.();
                  onAddPayment(debt);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Abonar a la deuda de ${debt.personName}`}
              >
                <Text style={styles.abonarText}>Abonar</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            style={styles.paidIconBtn}
            onPress={(e) => {
              e.stopPropagation();
              handleMarkPaid();
            }}
            accessibilityLabel={`Marcar como pagada la deuda de ${debt.personName}`}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="checkmark-circle-outline" size={22} color={colors.okInk} />
          </TouchableOpacity>
          <Ionicons name="create-outline" size={16} color={colors.outline} style={styles.swipeHint} />
        </View>
      </Card>
    </Swipeable>
  );
}
