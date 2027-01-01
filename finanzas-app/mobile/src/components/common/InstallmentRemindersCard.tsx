import { useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { installmentRemindersService } from '../../services/installmentReminders.service';
import { InstallmentObligationType, InstallmentReminder } from '../../types';
import { useCurrentDate } from '../../hooks/useCurrentDate';
import { useMoney } from '../../hooks/useMoney';
import { useScreenPolling } from '../../hooks/useScreenPolling';
import { useConnectivity } from '../../offline/connectivity';
import { useTheme, useThemedStyles } from '../../theme/ThemeContext';
import { fonts, radius } from '../../theme/tokens';
import type { ThemeColors } from '../../theme/tokens';
import { Button, Card } from '../ui';

type ReminderAction = 'confirm' | 'dismiss';

const TYPE_ICON: Record<InstallmentObligationType, keyof typeof Ionicons.glyphMap> = {
  cuota: 'receipt-outline',
  loan: 'business-outline',
  debt: 'people-outline',
  card_minimum: 'card-outline',
};

/** Query keys of the obligation each reminder refers to, invalidated after confirming. */
const OBLIGATION_QUERY_KEYS: Record<InstallmentObligationType, string[]> = {
  cuota: ['cuotas'],
  loan: ['loans', 'debt-health'],
  debt: ['debts', 'debtsSummary', 'debts-offset', 'debt-health'],
  card_minimum: ['credit-cards'],
};

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    section: { gap: 10 },
    header: { gap: 2 },
    title: { fontFamily: fonts.title, color: c.onSurface, fontSize: 17 },
    subtitle: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 12 },
    offline: {
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: radius.md,
      backgroundColor: c.warnTint,
      borderWidth: 1,
      borderColor: c.warnInk + '40',
    },
    offlineText: { fontFamily: fonts.medium, color: c.warnInk, fontSize: 12 },
    list: { gap: 10 },
    card: { gap: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    iconWrap: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowContent: { flex: 1, gap: 2 },
    label: { fontFamily: fonts.semibold, color: c.onSurface, fontSize: 15 },
    amount: { fontFamily: fonts.title, color: c.onSurface, fontSize: 16 },
    actions: { flexDirection: 'row', gap: 8 },
    action: { flex: 1 },
  });

export default function InstallmentRemindersCard() {
  const current = useCurrentDate();
  const pollInterval = useScreenPolling();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const qc = useQueryClient();
  const { online } = useConnectivity();
  const inFlight = useRef<Set<string>>(new Set());
  const [busy, setBusy] = useState<{ id: string; action: ReminderAction } | null>(null);

  const { data: reminders = [] } = useQuery({
    queryKey: ['installment-reminders', current.month],
    queryFn: () => installmentRemindersService.getPending(current.month),
    refetchInterval: pollInterval,
    staleTime: 0,
    retry: 1,
  });

  const invalidateFor = async (type: InstallmentObligationType, action: ReminderAction) => {
    const keys: string[][] = [['installment-reminders'], ['notifications']];
    if (action === 'confirm') {
      keys.push(['summary'], ['upcoming-bills'], ['debt-health']);
      for (const key of OBLIGATION_QUERY_KEYS[type] ?? []) keys.push([key]);
    }
    await Promise.all(keys.map((key) => qc.invalidateQueries({ queryKey: key })));
  };

  const run = async (reminder: InstallmentReminder, action: ReminderAction) => {
    if (inFlight.current.has(reminder.id)) return;
    if (!online) {
      Alert.alert('Sin conexión', 'Necesitas conexión para confirmar o descartar este pago.');
      return;
    }
    inFlight.current.add(reminder.id);
    setBusy({ id: reminder.id, action });
    try {
      if (action === 'confirm') {
        await installmentRemindersService.confirm(reminder.id);
      } else {
        await installmentRemindersService.dismiss(reminder.id);
      }
      await invalidateFor(reminder.obligationType, action);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'No se pudo actualizar el recordatorio';
      Alert.alert('Error', Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      inFlight.current.delete(reminder.id);
      setBusy((prev) => (prev && prev.id === reminder.id ? null : prev));
    }
  };

  if (reminders.length === 0) return null;

  const actionsDisabled = !online || !!busy;

  return (
    <View style={styles.section} testID="installment-reminders">
      <View style={styles.header}>
        <Text style={styles.title}>Recordatorios de pago</Text>
        <Text style={styles.subtitle}>Confirma lo que ya pagaste este mes</Text>
      </View>

      {!online && (
        <View style={styles.offline}>
          <Text style={styles.offlineText}>Sin conexión: confirma cuando vuelvas a estar en línea.</Text>
        </View>
      )}

      <View style={styles.list}>
        {reminders.map((reminder) => {
          const icon = TYPE_ICON[reminder.obligationType] ?? 'calendar-outline';
          return (
            <Card key={reminder.id} style={styles.card}>
              <View style={styles.row}>
                <View style={[styles.iconWrap, { backgroundColor: colors.infoTint }]}>
                  <Ionicons name={icon} size={18} color={colors.infoInk} />
                </View>
                <View style={styles.rowContent}>
                  <Text style={styles.label} numberOfLines={2}>
                    {reminder.label || 'Pago pendiente'}
                  </Text>
                  <Text style={styles.amount}>{fmt(Number(reminder.amountLocal) || 0)}</Text>
                </View>
              </View>
              <View style={styles.actions}>
                <Button
                  label="Lo pagué"
                  icon="checkmark-outline"
                  small
                  variant="primary"
                  onPress={() => void run(reminder, 'confirm')}
                  disabled={actionsDisabled}
                  style={styles.action}
                />
                <Button
                  label="No lo pagué"
                  icon="close-outline"
                  small
                  variant="secondary"
                  onPress={() => void run(reminder, 'dismiss')}
                  disabled={actionsDisabled}
                  style={styles.action}
                />
              </View>
            </Card>
          );
        })}
      </View>
    </View>
  );
}
