import { Modal, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';

export type RegisterChoice = 'movimiento' | 'compra';

interface Props {
  visible: boolean;
  /** Whether the user's edition has the shopping list (`compras` module). */
  allowPurchase: boolean;
  onPick: (choice: RegisterChoice) => void;
  onClose: () => void;
}

const createStyles = (c: ThemeColors) => ({
  scrim: { flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' as const },
  sheet: {
    backgroundColor: c.panel,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: c.border,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 12,
  },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: c.border, alignSelf: 'center' as const },
  title: { fontFamily: fonts.title, fontSize: 20, color: c.onSurface },
  option: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 14,
    minHeight: 68,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceContainer,
  },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: c.infoTint },
  text: { flex: 1, gap: 2 },
  optionTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  optionHint: { fontFamily: fonts.regular, fontSize: 13, color: c.onSurfaceVariant },
  cancel: { minHeight: 48, alignItems: 'center' as const, justifyContent: 'center' as const },
  cancelText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurfaceVariant },
});

/** Center "+" chooser: a movement (income/expense) or a purchase (shopping list). */
export default function RegisterChooser({ visible, allowPurchase, onPick, onClose }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const option = (choice: RegisterChoice, icon: keyof typeof Ionicons.glyphMap, title: string, hint: string) => (
    <Pressable
      key={choice}
      style={({ pressed }) => [styles.option, pressed && { opacity: 0.85 }]}
      onPress={() => onPick(choice)}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <View style={styles.icon}>
        <Ionicons name={icon} size={22} color={colors.infoInk} />
      </View>
      <View style={styles.text}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionHint}>{hint}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.outline} />
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Cerrar">
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.grab} />
          <Text style={styles.title}>¿Qué quieres registrar?</Text>
          {option('movimiento', 'swap-horizontal-outline', 'Movimiento', 'Un gasto o un ingreso')}
          {allowPurchase && option('compra', 'cart-outline', 'Compra', 'Planifica o anota la compra del hogar')}
          <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancelar">
            <Text style={styles.cancelText}>Cancelar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
