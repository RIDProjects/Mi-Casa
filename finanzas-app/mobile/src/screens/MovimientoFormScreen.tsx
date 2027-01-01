import { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, Alert } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { transactionsService } from '../services/transactions.service';
import { householdExpensesService } from '../services/household-expenses.service';
import { resolveCurrency } from '../utils/currency';
import { PaymentMethod, TransactionPayload, TransactionType } from '../types';
import { RootStackParamList } from '../navigation/types';
import { parseLocalDate } from '../utils/dates';
import { useCurrentDate } from '../hooks/useCurrentDate';
import { useThemedStyles } from '../theme/ThemeContext';
import { fonts } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';
import { Button, Card, Reveal, Screen, TextField } from '../components/ui';
import AmountKeypad from '../components/ui/AmountKeypad';
import { applyAmountKey } from '../utils/amountKeypad';
import { useMoney } from '../hooks/useMoney';
import { useAuth } from '../context/AuthContext';
import { createOrQueue } from '../offline/createOrQueue';
import { useConnectivity } from '../offline/connectivity';
import { newId } from '../offline/uuid';
import { formatMoney } from '../utils/currency';
import { useBudgetQuery } from './budget/useBudgetQuery';
import { useBudgetSpending } from './budget/useBudgetSpending';
import { categoryBudgetRoom } from './budget/shared';

type RouteT = RouteProp<RootStackParamList, 'MovimientoForm'>;

export const CATEGORIES = [
  'Casa', 'Comida', 'Familia', 'Transporte', 'Viajes',
  'Deudas', 'Salud', 'Suscripciones', 'Cuidado Personal', 'Otros',
];

export const TIPO_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'ingreso_fijo', label: 'Ingreso fijo' },
  { value: 'ingreso_variable', label: 'Ingreso variable' },
  { value: 'gasto', label: 'Gasto' },
];

export const METODO_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
];

interface FormErrors {
  concepto?: string;
  monto?: string;
  categoria?: string;
  fecha?: string;
}

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    form: { gap: 16 },
    hint: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.onSurfaceVariant },
    amountBox: { alignItems: 'center' as const, paddingVertical: 8, gap: 2 },
    amountValue: { fontFamily: fonts.bold, fontSize: 44, color: c.onSurface },
    amountUnit: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurfaceVariant },
    excess: { fontFamily: fonts.medium, fontSize: 13, color: c.warnInk, backgroundColor: c.warnTint, borderRadius: 12, padding: 12 },
    label: { fontFamily: fonts.semibold, fontSize: 12, color: c.onSurfaceVariant, marginBottom: 6, letterSpacing: 0.3 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      paddingHorizontal: 16,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 99,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceContainer,
    },
    chipActive: { borderColor: c.brand, backgroundColor: c.brand },
    chipText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurfaceVariant },
    chipTextActive: { color: c.onBrand, fontFamily: fonts.semibold },
    errorText: { fontFamily: fonts.medium, fontSize: 12, color: c.dangerInk, marginTop: 6 },
    actions: { flexDirection: 'row', gap: 12, marginTop: 8 },
    cancel: { flex: 1 },
    save: { flex: 2 },
  });

const toNumber = (value: string): number => (value.trim() === '' ? NaN : Number(value.replace(',', '.')));

// Strict YYYY-MM-DD that also exists on the calendar (rejects 2026-02-31),
// checked against the local-time Date so no UTC shift is involved.
const isValidDateOnly = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = parseLocalDate(value);
  return (
    date.getFullYear() === Number(match[1]) &&
    date.getMonth() === Number(match[2]) - 1 &&
    date.getDate() === Number(match[3])
  );
};

function Chips<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T | '';
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.chipRow}>
      {options.map((option) => {
        const active = value === option.value;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function MovimientoFormScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation();
  const route = useRoute<RouteT>();
  const qc = useQueryClient();

  const existing = route.params?.transaction;
  const isEditing = !!existing;
  const { month: currentMonth, todayISO } = useCurrentDate();

  const [tipo, setTipo] = useState<TransactionType>(existing?.tipo ?? 'gasto');
  const [concepto, setConcepto] = useState(existing?.concepto ?? '');
  // A foreign-currency row is edited in the currency it was spent in.
  const [monto, setMonto] = useState(existing ? String(Number(existing.montoOriginal ?? existing.monto)).replace('.', ',') : '');
  const [moneda, setMoneda] = useState(existing?.moneda ?? '');

  // The house's currency picker options travel with the household month query
  // (the same source AddHouseholdExpenseScreen uses). Without them the picker
  // is hidden and the amount is sent in the local currency, as before.
  const { data: monthData } = useQuery({
    queryKey: ['household-expenses', currentMonth],
    queryFn: () => householdExpensesService.getMonth(currentMonth),
  });
  const monedaLocal = monthData?.monedaLocal ?? '';
  const currencyCodes = (monthData?.monedas ?? []).map((m) => m.code);
  const effectiveMoneda = resolveCurrency(moneda, monedaLocal);
  const [categoria, setCategoria] = useState(existing?.categoria ?? '');
  // Food is registered only through Compra, so a new movement cannot be "Comida"; one that already is keeps it.
  const categoryOptions = CATEGORIES.filter((c) => c !== 'Comida' || existing?.categoria === 'Comida');
  const [metodoPago, setMetodoPago] = useState<PaymentMethod>(existing?.metodoPago ?? 'efectivo');
  const [nombreTarjeta, setNombreTarjeta] = useState(existing?.nombreTarjeta ?? '');
  const [fecha, setFecha] = useState(existing?.fecha ? existing.fecha.split('T')[0] : todayISO);
  const [notas, setNotas] = useState(existing?.notas ?? '');
  const [errors, setErrors] = useState<FormErrors>({});

  const isExpense = tipo === 'gasto';

  const { user } = useAuth();
  const { online } = useConnectivity();
  // One id per form: tapping save again after a lost answer must not create a second movement.
  const clientId = useRef(newId()).current;

  const saveMut = useMutation({
    mutationFn: async (data: TransactionPayload) => {
      if (isEditing) return { queued: false as const, data: await transactionsService.update(existing!.id, data) };
      const body = { ...data, id: clientId };
      return createOrQueue({
        kind: 'transaction',
        url: '/transactions',
        userId: user?.id,
        body,
        label: data.concepto,
        detail: `${data.tipo === 'gasto' ? '-' : '+'}${formatMoney(data.monto, effectiveMoneda || undefined)}`,
        send: () => transactionsService.create(body),
      });
    },
    onSuccess: (result) => {
      if (result.queued) {
        Alert.alert('Guardado en el teléfono', 'Se enviará cuando haya conexión.');
      } else {
        qc.invalidateQueries({ queryKey: ['transactions'] });
        qc.invalidateQueries({ queryKey: ['summary'] });
      }
      navigation.goBack();
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || err?.message || 'Error al guardar';
      Alert.alert('Error', Array.isArray(msg) ? msg.join(', ') : msg);
    },
  });

  const isPending = saveMut.isPending;

  // Non-blocking warning: a new expense that would push its budget category past what is budgeted.
  // The budget is in the local currency, so an amount in another currency is converted with the
  // house rate (automatic, elToque); with no known rate there is nothing to compare.
  const fmt = useMoney();
  const { data: budget } = useBudgetQuery();
  const { data: spending } = useBudgetSpending();
  const typedAmount = toNumber(monto);
  const rate =
    effectiveMoneda === monedaLocal ? 1 : (monthData?.monedas ?? []).find((m) => m.code === effectiveMoneda)?.tasa ?? null;
  const typedLocal = rate ? typedAmount * rate : 0;
  const room =
    isExpense && !isEditing && typedLocal > 0 ? categoryBudgetRoom(budget, spending, categoria) : null;
  const over = room ? room.spent + typedLocal - room.budgeted : 0;
  const alreadyOver = room && room.spent > room.budgeted ? room.spent - room.budgeted : 0;

  const handleSubmit = () => {
    const next: FormErrors = {};
    const amount = toNumber(monto);

    if (!concepto.trim()) next.concepto = 'Ingresa el concepto.';
    if (isNaN(amount) || amount <= 0) next.monto = 'El monto debe ser mayor a cero.';
    if (isExpense && !categoria) next.categoria = 'Selecciona una categoría.';
    if (!isValidDateOnly(fecha.trim())) next.fecha = 'Ingresa una fecha válida (AAAA-MM-DD).';

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    saveMut.mutate({
      tipo,
      concepto: concepto.trim(),
      categoria: isExpense ? categoria : '',
      monto: amount,
      moneda: effectiveMoneda || undefined,
      metodoPago,
      nombreTarjeta: metodoPago === 'tarjeta' ? nombreTarjeta.trim() : '',
      fecha: fecha.trim(),
      notas: notas.trim(),
    });
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Screen edges={['bottom']}>
        <Reveal index={0}>
          <Card style={styles.form}>
            <Text style={styles.hint}>
              Para cualquier ingreso o gasto. Para el detalle de los gastos del hogar por lugar, usa Gastos del hogar en Más.
            </Text>
            <View>
              <Text style={styles.label}>Tipo</Text>
              <Chips
                options={TIPO_OPTIONS}
                value={tipo}
                onChange={(value) => {
                  setTipo(value);
                  setCategoria('');
                }}
                disabled={isPending}
              />
            </View>

            <TextField
              label="Concepto"
              accessibilityLabel="Concepto"
              icon="create-outline"
              value={concepto}
              onChangeText={setConcepto}
              placeholder="Descripción de la transacción"
              error={errors.concepto}
              editable={!isPending}
              returnKeyType="next"
            />

            <View>
              <Text style={styles.label}>Monto</Text>
              <View style={styles.amountBox}>
                <Text style={styles.amountValue} accessibilityLabel="Monto">{monto || '0'}</Text>
                {!!effectiveMoneda && <Text style={styles.amountUnit}>{effectiveMoneda}</Text>}
              </View>
              {!!errors.monto && <Text style={styles.errorText}>{errors.monto}</Text>}
              <AmountKeypad onKey={(key) => setMonto((current) => applyAmountKey(current, key))} disabled={isPending} />
            </View>

            {currencyCodes.length > 1 && (
              <View>
                <Text style={styles.label}>Moneda</Text>
                <Chips
                  options={currencyCodes.map((code) => ({ value: code, label: code }))}
                  value={effectiveMoneda}
                  onChange={setMoneda}
                  disabled={isPending}
                />
              </View>
            )}

            {isExpense && (
              <View>
                <Text style={styles.label}>Categoría</Text>
                <Chips
                  options={categoryOptions.map((value) => ({ value, label: value }))}
                  value={categoria}
                  onChange={setCategoria}
                  disabled={isPending}
                />
                {!categoryOptions.includes('Comida') && (
                  <Text style={styles.hint}>La comida se registra desde Compra (botón +).</Text>
                )}
                {!!errors.categoria && <Text style={styles.errorText}>{errors.categoria}</Text>}
                {over > 0 && room && (
                  <Text style={[styles.excess, { marginTop: 8 }]}>
                    {alreadyOver > 0
                      ? `El presupuesto de ${categoria} ya está superado por ${fmt(alreadyOver)}. Con este gasto el exceso sería de ${fmt(over)}. Puedes guardarlo igual.`
                      : `Con este gasto superarías el presupuesto de ${categoria} por ${fmt(over)}. Puedes guardarlo igual.`}
                  </Text>
                )}
              </View>
            )}

            <View>
              <Text style={styles.label}>Método de pago</Text>
              <Chips
                options={METODO_OPTIONS}
                value={metodoPago}
                onChange={(value) => {
                  setMetodoPago(value);
                  setNombreTarjeta('');
                }}
                disabled={isPending}
              />
            </View>

            {metodoPago === 'tarjeta' && (
              <TextField
                label="Nombre de la tarjeta"
                accessibilityLabel="Nombre de la tarjeta"
                icon="card-outline"
                value={nombreTarjeta}
                onChangeText={setNombreTarjeta}
                placeholder="Ej: Visa Santander"
                editable={!isPending}
              />
            )}

            <TextField
              label="Fecha"
              accessibilityLabel="Fecha"
              icon="calendar-outline"
              value={fecha}
              onChangeText={setFecha}
              placeholder="AAAA-MM-DD"
              keyboardType="numbers-and-punctuation"
              autoCapitalize="none"
              autoCorrect={false}
              error={errors.fecha}
              editable={!isPending}
            />

            <TextField
              label="Notas (opcional)"
              accessibilityLabel="Notas (opcional)"
              icon="document-text-outline"
              value={notas}
              onChangeText={setNotas}
              placeholder="Detalles adicionales"
              multiline
              editable={!isPending}
            />

            <View style={styles.actions}>
              <Button
                label="Cancelar"
                variant="secondary"
                onPress={() => navigation.goBack()}
                disabled={isPending}
                style={styles.cancel}
              />
              <Button
                label={isEditing ? 'Guardar cambios' : online ? 'Registrar movimiento' : 'Guardar en el teléfono'}
                icon="checkmark-outline"
                onPress={handleSubmit}
                loading={saveMut.isPending}
                disabled={isPending}
                style={styles.save}
              />
            </View>
          </Card>
        </Reveal>
      </Screen>
    </KeyboardAvoidingView>
  );
}
