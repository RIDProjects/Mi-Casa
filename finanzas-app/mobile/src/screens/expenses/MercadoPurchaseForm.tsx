import { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { purchasesService } from '../../services/purchases.service';
import { useAuth } from '../../context/AuthContext';
import { createOrQueue } from '../../offline/createOrQueue';
import { useConnectivity } from '../../offline/connectivity';
import { listOps } from '../../offline/outbox';
import { newId } from '../../offline/uuid';
import { formatMoney, formatCurrencyTotals } from '../../utils/currency';
import { useTheme, useThemedStyles } from '../../theme/ThemeContext';
import { fonts, radius } from '../../theme/tokens';
import type { ThemeColors } from '../../theme/tokens';
import { Button, Card, ProgressBar, TextField } from '../../components/ui';

interface DraftLine {
  key: number;
  /** Real id the server stores the product under; a repeated send never duplicates it. */
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  currency: string;
}

interface Props {
  monthStr: string;
  monedaLocal: string;
  monedas: string[];
  onSaved: () => void;
}

const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    form: { gap: 14 },
    label: { fontFamily: fonts.semibold, fontSize: 12, color: c.onSurfaceVariant, letterSpacing: 0.3 },
    budgetTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
    budgetValue: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurface },
    budgetNote: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, marginTop: 8 },
    budgetOver: { fontFamily: fonts.medium, color: c.warnInk },
    line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 },
    lineBody: { flex: 1 },
    lineName: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
    lineMeta: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant },
    lineTotal: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
    remove: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    empty: { alignItems: 'center', paddingVertical: 14, gap: 2 },
    emptyTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
    emptyHint: { fontFamily: fonts.regular, fontSize: 13, color: c.onSurfaceVariant },
    barRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
    product: { flex: 3 },
    qty: { flex: 1 },
    price: { flex: 2 },
    add: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center' },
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
    totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    total: { fontFamily: fonts.bold, fontSize: 22, color: c.onSurface },
    reason: { fontFamily: fonts.regular, fontSize: 12, color: c.onSurfaceVariant, textAlign: 'center' },
  });

/**
 * Registers a market purchase: a store plus product lines. Lines go into the
 * month's shopping list (the same data the shopping list screen shows), so
 * there is no second place where a purchase is stored.
 */
export default function MercadoPurchaseForm({ monthStr, monedaLocal, monedas, onSaved }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const qc = useQueryClient();
  const { user } = useAuth();
  const { online } = useConnectivity();

  const { data: lists = [] } = useQuery({
    queryKey: ['purchaseLists'],
    queryFn: () => purchasesService.getLists(),
  });
  const monthList = useMemo(() => lists.find((l) => l.name === monthStr) ?? null, [lists, monthStr]);

  const [lugar, setLugar] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [producto, setProducto] = useState('');
  const [cantidad, setCantidad] = useState('1');
  const [precio, setPrecio] = useState('');
  const [moneda, setMoneda] = useState('');
  const [saving, setSaving] = useState(false);

  const effectiveMoneda = moneda || monedaLocal;
  const currencyCodes = monedas.length > 0 ? monedas : monedaLocal ? [monedaLocal] : [];
  // Each line keeps the currency it was entered in; only local-currency lines count against the budget.
  const purchaseTotal = lines
    .filter((l) => l.currency === monedaLocal)
    .reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);

  // Budget numbers only make sense in the house currency: items in another
  // currency cannot be converted on the phone, so they are left out.
  const budget = Number(monthList?.budget ?? 0);
  const spent = (monthList?.items ?? [])
    .filter((i) => !i.currency || i.currency === monedaLocal)
    .reduce((sum, i) => sum + Number(i.quantity) * Number(i.unitPrice), 0);
  const afterPurchase = budget - spent - purchaseTotal;

  const addLine = () => {
    const name = producto.trim();
    if (!name) {
      Alert.alert('Falta el producto', 'Ingresa el nombre del producto.');
      return;
    }
    const unitPrice = parseFloat(precio.replace(',', '.'));
    if (!precio || isNaN(unitPrice) || unitPrice <= 0) {
      Alert.alert('Precio inválido', 'Ingresa un precio mayor a cero.');
      return;
    }
    const quantity = parseInt(cantidad, 10) || 1;
    setLines((prev) => [...prev, { key: Date.now() + prev.length, id: newId(), name, quantity, unitPrice, currency: effectiveMoneda }]);
    setProducto('');
    setCantidad('1');
    setPrecio('');
  };

  const removeLine = (key: number) => setLines((prev) => prev.filter((l) => l.key !== key));

  // Lines are saved one by one; each saved line leaves the draft, so a failure
  // keeps exactly what is still unsaved and retrying never duplicates anything.
  const save = async () => {
    if (lines.length === 0 || saving) return;
    setSaving(true);
    try {
      // The month's list is created like any other record: on the phone when there is no connection, and
      // sent before the products that belong to it (the queue keeps its order).
      let listId = monthList?.id;
      let queued = false;
      let behindQueuedList = false;
      if (!listId) {
        const waiting = (await listOps()).find(
          (o) => o.kind === 'purchase-list' && o.userId === user?.id && o.body.name === monthStr,
        );
        const id = waiting?.id ?? newId();
        const result = await createOrQueue({
          kind: 'purchase-list',
          url: '/purchases/lists',
          userId: user?.id,
          body: { id, name: monthStr },
          label: `Lista de compras ${monthStr}`,
          forceQueue: !!waiting,
          send: () => purchasesService.createList({ id, name: monthStr }),
        });
        listId = result.queued ? id : result.data?.id ?? id;
        behindQueuedList = result.queued;
        if (result.queued) queued = true;
      }
      for (const line of lines) {
        const body = {
          id: line.id,
          name: line.name,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          currency: line.currency || undefined,
          lugar: lugar.trim() || undefined,
        };
        const result = await createOrQueue({
          kind: 'purchase-item',
          url: `/purchases/lists/${listId}/items`,
          userId: user?.id,
          body,
          label: line.name,
          detail: `${line.quantity} × ${formatMoney(line.unitPrice, line.currency || monedaLocal)}`,
          forceQueue: behindQueuedList,
          send: () => purchasesService.addItem(listId as string, body),
        });
        if (result.queued) queued = true;
        setLines((prev) => prev.filter((l) => l.key !== line.key));
      }
      qc.invalidateQueries({ queryKey: ['purchaseLists'] });
      qc.invalidateQueries({ queryKey: ['household-expenses'] });
      if (queued) Alert.alert('Guardado en el teléfono', 'Se enviará cuando haya conexión.');
      onSaved();
    } catch (err: any) {
      qc.invalidateQueries({ queryKey: ['purchaseLists'] });
      const msg = err?.response?.data?.message || err?.message || 'Error al guardar la compra';
      Alert.alert('Error', Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.form}>
      {budget > 0 && monedaLocal ? (
        <Card>
          <View style={styles.budgetTop}>
            <Text style={styles.label}>Presupuesto de compras</Text>
            <Text style={styles.budgetValue}>
              {formatMoney(spent + purchaseTotal, monedaLocal)} de {formatMoney(budget, monedaLocal)}
            </Text>
          </View>
          <ProgressBar value={(spent + purchaseTotal) / budget} tone={afterPurchase < 0 ? 'danger' : 'info'} height={6} />
          {afterPurchase < 0 ? (
            <Text style={[styles.budgetNote, styles.budgetOver]}>
              Esta compra supera el presupuesto de compras por {formatMoney(-afterPurchase, monedaLocal)}. Puedes guardarla igualmente.
            </Text>
          ) : (
            <Text style={styles.budgetNote}>
              {purchaseTotal > 0
                ? `Esta compra deja ${formatMoney(afterPurchase, monedaLocal)} en el presupuesto de compras`
                : `Quedan ${formatMoney(afterPurchase, monedaLocal)} este mes`}
            </Text>
          )}
        </Card>
      ) : null}

      <TextField
        label="Tienda o lugar"
        accessibilityLabel="Tienda o lugar"
        icon="storefront-outline"
        value={lugar}
        onChangeText={setLugar}
        placeholder="Ej: Mercado Agropecuario"
        editable={!saving}
      />

      <Card>
        {lines.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Aún no hay productos</Text>
            <Text style={styles.emptyHint}>Escribe el primero en la barra de abajo.</Text>
          </View>
        ) : (
          lines.map((l) => (
            <View key={l.key} style={styles.line}>
              <View style={styles.lineBody}>
                <Text style={styles.lineName}>{l.name}</Text>
                <Text style={styles.lineMeta}>
                  {l.quantity} × {formatMoney(l.unitPrice, l.currency)}
                </Text>
              </View>
              <Text style={styles.lineTotal}>{formatMoney(l.quantity * l.unitPrice, l.currency)}</Text>
              <TouchableOpacity
                style={styles.remove}
                onPress={() => removeLine(l.key)}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel={`Quitar ${l.name}`}
              >
                <Ionicons name="trash-outline" size={20} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
          ))
        )}
      </Card>

      <View style={styles.barRow}>
        <View style={styles.product}>
          <TextField
          label="Producto"
          accessibilityLabel="Producto"
          value={producto}
          onChangeText={setProducto}
          placeholder="Producto"
          editable={!saving}
          returnKeyType="next"
        />
        </View>
        <View style={styles.qty}>
          <TextField
          label="Cant."
          accessibilityLabel="Cantidad"
          value={cantidad}
          onChangeText={setCantidad}
          keyboardType="number-pad"
          editable={!saving}
        />
        </View>
        <View style={styles.price}>
          <TextField
          label={`Precio ${effectiveMoneda}`}
          accessibilityLabel="Precio"
          value={precio}
          onChangeText={setPrecio}
          placeholder="0.00"
          keyboardType="decimal-pad"
          editable={!saving}
          onSubmitEditing={addLine}
        />
        </View>
        <TouchableOpacity
          style={styles.add}
          onPress={addLine}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Agregar producto"
        >
          <Ionicons name="add" size={26} color={colors.onBrand ?? '#fff'} />
        </TouchableOpacity>
      </View>

      {currencyCodes.length > 1 && (
        <View style={styles.chipRow}>
          {currencyCodes.map((code) => {
            const active = effectiveMoneda === code;
            return (
              <TouchableOpacity
                key={code}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setMoneda(code)}
                disabled={saving}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{code}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={styles.totalRow}>
        <Text style={styles.label}>Total de la compra</Text>
        <Text style={styles.total}>{formatCurrencyTotals(lines, monedaLocal)}</Text>
      </View>
      {lines.length === 0 && <Text style={styles.reason}>Agrega al menos un producto para guardar</Text>}
      <Button
        label={online ? 'Guardar compra' : 'Guardar en el teléfono'}
        icon="checkmark-outline"
        onPress={save}
        loading={saving}
        disabled={lines.length === 0 || saving}
      />
    </View>
  );
}
