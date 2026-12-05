import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { loadOutbox, OpKind, OutboxOp, useOutbox } from '../offline/outbox';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { Card } from './ui';

const createStyles = (c: ThemeColors) => ({
  title: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface },
  note: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, marginTop: 2, marginBottom: 6 },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingVertical: 8 },
  rowBorder: { borderTopWidth: 1, borderTopColor: c.border },
  name: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  detail: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant },
  error: { fontFamily: fonts.regular, fontSize: 12, color: c.dangerInk, marginTop: 2 },
  pill: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontFamily: fonts.semibold, fontSize: 12 },
});

const STATUS: Record<OutboxOp['status'], { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  pending: { label: 'Pendiente', icon: 'time-outline' },
  sending: { label: 'Enviando', icon: 'sync-outline' },
  attention: { label: 'Requiere atención', icon: 'alert-circle-outline' },
};

/** How many records of these kinds wait on the phone for the signed-in user (0 renders nothing). */
export function usePendingCount(kinds: OpKind[]): number {
  const { user } = useAuth();
  const ops = useOutbox();
  return ops.filter((op) => op.userId === user?.id && kinds.includes(op.kind)).length;
}

/** What was saved on the phone without a connection and has not reached the server yet. */
export default function PendingOpsCard({ kinds }: { kinds: OpKind[] }) {
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const ops = useOutbox();

  useEffect(() => {
    void loadOutbox();
  }, []);

  const mine = ops.filter((op) => op.userId === user?.id && kinds.includes(op.kind));
  if (mine.length === 0) return null;

  const tone = (status: OutboxOp['status']) =>
    status === 'attention'
      ? { bg: colors.dangerTint, ink: colors.dangerInk }
      : status === 'sending'
        ? { bg: colors.infoTint, ink: colors.infoInk }
        : { bg: colors.warnTint, ink: colors.warnInk };

  return (
    <Card>
      <Text style={styles.title}>{`Pendientes de enviar · ${mine.length}`}</Text>
      <Text style={styles.note}>Se enviarán solos cuando haya conexión. Los totales aún no los incluyen.</Text>
      {mine.map((op, i) => {
        const s = STATUS[op.status];
        const t = tone(op.status);
        return (
          <View key={op.id} style={[styles.row, i > 0 && styles.rowBorder]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={2}>{op.label}</Text>
              {!!op.detail && <Text style={styles.detail}>{op.detail}</Text>}
              {op.status === 'attention' && !!op.error && <Text style={styles.error}>{op.error}</Text>}
            </View>
            <View style={[styles.pill, { backgroundColor: t.bg }]}>
              <Ionicons name={s.icon} size={14} color={t.ink} />
              <Text style={[styles.pillText, { color: t.ink }]}>{s.label}</Text>
            </View>
          </View>
        );
      })}
    </Card>
  );
}
