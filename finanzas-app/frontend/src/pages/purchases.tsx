import { useState } from 'react';
import Link from 'next/link';
import Layout from '../components/layout/Layout';
import { useAuthStore } from '../store/auth.store';
import { purchasesAPI } from '../services/api';
import { useCurrencyStore } from '../store/currency.store';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import toast from 'react-hot-toast';
import { Plus, Trash2, Edit2, ShoppingCart, ChevronLeft, ChevronRight, AlertTriangle, RefreshCw } from 'lucide-react';
import ConfirmDialog from '../components/ui/ConfirmDialog';

import { fmt, MONTH_NAMES } from '../lib/format';
import { useCurrencyFormatter, toLocalAmount } from '../lib/currency';
import { ProgressBar } from '../components/ui/ProgressBar';
import { SortableTh } from '../components/ui/SortableTh';
import { useTableSort } from '../hooks/useTableSort';
import { useVisibleMonth } from '../hooks/useVisibleMonth';

const defaultItemForm = { name: '', quantity: 1, unitPrice: 0, currency: '', lugar: '' };

export default function PurchasesPage() {
  const qc = useQueryClient();
  const { hasPermission } = useAuthStore();
  const { fmt: cfmt } = useCurrencyFormatter();
  const { currencies, rates } = useCurrencyStore();
  const localCurrency = currencies.find(c => c.isLocal);
  const canCreate = hasPermission('purchases', 'create');
  const canDelete = hasPermission('purchases', 'delete');

  const { year, month, setYear, setMonth } = useVisibleMonth();
  const [showItemModal, setShowItemModal]     = useState(false);
  const [editItem, setEditItem]               = useState<any>(null);
  const [itemForm, setItemForm]               = useState<any>(defaultItemForm);
  const [deleteItemId, setDeleteItemId]       = useState<string | null>(null);

  const monthStr = `${year}-${String(month).padStart(2, '0')}`;

  const { data: lists = [], isLoading, isError, refetch } = useQuery(
    'purchaseLists',
    () => purchasesAPI.getLists().then(r => r.data),
  );

  const selectedList = (lists as any[]).find((l: any) => l.name === monthStr) ?? null;
  const items: any[] = selectedList?.items ?? [];
  const budget = Number(selectedList?.budget) || 0;

  const toLocal = (amount: number, currencyCode: string | null | undefined): number | null =>
    toLocalAmount(amount, currencyCode, localCurrency?.currencyCode, rates);

  // S7/S8: the row total always prefers the backend-stored `amountLocal`
  // snapshot (frozen at the item's date) over today's rates. Only rows with a
  // NULL snapshot keep the read-time fallback; a missing rate excludes the
  // line (never treated as 1) and is flagged below.
  const itemLocalTotal = (item: any): number | null => {
    if (item?.amountLocal !== null && item?.amountLocal !== undefined && item?.amountLocal !== '') {
      const stored = Number(item.amountLocal);
      if (Number.isFinite(stored)) return stored;
    }
    return toLocal(Number(item.quantity || 0) * Number(item.unitPrice || 0), item.currency);
  };
  const missingRateCodes = Array.from(new Set(
    items.filter(i => itemLocalTotal(i) === null).map(i => i.currency).filter(Boolean),
  )).sort() as string[];

  // Sortable by column. Totals are compared in the local currency; the biggest line comes first.
  const lineTotalLocal = (i: any) => itemLocalTotal(i);
  const { sorted: sortedItems, sort, toggle } = useTableSort<any>(items, {
    name: (i: any) => i.name,
    quantity: (i: any) => i.quantity,
    unitPrice: (i: any) => {
      const total = itemLocalTotal(i);
      if (total == null) return null;
      const quantity = Number(i.quantity || 0);
      return quantity > 0 ? total / quantity : total;
    },
    total: lineTotalLocal,
    place: (i: any) => i.lugar ?? '',
  }, { key: 'total', dir: 'desc' });

  const totalInLocal = items.reduce((s, i) => s + (itemLocalTotal(i) ?? 0), 0);

  const remaining = budget > 0 ? budget - totalInLocal : null;

  const porLugar = (() => {
    const map: Record<string, number> = {};
    items.forEach(i => {
      const l = i.lugar?.trim() || 'Sin especificar';
      map[l] = (map[l] ?? 0) + (itemLocalTotal(i) ?? 0);
    });
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .map(([lugar, total]) => ({
        lugar,
        total,
        pct: totalInLocal > 0 ? Math.round((total / totalInLocal) * 1000) / 10 : 0,
      }));
  })();

  const createListMut = useMutation((d: any) => purchasesAPI.createList(d), {
    onSuccess: () => qc.invalidateQueries('purchaseLists'),
    onError: (e: any) => { toast.error(e?.response?.data?.message || 'Error'); },
  });
  const addItemMut = useMutation(({ listId, d }: any) => purchasesAPI.addItem(listId, d), {
    onSuccess: () => { toast.success('Producto agregado'); setShowItemModal(false); setItemForm(defaultItemForm); qc.invalidateQueries('purchaseLists'); },
    onError: (e: any) => { toast.error(e?.response?.data?.message || 'Error'); },
  });
  const updateItemMut = useMutation(({ id, d }: any) => purchasesAPI.updateItem(id, d), {
    onSuccess: () => { toast.success('Producto actualizado'); setShowItemModal(false); setEditItem(null); qc.invalidateQueries('purchaseLists'); },
    onError: (e: any) => { toast.error(e?.response?.data?.message || 'Error'); },
  });
  const deleteItemMut = useMutation((id: string) => purchasesAPI.deleteItem(id), {
    onSuccess: () => { toast.success('Eliminado'); setDeleteItemId(null); qc.invalidateQueries('purchaseLists'); },
    onError: (e: any) => { toast.error(e?.response?.data?.message || 'Error'); },
  });

  const prevMonth = () => { if (month === 1) { setMonth(12); setYear(y => y - 1); } else setMonth(m => m - 1); };
  const nextMonth = () => { if (month === 12) { setMonth(1); setYear(y => y + 1); } else setMonth(m => m + 1); };

  const handleOpenAdd = () => {
    setItemForm({ ...defaultItemForm, currency: localCurrency?.currencyCode ?? '' });
    setEditItem(null);
    setShowItemModal(true);
  };

  const handleSaveItem = () => {
    if (!itemForm.name.trim())   { toast.error('Ingresa el nombre del producto'); return; }
    if (itemForm.unitPrice <= 0) { toast.error('Ingresa un precio válido'); return; }

    if (!selectedList) {
      createListMut.mutate({
        name: monthStr,
        localCurrencyCode: localCurrency?.currencyCode ?? null,
      });
      toast('Lista del mes creada. Agrega tu producto.');
      setShowItemModal(false);
      return;
    }

    const dto = {
      name:      itemForm.name,
      quantity:  itemForm.quantity,
      unitPrice: itemForm.unitPrice,
      currency:  itemForm.currency || localCurrency?.currencyCode || null,
      lugar:     itemForm.lugar || null,
    };

    if (editItem) {
      updateItemMut.mutate({ id: editItem.id, d: dto });
    } else {
      addItemMut.mutate({ listId: selectedList.id, d: dto });
    }
  };

  const handleEditItem = (item: any) => {
    setItemForm({
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice || 0,
      currency: item.currency || localCurrency?.currencyCode || '',
      lugar: item.lugar || '',
    });
    setEditItem(item);
    setShowItemModal(true);
  };


  const getCurrencySymbol = (code: string | null | undefined): string => {
    if (!code) return localCurrency?.symbol ?? '$';
    return currencies.find(c => c.currencyCode === code)?.symbol ?? code;
  };

  const previewCurrency = itemForm.currency || localCurrency?.currencyCode;
  const previewTotal = Number(itemForm.quantity) * Number(itemForm.unitPrice);
  const previewLocal = toLocal(previewTotal, previewCurrency);
  const previewIsForeign = !!previewCurrency && previewCurrency !== localCurrency?.currencyCode;

  if (isLoading) return (
    <Layout>
      <div className="space-y-4">
        <div className="skeleton h-8 w-56" />
        <div className="skeleton h-12 w-full" />
        <div className="skeleton h-64 w-full" />
      </div>
    </Layout>
  );

  if (isError) return (
    <Layout>
      <div className="flex flex-col items-center justify-center h-64 gap-4">
        <AlertTriangle size={40} className="text-danger-ink" />
        <p className="text-on-surface-variant">Error al cargar la lista</p>
        <button onClick={() => refetch()} className="btn-secondary flex items-center gap-2">
          <RefreshCw size={16} /> Reintentar
        </button>
      </div>
    </Layout>
  );

  return (
    <Layout>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="font-page-title text-page-title text-on-surface flex items-center gap-2">
            <ShoppingCart size={24} /> Lista de la Compra
          </h1>
          <p className="text-on-surface-variant mt-1">Control de compras del mercado por mes</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button onClick={handleOpenAdd} className="btn-primary flex items-center gap-2">
              <Plus size={18} /> Agregar producto
            </button>
          )}
        </div>
      </div>

      {/* Month navigator */}
      <div className="flex items-center justify-center gap-4 mb-6">
        <button onClick={prevMonth} className="p-2 rounded-lg hover:bg-surface-variant transition-colors">
          <ChevronLeft size={20} className="text-on-surface-variant" />
        </button>
        <span className="text-lg font-semibold text-on-surface min-w-[180px] text-center">
          {MONTH_NAMES[month - 1]} {year}
        </span>
        <button onClick={nextMonth} className="p-2 rounded-lg hover:bg-surface-variant transition-colors">
          <ChevronRight size={20} className="text-on-surface-variant" />
        </button>
      </div>

      {!selectedList && (
        <div className="text-center py-16 mb-4">
          <div className="icon-blue !p-4 !rounded-2xl mb-4 inline-flex"><ShoppingCart size={32} /></div>
          <h3 className="text-lg font-semibold text-on-surface">Sin lista para este mes</h3>
          <p className="text-sm text-on-surface-variant mt-1">
            No hay lista de compras creada para {MONTH_NAMES[month - 1]} {year}
          </p>
          {canCreate && (
            <button onClick={handleOpenAdd} className="mt-4 px-4 py-2 bg-primary-container text-white rounded-lg text-sm">
              Agregar producto
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main table */}
        <div className="lg:col-span-2 bg-surface-container-lowest rounded-xl shadow-sm border border-outline-variant overflow-hidden">
          <div className="px-4 py-3 border-b border-outline-variant bg-surface-container-low flex items-center justify-between">
            <h2 className="text-sm font-semibold text-on-surface">
              {MONTH_NAMES[month - 1]} {year} — {items.length} producto{items.length !== 1 ? 's' : ''}
            </h2>
            {totalInLocal > 0 && (
              <span className="text-sm font-bold text-on-surface">
                Total: {cfmt(totalInLocal)}
              </span>
            )}
          </div>
          {missingRateCodes.length > 0 && (
            <div role="alert" className="flex items-center gap-2 px-4 py-2 border-b border-outline-variant bg-surface-container text-warn-ink text-xs">
              <AlertTriangle size={14} />
              <span>Sin tasa de cambio para {missingRateCodes.join(', ')}: esos productos no se suman al total.</span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-container-low font-label-upper text-label-upper text-on-surface-variant">
                <tr>
                  <SortableTh label="Producto" sortKey="name" sort={sort} onSort={toggle} align="left" className="px-3 py-2" />
                  <SortableTh label="Cant." sortKey="quantity" sort={sort} onSort={toggle} align="right" className="px-3 py-2" />
                  <SortableTh label="Precio Unit." sortKey="unitPrice" sort={sort} onSort={toggle} align="right" className="px-3 py-2" />
                  <SortableTh label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" className="px-3 py-2" />
                  <SortableTh label="Lugar" sortKey="place" sort={sort} onSort={toggle} align="left" className="px-3 py-2" />
                  <th className="px-3 py-2 text-center">Acc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-12 text-center text-outline text-xs">
                      Sin productos este mes — usa el botón &quot;Agregar producto&quot;
                    </td>
                  </tr>
                ) : (
                  sortedItems.map((item: any) => {
                    const lineTotal = Number(item.quantity || 0) * Number(item.unitPrice || 0);
                    const sym = getCurrencySymbol(item.currency);
                    const localTotalLine = itemLocalTotal(item);
                    const showConverted = localTotalLine != null && !!item.currency && item.currency !== localCurrency?.currencyCode;
                    return (
                      <tr key={item.id} className="hover:bg-surface-gray">
                        <td className="px-3 py-2 font-medium text-on-surface">{item.name}</td>
                        <td className="px-3 py-2 text-right text-on-surface-variant">{item.quantity}</td>
                        <td className="px-3 py-2 text-right text-on-surface-variant">
                          {sym}{fmt(item.unitPrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-on-surface">
                          <div>{sym}{fmt(lineTotal)}</div>
                          {showConverted && (
                            <div className="text-[10px] text-outline font-normal">≈ {cfmt(localTotalLine as number)}</div>
                          )}
                          {localTotalLine == null && (
                            <div className="text-[10px] text-outline font-normal">Sin tasa</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-on-surface-variant text-xs">{item.lugar || '—'}</td>
                        <td className="px-3 py-2 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button onClick={() => handleEditItem(item)} className="p-1.5 text-info-ink hover:text-info-ink rounded hover:bg-primary-container/10">
                              <Edit2 size={13} />
                            </button>
                            {canDelete && (
                              <button onClick={() => setDeleteItemId(item.id)} className="p-1.5 text-danger-ink hover:text-danger-ink rounded hover:bg-danger/10">
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {items.length > 0 && (
                <tfoot className="bg-surface-container-low border-t border-outline-variant">
                  <tr>
                    <td colSpan={3} className="px-3 py-2 text-xs font-bold text-on-surface-variant">TOTAL</td>
                    <td className="px-3 py-2 text-right text-sm font-bold text-on-surface">
                      {cfmt(totalInLocal)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* Right panel */}
        <div className="space-y-4">
          {/* Por lugar */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm border border-outline-variant overflow-hidden">
            <div className="px-4 py-3 border-b border-outline-variant bg-surface-container-low">
              <h2 className="text-sm font-semibold text-on-surface">Total por lugar</h2>
            </div>
            <div className="p-4">
              {porLugar.length === 0 ? (
                <p className="text-xs text-outline text-center py-4">Sin datos todavía</p>
              ) : (
                <div className="space-y-2">
                  <div className="flex font-label-upper text-label-upper text-on-surface-variant pb-1 border-b border-outline-variant">
                    <span className="flex-1">Lugar</span>
                    <span className="w-28 text-right">Total</span>
                    <span className="w-12 text-right">%</span>
                  </div>
                  {porLugar.map(({ lugar, total, pct }) => (
                    <div key={lugar} className="flex items-center text-sm">
                      <span className="flex-1 text-on-surface-variant truncate text-xs">{lugar}</span>
                      <span className="w-28 text-right font-medium text-on-surface text-xs">{cfmt(total)}</span>
                      <span className="w-12 text-right text-outline text-xs">{pct}%</span>
                    </div>
                  ))}
                  <div className="flex items-center text-sm font-bold border-t border-outline-variant pt-2 mt-1">
                    <span className="flex-1 text-on-surface text-xs">TOTAL</span>
                    <span className="w-28 text-right text-on-surface text-xs">{cfmt(totalInLocal)}</span>
                    <span className="w-12 text-right text-outline text-xs">100%</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Presupuesto */}
          {budget === 0 && selectedList && (
            <div className="bg-surface-container-lowest rounded-xl border border-outline-variant p-4 text-sm text-on-surface-variant">
              Sin presupuesto de compra. Define el gasto «Presupuesto compra» en la categoría Comida de{' '}
              <Link href="/presupuesto" className="text-primary hover:underline">Presupuesto</Link>.
            </div>
          )}
          {budget > 0 && (
            <div className="bg-surface-container-lowest rounded-xl shadow-sm border border-outline-variant p-4 space-y-3">
              <h3 className="text-sm font-semibold text-on-surface">Presupuesto del mes</h3>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-xs text-on-surface-variant">Asignado</p>
                  <p className="text-sm font-bold text-on-surface">{cfmt(budget)}</p>
                </div>
                <div>
                  <p className="text-xs text-on-surface-variant">Gastado</p>
                  <p className="text-sm font-bold text-on-surface">{cfmt(totalInLocal)}</p>
                </div>
                <div>
                  <p className="text-xs text-on-surface-variant">Restante</p>
                  <p className={`text-sm font-bold ${remaining !== null && remaining >= 0 ? 'text-ok-ink' : 'text-danger-ink'}`}>
                    {remaining !== null ? `${remaining >= 0 ? '+' : ''}${cfmt(remaining)}` : '—'}
                  </p>
                </div>
              </div>
              {budget > 0 && totalInLocal > 0 && (
                <ProgressBar tone="spend" size="sm" value={(totalInLocal / budget) * 100} />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal: agregar / editar producto */}
      {showItemModal && (
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4 text-on-surface">
              {editItem ? 'Editar producto' : 'Agregar producto'}
            </h3>
            <div className="space-y-4">
              <div>
                <label className="label">Nombre del producto</label>
                <input
                  className="input"
                  value={itemForm.name}
                  onChange={e => setItemForm({ ...itemForm, name: e.target.value })}
                  placeholder="Arroz, Leche, Carne..."
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="label">Cantidad</label>
                  <input
                    className="input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={itemForm.quantity}
                    onChange={e => setItemForm({ ...itemForm, quantity: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="label">Moneda</label>
                  <select
                    className="input"
                    value={itemForm.currency || localCurrency?.currencyCode || ''}
                    onChange={e => setItemForm({ ...itemForm, currency: e.target.value })}
                  >
                    {currencies.filter(c => c.isActive).map(c => (
                      <option key={c.currencyCode} value={c.currencyCode}>
                        {c.currencyCode}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label">
                  Precio unitario ({getCurrencySymbol(itemForm.currency || localCurrency?.currencyCode)})
                </label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={itemForm.unitPrice}
                  onChange={e => setItemForm({ ...itemForm, unitPrice: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label">Total</label>
                <div className="input bg-surface-container-low text-on-surface font-semibold">
                  {getCurrencySymbol(previewCurrency)}{fmt(previewTotal)}
                  {previewIsForeign && previewLocal != null && (
                    <span className="ml-2 text-xs text-outline font-normal">
                      ≈ {cfmt(previewLocal)}
                    </span>
                  )}
                  {previewIsForeign && previewLocal == null && (
                    <span className="ml-2 text-xs text-outline font-normal">Sin tasa</span>
                  )}
                </div>
              </div>
              <div>
                <label className="label">Dónde se compró <span className="text-outline font-normal">(opcional)</span></label>
                <input
                  className="input"
                  value={itemForm.lugar}
                  onChange={e => setItemForm({ ...itemForm, lugar: e.target.value })}
                  placeholder="Supermercado, Feria, Mercado..."
                  list="lugares-list"
                />
                <datalist id="lugares-list">
                  {Array.from(new Set(items.map((i: any) => i.lugar).filter(Boolean))).map((l: string) => (
                    <option key={l} value={l} />
                  ))}
                </datalist>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setShowItemModal(false); setEditItem(null); }} className="btn-secondary">Cancelar</button>
              <button onClick={handleSaveItem} className="btn-primary">Guardar</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deleteItemId}
        onClose={() => setDeleteItemId(null)}
        onConfirm={() => deleteItemMut.mutate(deleteItemId!)}
        title="¿Eliminar producto?"
        message="Se eliminará este producto de la lista. Esta acción no se puede deshacer."
        loading={deleteItemMut.isLoading}
      />

    </Layout>
  );
}
