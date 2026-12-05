import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { loadOutbox, useOutbox } from '../offline/outbox';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';

const createStyles = (c: ThemeColors) => ({
  box: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, padding: 14, borderRadius: radius.lg },
  title: { fontFamily: fonts.semibold, fontSize: 14 },
  sub: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, marginTop: 1 },
});

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Home-screen notice for everything saved on the phone that has not reached the server yet. It shows up on
 * its own (no need to open each module) and leads to the Sincronización screen. Renders nothing when empty.
 */
export default function PendingSyncBanner({ onPress }: { onPress: () => void }) {
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const ops = useOutbox();

  useEffect(() => {
    void loadOutbox();
  }, []);

  const mine = ops.filter((op) => op.userId === user?.id);
  if (mine.length === 0) return null;
  const attention = mine.filter((op) => op.status === 'attention').length;
  const needsAttention = attention > 0;

  const bg = needsAttention ? colors.dangerTint : colors.warnTint;
  const ink = needsAttention ? colors.dangerInk : colors.warnInk;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Registros pendientes de enviar"
      style={({ pressed }) => [styles.box, { backgroundColor: bg }, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name={needsAttention ? 'alert-circle-outline' : 'cloud-upload-outline'} size={22} color={ink} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: ink }]}>
          {needsAttention
            ? `${attention} ${attention === 1 ? 'registro requiere' : 'registros requieren'} atención`
            : `${plural(mine.length, 'registro pendiente', 'registros pendientes')} de enviar`}
        </Text>
        <Text style={styles.sub}>
          {needsAttention ? (attention === 1 ? 'Revisa y decide qué hacer con él.' : 'Revisa y decide qué hacer con ellos.') : 'Se enviarán solos cuando haya conexión.'}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={ink} />
    </Pressable>
  );
}
