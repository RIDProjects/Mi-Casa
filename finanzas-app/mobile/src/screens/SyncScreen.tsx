import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { useConnectivity } from '../offline/connectivity';
import { loadOutbox, OutboxOp, useOutbox } from '../offline/outbox';
import { discardOp, retryOp, syncOutbox, SyncResult } from '../offline/syncRunner';
import { requestSync } from '../offline/syncTrigger';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { Button, Card, EmptyState, PageHeader, Screen } from '../components/ui';

const createStyles = (c: ThemeColors) => ({
  status: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  statusText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface },
  note: { fontFamily: fonts.regular, fontSize: 13, color: c.onSurfaceVariant },
  result: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurface },
  groupTitle: { fontFamily: fonts.semibold, fontSize: 11, color: c.onSurfaceVariant, textTransform: 'uppercase' as const, letterSpacing: 0.6, marginBottom: 6 },
  row: { paddingVertical: 10, gap: 4 },
  rowBorder: { borderTopWidth: 1, borderTopColor: c.border },
  name: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  detail: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant },
  error: { fontFamily: fonts.regular, fontSize: 13, color: c.dangerInk },
  actions: { flexDirection: 'row' as const, gap: 16, marginTop: 4 },
  action: { fontFamily: fonts.semibold, fontSize: 13 },
});

const KIND_LABEL: Record<OutboxOp['kind'], string> = {
  transaction: 'Movimiento',
  'household-expense': 'Salida',
  'purchase-item': 'Compra',
  debt: 'Deuda',
  'debt-payment': 'Abono',
  'savings-goal': 'Meta',
  'credit-card': 'Tarjeta',
  cuota: 'Cuota',
  'budget-income': 'Ingreso del presupuesto',
  'budget-category': 'Categoría del presupuesto',
  'budget-expense': 'Gasto del presupuesto',
  'purchase-list': 'Lista de compras',
};

function resultMessage(result: SyncResult): string {
  if (result.sent > 0) return `Se enviaron ${result.sent} ${result.sent === 1 ? 'registro' : 'registros'}.`;
  if (result.stopped === 'network') return 'No hay conexión con el servidor. Se reintentará solo.';
  if (result.stopped === 'auth') return 'Tu sesión venció. Inicia sesión de nuevo para enviar lo pendiente.';
  if (result.stopped === 'server') return 'El servidor no respondió bien. Se reintentará solo.';
  if (result.attention > 0) return 'El servidor no aceptó algunos registros. Revisa los de abajo.';
  return 'No había nada por enviar.';
}

/** What waits on the phone to be sent: why, and what the user can do about each item. */
export default function SyncScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const { online } = useConnectivity();
  const allOps = useOutbox();
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void loadOutbox();
  }, []);

  const ops = allOps.filter((op) => op.userId === user?.id);
  const attention = ops.filter((op) => op.status === 'attention');
  const waiting = ops.filter((op) => op.status !== 'attention');

  const syncNow = async () => {
    if (!user || !online || syncing) return;
    setSyncing(true);
    try {
      const result = await syncOutbox(user.id);
      if (result.sent > 0) void queryClient.invalidateQueries();
      setMessage(resultMessage(result));
    } finally {
      setSyncing(false);
    }
  };

  const retry = async (op: OutboxOp) => {
    await retryOp(op.id);
    requestSync();
  };

  const discard = (op: OutboxOp) => {
    Alert.alert('Descartar registro', `«${op.label}» no se enviará y se perderá. ¿Descartarlo?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => void discardOp(op.id) },
    ]);
  };

  const renderOp = (op: OutboxOp, i: number) => (
    <View key={op.id} style={[styles.row, i > 0 && styles.rowBorder]}>
      <Text style={styles.name}>{op.label}</Text>
      <Text style={styles.detail}>{[KIND_LABEL[op.kind], op.detail].filter(Boolean).join(' · ')}</Text>
      {op.status === 'attention' ? (
        <>
          {!!op.error && <Text style={styles.error}>{op.error}</Text>}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Reintentar ${op.label}`} onPress={() => void retry(op)} hitSlop={8}>
              <Text style={[styles.action, { color: colors.primary }]}>Reintentar</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Descartar ${op.label}`} onPress={() => discard(op)} hitSlop={8}>
              <Text style={[styles.action, { color: colors.dangerInk }]}>Descartar</Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <PageHeader title="Sincronización" subtitle="Lo que guardaste sin conexión" />
      <Card>
        <View style={styles.status}>
          <Ionicons name={online ? 'cloud-done-outline' : 'cloud-offline-outline'} size={20} color={online ? colors.okInk : colors.warnInk} />
          <Text style={styles.statusText}>{online ? 'Con conexión' : 'Sin conexión'}</Text>
        </View>
        {ops.length === 0 ? (
          <EmptyState icon="checkmark-circle-outline" title="Todo está sincronizado" subtitle="Lo que registres sin conexión aparecerá aquí hasta que se envíe." />
        ) : (
          <View style={{ gap: 10, marginTop: 10 }}>
            <Text style={styles.note}>
              {online ? 'Se envía solo; también puedes hacerlo ahora.' : 'Se enviará solo cuando vuelva la conexión.'}
            </Text>
            <Button label="Sincronizar ahora" icon="sync-outline" onPress={syncNow} loading={syncing} disabled={!online || syncing} />
            {!!message && <Text style={styles.result}>{message}</Text>}
          </View>
        )}
      </Card>

      {attention.length > 0 && (
        <View>
          <Text style={styles.groupTitle}>{`Requieren atención · ${attention.length}`}</Text>
          <Card>{attention.map(renderOp)}</Card>
        </View>
      )}
      {waiting.length > 0 && (
        <View>
          <Text style={styles.groupTitle}>{`Esperando conexión · ${waiting.length}`}</Text>
          <Card>{waiting.map(renderOp)}</Card>
        </View>
      )}
    </Screen>
  );
}
