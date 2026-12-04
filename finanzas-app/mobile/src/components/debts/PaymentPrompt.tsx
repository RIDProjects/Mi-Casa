import { useState } from 'react';
import { Modal, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../theme/ThemeContext';
import { fonts } from '../../theme/tokens';
import type { ThemeColors } from '../../theme/tokens';
import { Button, Card, TextField } from '../ui';
import { Debt } from '../../types';
import { useMoney } from '../../hooks/useMoney';

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    overlay: { flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: 24 },
    card: { gap: 14 },
    title: { fontFamily: fonts.title, color: c.onSurface, fontSize: 18 },
    subtitle: { fontFamily: fonts.regular, color: c.onSurfaceVariant, fontSize: 13 },
    actions: { flexDirection: 'row', gap: 12 },
    button: { flex: 1 },
  });

interface Props {
  /** The debt that receives the abono; null keeps the prompt closed. */
  debt: Debt | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: (amount: number) => void;
}

/** Asks how much to pay off a debt (an abono). It checks the amount; the screen owns the request. */
export default function PaymentPrompt({ debt, pending, onClose, onSubmit }: Props) {
  const styles = useThemedStyles(createStyles);
  const fmt = useMoney();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setAmount('');
    setError(null);
    onClose();
  };

  const submit = () => {
    const value = amount.trim() === '' ? NaN : Number(amount.replace(',', '.'));
    if (isNaN(value) || value <= 0) {
      setError('Ingresa un monto mayor a cero.');
      return;
    }
    if (debt && value > Number(debt.amount)) {
      setError(`No puede ser mayor que lo que se debe (${fmt(Number(debt.amount))}).`);
      return;
    }
    setError(null);
    onSubmit(value);
    setAmount('');
  };

  return (
    <Modal visible={!!debt} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.overlay}>
          <Card style={styles.card}>
            <View>
              <Text style={styles.title}>Abonar a la deuda</Text>
              <Text style={styles.subtitle}>{debt ? `${debt.personName} · queda ${fmt(Number(debt.amount))}` : ''}</Text>
            </View>
            <TextField
              label="Monto del abono"
              accessibilityLabel="Monto del abono"
              icon="cash-outline"
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              keyboardType="decimal-pad"
              error={error}
              editable={!pending}
              autoFocus
            />
            <View style={styles.actions}>
              <Button label="Cancelar" variant="secondary" onPress={close} disabled={pending} style={styles.button} />
              <Button label="Guardar abono" icon="checkmark-outline" onPress={submit} loading={pending} style={styles.button} />
            </View>
          </Card>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
