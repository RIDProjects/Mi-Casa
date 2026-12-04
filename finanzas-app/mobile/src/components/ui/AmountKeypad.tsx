import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../../theme/ThemeContext';
import { fonts, radius } from '../../theme/tokens';
import type { ThemeColors } from '../../theme/tokens';

const ROWS: string[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  [',', '0', 'back'],
];

const createStyles = (c: ThemeColors) => ({
  pad: { gap: 8 },
  row: { flexDirection: 'row' as const, gap: 8 },
  key: { flex: 1, height: 52, borderRadius: radius.md, backgroundColor: c.surfaceContainer, alignItems: 'center' as const, justifyContent: 'center' as const },
  keyText: { fontFamily: fonts.semibold, fontSize: 22, color: c.onSurface },
});

interface Props {
  onKey: (key: string) => void;
  disabled?: boolean;
}

/** On-screen numeric keypad for amounts (digits, decimal separator and backspace); no native module needed. */
export default function AmountKeypad({ onKey, disabled }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.pad}>
      {ROWS.map((row) => (
        <View key={row.join('')} style={styles.row}>
          {row.map((key) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={key === 'back' ? 'Borrar' : key === ',' ? 'Coma' : `Tecla ${key}`}
              disabled={disabled}
              onPress={() => onKey(key)}
              style={({ pressed }) => [styles.key, pressed && { opacity: 0.6 }]}
            >
              {key === 'back' ? (
                <Ionicons name="backspace-outline" size={24} color={colors.onSurface} />
              ) : (
                <Text style={styles.keyText}>{key}</Text>
              )}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}
