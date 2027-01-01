import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useConnectivity } from '../offline/connectivity';
import { useServedCacheAt } from '../offline/servedCache';
import { formatAgo, formatSavedOn } from '../offline/format';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';

const createStyles = (c: ThemeColors) => ({
  box: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, marginHorizontal: 16, marginTop: 8, padding: 12, borderRadius: radius.md, backgroundColor: c.warnTint, borderWidth: 1, borderColor: c.warnInk },
  title: { fontFamily: fonts.semibold, fontSize: 14, color: c.warnInk },
  sub: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, marginTop: 1 },
  savedOn: { fontFamily: fonts.semibold, fontSize: 12, color: c.warnInk, marginTop: 2 },
});

/**
 * Shown on every screen while the server cannot be reached, and while any data
 * on screen came from the read cache (S12): the banner shows the Havana day
 * that cached data was saved so it is never mistaken for current data.
 */
export default function OfflineBanner() {
  const { online, lastOnlineAt } = useConnectivity();
  const servedAt = useServedCacheAt();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  if (online && servedAt === null) return null;
  return (
    <View accessible accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.box}>
      <Ionicons name={online ? 'time-outline' : 'cloud-offline-outline'} size={20} color={colors.warnInk} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{online ? 'Datos sin actualizar' : 'Sin conexión'}</Text>
        {!online && (
          <Text style={styles.sub}>
            {lastOnlineAt ? `Mostrando datos de ${formatAgo(lastOnlineAt)}` : 'Mostrando los últimos datos guardados'}
          </Text>
        )}
        {servedAt !== null && <Text style={styles.savedOn}>{formatSavedOn(servedAt)}</Text>}
      </View>
    </View>
  );
}
