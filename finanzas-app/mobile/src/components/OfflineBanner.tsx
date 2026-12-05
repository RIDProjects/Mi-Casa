import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useConnectivity } from '../offline/connectivity';
import { formatAgo } from '../offline/format';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';

const createStyles = (c: ThemeColors) => ({
  box: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, marginHorizontal: 16, marginTop: 8, padding: 12, borderRadius: radius.md, backgroundColor: c.warnTint, borderWidth: 1, borderColor: c.warnInk },
  title: { fontFamily: fonts.semibold, fontSize: 14, color: c.warnInk },
  sub: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, marginTop: 1 },
});

/** Shown on every screen while the server cannot be reached: the data on screen is the last saved copy. */
export default function OfflineBanner() {
  const { online, lastOnlineAt } = useConnectivity();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  if (online) return null;
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.box}>
      <Ionicons name="cloud-offline-outline" size={20} color={colors.warnInk} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Sin conexión</Text>
        <Text style={styles.sub}>
          {lastOnlineAt ? `Mostrando datos de ${formatAgo(lastOnlineAt)}` : 'Mostrando los últimos datos guardados'}
        </Text>
      </View>
    </View>
  );
}
