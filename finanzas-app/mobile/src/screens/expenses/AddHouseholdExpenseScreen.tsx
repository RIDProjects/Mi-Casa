import { useLayoutEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { createOrQueue } from '../../offline/createOrQueue';
import { useConnectivity } from '../../offline/connectivity';
import { newId } from '../../offline/uuid';
import { householdExpensesService } from '../../services/household-expenses.service';
import {
  HouseholdExpense,
  HouseholdExpensesMonth,
  HouseholdExpenseSaved,
} from '../../types';
import { GastosStackParamList } from '../../navigation/types';
import { isValidPastOrTodayISO, yesterdayLocalISO } from '../../utils/dates';
import { useCurrentDate } from '../../hooks/useCurrentDate';
import { resolveCurrency, formatMoney } from '../../utils/currency';
import { useThemedStyles } from '../../theme/ThemeContext';
import { fonts, radius } from '../../theme/tokens';
import type { ThemeColors } from '../../theme/tokens';
import { Button, Card, Reveal, Screen, TextField } from '../../components/ui';
import MercadoPurchaseForm from './MercadoPurchaseForm';

type RouteT = RouteProp<GastosStackParamList, 'AddHouseholdExpense'>;

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    form: { gap: 16 },
    hint: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.onSurfaceVariant },
    fieldLabel: { fontFamily: fonts.semibold, fontSize: 12, color: c.onSurfaceVariant, marginBottom: 8, letterSpacing: 0.3 },
    seg: { flexDirection: 'row', backgroundColor: c.surfaceContainer, borderRadius: radius.md, padding: 4, gap: 4, marginBottom: 12 },
    segItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
    segActive: { backgroundColor: c.panel },
    segText: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurfaceVariant },
    segTextActive: { fontFamily: fonts.semibold, color: c.onSurface },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      paddingHorizontal: 14,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      borderWidth: 1.5,
      borderColor: c.border,
      backgroundColor: c.surfaceContainer,
    },
    chipActive: { borderColor: c.brand, backgroundColor: c.panel },
    chipText: { fontFamily: fonts.medium, color: c.onSurfaceVariant, fontSize: 13 },
    chipTextActive: { color: c.onSurface, fontFamily: fonts.semibold },
    warning: { fontFamily: fonts.medium, fontSize: 13, color: c.warnInk, backgroundColor: c.warnTint, borderRadius: radius.md, padding: 10 },
    actions: { flexDirection: 'row', gap: 12 },
    content: { padding: 16 },
    cancel: { flex: 1 },
    save: { flex: 2 },
  });

export default function AddHouseholdExpenseScreen() {
  const styles = useThemedStyles(createStyles);
  const navigation = useNavigation();
  const route = useRoute<RouteT>();
  const qc = useQueryClient();

  const expenseId = route.params?.expenseId;
  const isEditing = !!expenseId;
  const existingExpense = isEditing
    ? qc.getQueriesData<{ salidas: HouseholdExpense[] }>({ queryKey: ['household-expenses'] })
        .flatMap(([, data]) => data?.salidas ?? [])
        .find((s) => s.id === expenseId)
    : undefined;

  const { month: currentMonth, todayISO } = useCurrentDate();
  // A new outing belongs to the Havana current month and follows it on rollover (S3, S5).
  const monthStr = existingExpense?.mes ?? currentMonth;
  const yesterdayISO = yesterdayLocalISO();

  // The month query already carries this house's currency picker options
  // (monedaLocal/monedas) — mobile has no direct houseId to call
  // /houses/:houseId/currencies, see design.md "Currency options on mobile".
  const { data: monthData } = useQuery<HouseholdExpensesMonth>({
    queryKey: ['household-expenses', monthStr],
    queryFn: () => householdExpensesService.getMonth(monthStr),
  });
  const monedaLocal = monthData?.monedaLocal ?? '';
  const monedas = monthData?.monedas ?? [];

  const [descripcion, setDescripcion] = useState(existingExpense?.descripcion ?? '');
  const [monto, setMonto] = useState(
    existingExpense ? String(existingExpense.monto ?? existingExpense.montoCUP) : '',
  );
  const [moneda, setMoneda] = useState(existingExpense?.moneda ?? '');
  // Household expenses are only outings: market purchases go to the shopping list.
  const categoria = 'Salidas' as const;
  const [tipo, setTipo] = useState<'mercado' | 'salida'>(isEditing ? 'salida' : 'mercado');
  const [lugar, setLugar] = useState(existingExpense?.lugar ?? '');
  const [notas, setNotas] = useState(existingExpense?.notas ?? '');
  // Date of the outing: today, yesterday, or a typed day. An existing expense keeps its own date.
  type FechaMode = 'hoy' | 'ayer' | 'otra';
  const initialFecha = existingExpense?.fecha ?? todayISO;
  const [fechaMode, setFechaMode] = useState<FechaMode>(
    initialFecha === todayISO ? 'hoy' : initialFecha === yesterdayISO ? 'ayer' : 'otra',
  );
  const [fechaOtra, setFechaOtra] = useState(initialFecha);
  const fecha = fechaMode === 'hoy' ? todayISO : fechaMode === 'ayer' ? yesterdayISO : fechaOtra.trim();

  // The picked currency wins; until the user picks one, the house's local
  // currency applies (resolved once the month data loads).
  const effectiveMoneda = resolveCurrency(moneda, monedaLocal);

  // Live, non-blocking warning: only for new outings (an edit already counts
  // in outings.total) when the month has a budget.
  const outings = monthData?.outings;
  const parsedAmount = parseFloat(monto.replace(',', '.'));
  // The budget is in the local currency, so an outing in another currency is converted with its
  // rate; without a known rate there is nothing reliable to compare, so no warning.
  const rate = effectiveMoneda === monedaLocal ? 1 : monedas.find((m) => m.code === effectiveMoneda)?.tasa ?? null;
  const exceedBy =
    !isEditing && outings?.budget != null && parsedAmount > 0 && rate != null
      ? outings.total + parsedAmount * rate - outings.budget
      : 0;

  // Already over before this outing: say so, then how far over the month would be after saving.
  const alreadyOver = outings?.budget != null && outings.total > outings.budget ? outings.total - outings.budget : 0;

  const notifyBudgetWarning = (saved?: HouseholdExpenseSaved) => {
    const warning = saved?.budgetWarning;
    if (warning) {
      Alert.alert(
        'Presupuesto de salidas superado',
        `Te pasaste por ${formatMoney(warning.exceededBy, monedaLocal)} del presupuesto de salidas. El gasto se guardó.`,
      );
    }
  };

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['household-expenses'] });
  };

  const { user } = useAuth();
  const { online } = useConnectivity();
  // One id per form: saving again after a lost answer must not create a second outing.
  const clientId = useRef(newId()).current;

  const createMut = useMutation({
    mutationFn: () => {
      const body = {
        id: clientId,
        fecha,
        descripcion: descripcion.trim(),
        categoria,
        monto: parseFloat(monto.replace(',', '.')),
        moneda: effectiveMoneda,
        lugar: lugar.trim() || undefined,
        notas: notas.trim() || undefined,
        mes: fecha.slice(0, 7),
      };
      return createOrQueue({
        kind: 'household-expense',
        url: '/household-expenses',
        userId: user?.id,
        body,
        label: body.descripcion,
        detail: `-${formatMoney(body.monto, effectiveMoneda)}${body.lugar ? ` · ${body.lugar}` : ''}`,
        send: () => householdExpensesService.create(body),
      });
    },
    onSuccess: (result) => {
      if (result.queued) {
        Alert.alert('Guardado en el teléfono', 'Se enviará cuando haya conexión.');
        navigation.goBack();
        return;
      }
      invalidate();
      navigation.goBack();
      notifyBudgetWarning(result.data);
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || err?.message || 'Error al guardar';
      Alert.alert('Error', Array.isArray(msg) ? msg.join(', ') : msg);
    },
  });

  const updateMut = useMutation({
    mutationFn: () =>
      householdExpensesService.update(expenseId!, {
        fecha,
        descripcion: descripcion.trim(),
        categoria,
        monto: parseFloat(monto.replace(',', '.')),
        moneda: effectiveMoneda,
        lugar: lugar.trim() || undefined,
        notas: notas.trim() || undefined,
        mes: fecha.slice(0, 7),
      }),
    onSuccess: (saved: HouseholdExpenseSaved) => {
      invalidate();
      navigation.goBack();
      notifyBudgetWarning(saved);
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || err?.message || 'Error al guardar';
      Alert.alert('Error', Array.isArray(msg) ? msg.join(', ') : msg);
    },
  });

  const isPending = createMut.isPending || updateMut.isPending;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: isEditing ? 'Editar salida' : tipo === 'mercado' ? 'Registrar compra' : 'Registrar salida',
    });
  }, [navigation, isEditing, tipo]);

  const handleSubmit = () => {
    if (!effectiveMoneda) {
      Alert.alert('Moneda no disponible', 'Espera a que cargue la moneda de la casa.');
      return;
    }
    if (fechaMode === 'otra' && !isValidPastOrTodayISO(fechaOtra)) {
      Alert.alert('Fecha inválida', 'Usa el formato AAAA-MM-DD y una fecha que no sea futura.');
      return;
    }
    if (!descripcion.trim()) {
      Alert.alert('Falta la descripción', 'Ingresa una descripción del gasto.');
      return;
    }
    const parsedMonto = parseFloat(monto.replace(',', '.'));
    if (!monto || isNaN(parsedMonto) || parsedMonto <= 0) {
      Alert.alert('Monto inválido', 'Ingresa un monto mayor a cero.');
      return;
    }

    if (isEditing) {
      updateMut.mutate();
    } else {
      createMut.mutate();
    }
  };

  const isDisabled = isPending || !effectiveMoneda;
  const currencyCodes = monedas.length > 0 ? monedas.map((m) => m.code) : monedaLocal ? [monedaLocal] : [];

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <Screen edges={['bottom']} underTabBar={false} contentStyle={styles.content}>
        {!isEditing && (
          <View style={styles.seg} accessibilityRole="tablist">
            {([['mercado', 'Mercado'], ['salida', 'Salida']] as const).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={[styles.segItem, tipo === key && styles.segActive]}
                onPress={() => setTipo(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tipo === key }}
              >
                <Text style={[styles.segText, tipo === key && styles.segTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {tipo === 'mercado' ? (
          <MercadoPurchaseForm
            monthStr={monthStr}
            monedaLocal={monedaLocal}
            monedas={monedas.map((m) => m.code)}
            onSaved={() => navigation.goBack()}
          />
        ) : (
        <>
        <Reveal index={0}>
          <Card style={styles.form}>
            <Text style={styles.hint}>
              Una salida: restaurante, paseo o cualquier gasto fuera de casa. Para cualquier otro gasto o ingreso, usa Movimiento con el botón +.
            </Text>
            <TextField
              label="Descripción"
              accessibilityLabel="Descripción"
              icon="document-text-outline"
              value={descripcion}
              onChangeText={setDescripcion}
              placeholder="Ej: Cena afuera, Uber..."
              editable={!isPending}
              returnKeyType="next"
            />

            <TextField
              label="Monto"
              accessibilityLabel="Monto"
              icon="cash-outline"
              value={monto}
              onChangeText={setMonto}
              placeholder="0.00"
              keyboardType="decimal-pad"
              editable={!isPending}
              returnKeyType="next"
            />

            <View>
              <Text style={styles.fieldLabel}>Moneda</Text>
              <View style={styles.chipRow}>
                {currencyCodes.map((code) => {
                  const active = effectiveMoneda === code;
                  return (
                    <TouchableOpacity
                      key={code}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setMoneda(code)}
                      disabled={isPending}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{code}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View>
              <Text style={styles.fieldLabel}>Fecha</Text>
              <View style={styles.chipRow}>
                {([['hoy', 'Hoy'], ['ayer', 'Ayer'], ['otra', 'Otra']] as const).map(([key, label]) => {
                  const active = fechaMode === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setFechaMode(key)}
                      disabled={isPending}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            {fechaMode === 'otra' && (
              <TextField
                label="Fecha (AAAA-MM-DD)"
                accessibilityLabel="Fecha (AAAA-MM-DD)"
                icon="calendar-outline"
                value={fechaOtra}
                onChangeText={setFechaOtra}
                placeholder="2026-11-25"
                keyboardType="numbers-and-punctuation"
                maxLength={10}
                editable={!isPending}
              />
            )}

            <TextField
              label="Lugar (opcional)"
              accessibilityLabel="Lugar (opcional)"
              icon="location-outline"
              value={lugar}
              onChangeText={setLugar}
              placeholder="Ej: Restaurante X"
              editable={!isPending}
            />

            <TextField
              label="Nota (opcional)"
              accessibilityLabel="Nota (opcional)"
              icon="create-outline"
              value={notas}
              onChangeText={setNotas}
              placeholder="Ej: cumple de Ana"
              maxLength={500}
              multiline
              editable={!isPending}
            />

            {exceedBy > 0 && (
              <Text style={styles.warning}>
                {alreadyOver > 0
                  ? `El presupuesto de salidas ya está superado por ${formatMoney(alreadyOver, monedaLocal)}. Con esta salida el exceso sería de ${formatMoney(exceedBy, monedaLocal)}. Puedes guardarla igualmente.`
                  : `Con esta salida superarías el presupuesto por ${formatMoney(exceedBy, monedaLocal)}. Puedes guardarla igualmente.`}
              </Text>
            )}
          </Card>
        </Reveal>

        <Reveal index={1} style={styles.actions}>
          <Button
            label="Cancelar"
            variant="secondary"
            onPress={() => navigation.goBack()}
            disabled={isPending}
            style={styles.cancel}
          />
          <Button
            label={isEditing ? 'Guardar cambios' : online ? 'Guardar salida' : 'Guardar en el teléfono'}
            icon="checkmark-outline"
            onPress={handleSubmit}
            loading={isPending}
            disabled={isDisabled}
            style={styles.save}
          />
        </Reveal>
        </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
