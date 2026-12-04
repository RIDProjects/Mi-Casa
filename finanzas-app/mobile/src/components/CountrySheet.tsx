import { useEffect, useState } from 'react';
import { View, Text, Modal, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { fonts, radius } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { COUNTRY_OPTIONS } from '../utils/modules';
import { Button } from './ui';

interface Props {
  visible: boolean;
  /** Currently saved country (ISO-2) to preselect. */
  initial?: string | null;
  dismissLabel: string;
  /** Called with the chosen ISO-2 code; null when the user picked "Otro país" or nothing. */
  onContinue: (code: string | null) => void | Promise<void>;
  onDismiss: () => void;
}

export default function CountrySheet({ visible, initial, dismissLabel, onContinue, onDismiss }: Props) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const [selected, setSelected] = useState<string | null>(initial ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setSelected(initial ?? null);
      setError(null);
    }
  }, [visible, initial]);

  const close = () => {
    if (loading) return;
    onDismiss();
  };

  const confirm = async () => {
    setLoading(true);
    setError(null);
    try {
      await onContinue(selected);
    } catch {
      setError('No se pudo guardar tu país. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>¿Dónde resides?</Text>
          <Text style={styles.body}>
            Mostramos solo lo que necesitas según tu país. Puedes cambiarlo en Perfil.
          </Text>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {COUNTRY_OPTIONS.map((opt) => {
              const active = selected === opt.code;
              return (
                <Pressable
                  key={opt.label}
                  accessibilityRole="radio"
                  accessibilityLabel={opt.label}
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelected(opt.code)}
                  style={[styles.option, active && styles.optionActive]}
                >
                  <Text style={[styles.optionLabel, active && styles.optionLabelActive]}>{opt.label}</Text>
                  {active && <Ionicons name="checkmark" size={18} color={colors.brand} />}
                </Pressable>
              );
            })}
          </View>
          {error && <Text style={styles.error}>{error}</Text>}
          <View style={styles.actions}>
            <Button label={dismissLabel} variant="secondary" onPress={close} disabled={loading} style={styles.action} />
            <Button label="Continuar" onPress={confirm} loading={loading} style={styles.action} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (c: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: 24 },
    sheet: {
      backgroundColor: c.panel,
      borderRadius: radius.xl,
      padding: 20,
      gap: 14,
      borderWidth: 1,
      borderColor: c.border,
      shadowColor: '#000',
      shadowOpacity: isDark ? 0.35 : 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 6,
    },
    title: { fontFamily: fonts.title, color: c.onSurface, fontSize: 18 },
    body: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 14, lineHeight: 20 },
    options: { gap: 8 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceContainer,
    },
    optionActive: { borderColor: c.brand },
    optionLabel: { fontFamily: fonts.medium, color: c.onSurface, fontSize: 15 },
    optionLabelActive: { fontFamily: fonts.semibold },
    error: { fontFamily: fonts.medium, color: c.dangerInk, fontSize: 13 },
    actions: { flexDirection: 'row', gap: 12, marginTop: 4 },
    action: { flex: 1 },
  });
