import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MercadoPurchaseForm from '../expenses/MercadoPurchaseForm';
import { ThemeProvider } from '../../theme/ThemeContext';
import { purchasesService } from '../../services/purchases.service';
import { AxiosError } from 'axios';
import { listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children }));
jest.mock('../../services/purchases.service', () => ({
  purchasesService: { getLists: jest.fn(), createList: jest.fn(), addItem: jest.fn() },
}));

const mockGetLists = purchasesService.getLists as jest.Mock;
const mockCreateList = purchasesService.createList as jest.Mock;
const mockAddItem = purchasesService.addItem as jest.Mock;
const onSaved = jest.fn();

const list = (over: any = {}) => ({ id: 'l1', name: '2026-11', budget: 0, items: [], ...over });

const renderForm = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <MercadoPurchaseForm monthStr="2026-11" monedaLocal="CUP" monedas={['CUP', 'USD']} onSaved={onSaved} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
};

const addLine = async (name: string, qty: string, price: string) => {
  fireEvent.changeText(screen.getByLabelText('Producto'), name);
  fireEvent.changeText(screen.getByLabelText('Cantidad'), qty);
  fireEvent.changeText(screen.getByLabelText('Precio'), price);
  fireEvent.press(screen.getByLabelText('Agregar producto'));
  await screen.findByText(name);
};

describe('MercadoPurchaseForm', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockGetLists.mockResolvedValue([list()]);
    mockAddItem.mockResolvedValue({});
  });

  describe('without a connection', () => {
    it('queues every product under its own id and says it is saved on the phone', async () => {
      markOffline();
      renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Arroz', '2', '520');
      await addLine('Frijol', '1', '300');
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(onSaved).toHaveBeenCalled());
      expect(mockAddItem).not.toHaveBeenCalled();
      const ops = await listOps();
      expect(ops.map((o) => o.label)).toEqual(['Arroz', 'Frijol']);
      expect(ops[0]).toMatchObject({ kind: 'purchase-item', url: '/purchases/lists/l1/items', userId: 'u1' });
      expect(ops[0].body).toMatchObject({ name: 'Arroz', quantity: 2, unitPrice: 520 });
      expect(String(ops[0].body.id)).toMatch(UUID_RE);
      expect(ops[0].id).not.toBe(ops[1].id);
      expect(Alert.alert).toHaveBeenCalledWith('Guardado en el teléfono', expect.stringContaining('conexión'));
    });

    it('with no list for the month yet, queues the list first and then the products against its id', async () => {
      markOffline();
      mockGetLists.mockResolvedValue([]);
      renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Arroz', '1', '100');
      await addLine('Frijol', '2', '50');
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(onSaved).toHaveBeenCalled());
      expect(mockCreateList).not.toHaveBeenCalled();
      expect(mockAddItem).not.toHaveBeenCalled();
      const ops = await listOps();
      expect(ops.map((o) => o.kind)).toEqual(['purchase-list', 'purchase-item', 'purchase-item']);
      const [listOp, first, second] = ops;
      expect(listOp).toMatchObject({ url: '/purchases/lists', userId: 'u1' });
      expect(listOp.body).toMatchObject({ name: '2026-11' });
      expect(String(listOp.body.id)).toMatch(UUID_RE);
      expect(first.url).toBe(`/purchases/lists/${listOp.id}/items`);
      expect(second.url).toBe(`/purchases/lists/${listOp.id}/items`);
    });

    it('a second purchase in the same month reuses the list already queued instead of making another', async () => {
      markOffline();
      mockGetLists.mockResolvedValue([]);
      const first = renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Arroz', '1', '100');
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      first.unmount();
      renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Frijol', '1', '50');
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
      const ops = await listOps();
      expect(ops.filter((o) => o.kind === 'purchase-list')).toHaveLength(1);
      expect(ops.filter((o) => o.kind === 'purchase-item')).toHaveLength(2);
    });

    it('while the list is still waiting in the queue, products wait behind it even if the connection is back', async () => {
      markOffline();
      mockGetLists.mockResolvedValue([]);
      const first = renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Arroz', '1', '100');
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      first.unmount();
      resetConnectivityForTests(); // back online, but the list has not been sent yet
      renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Frijol', '1', '50');
      fireEvent.press(screen.getByText('Guardar compra'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
      expect(mockAddItem).not.toHaveBeenCalled();
      expect(mockCreateList).not.toHaveBeenCalled();
      expect((await listOps()).filter((o) => o.kind === 'purchase-item')).toHaveLength(2);
    });

    it('when the connection drops mid-save, sends what went through and queues the rest under the id it tried', async () => {
      mockAddItem.mockResolvedValueOnce({}).mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));
      renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Arroz', '1', '100');
      await addLine('Frijol', '1', '50');
      fireEvent.press(screen.getByText('Guardar compra'));
      await waitFor(() => expect(onSaved).toHaveBeenCalled());
      expect(mockAddItem).toHaveBeenCalledTimes(2);
      const triedId = mockAddItem.mock.calls[1][1].id;
      expect(String(triedId)).toMatch(UUID_RE);
      expect((await listOps()).map((o) => o.id)).toEqual([triedId]);
    });

    it('online it sends each product with an id', async () => {
      renderForm();
      await screen.findByText('Aún no hay productos');
      await addLine('Arroz', '1', '100');
      expect(screen.queryByText('Guardar en el teléfono')).toBeNull();
      fireEvent.press(screen.getByText('Guardar compra'));
      await waitFor(() => expect(mockAddItem).toHaveBeenCalled());
      expect(String(mockAddItem.mock.calls[0][1].id)).toMatch(UUID_RE);
      expect(await listOps()).toEqual([]);
    });
  });

  it('starts empty: says there are no products and cannot be saved yet', async () => {
    renderForm();
    expect(await screen.findByText('Aún no hay productos')).toBeTruthy();
    expect(screen.getByText('Agrega al menos un producto para guardar')).toBeTruthy();
    fireEvent.press(screen.getByText('Guardar compra'));
    expect(mockAddItem).not.toHaveBeenCalled();
  });

  it('adds a product line with its quantity and shows the running total', async () => {
    renderForm();
    await screen.findByText('Aún no hay productos');
    await addLine('Arroz', '2', '520');
    expect(screen.getByText(/2 × /)).toBeTruthy();
    expect(screen.getAllByText('1,040.00 CUP').length).toBeGreaterThan(0);
    expect(screen.queryByText('Aún no hay productos')).toBeNull();
  });

  it('rejects a product without a valid price', async () => {
    renderForm();
    await screen.findByText('Aún no hay productos');
    fireEvent.changeText(screen.getByLabelText('Producto'), 'Arroz');
    fireEvent.press(screen.getByLabelText('Agregar producto'));
    expect(Alert.alert).toHaveBeenCalledWith('Precio inválido', expect.any(String));
    expect(screen.getByText('Aún no hay productos')).toBeTruthy();
  });

  it('removes a line', async () => {
    renderForm();
    await screen.findByText('Aún no hay productos');
    await addLine('Arroz', '1', '520');
    fireEvent.press(screen.getByLabelText('Quitar Arroz'));
    expect(screen.queryByText('Arroz')).toBeNull();
  });

  it('saves every line into the month list with the store and currency', async () => {
    renderForm();
    await screen.findByText('Aún no hay productos');
    fireEvent.changeText(screen.getByLabelText('Tienda o lugar'), 'Mercado Agropecuario');
    await addLine('Arroz', '2', '520');
    await addLine('Aceite', '1', '1200');
    fireEvent.press(screen.getByText('Guardar compra'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(mockCreateList).not.toHaveBeenCalled();
    expect(mockAddItem).toHaveBeenNthCalledWith(1, 'l1', { id: expect.stringMatching(UUID_RE), name: 'Arroz', quantity: 2, unitPrice: 520, currency: 'CUP', lugar: 'Mercado Agropecuario' });
    expect(mockAddItem).toHaveBeenNthCalledWith(2, 'l1', { id: expect.stringMatching(UUID_RE), name: 'Aceite', quantity: 1, unitPrice: 1200, currency: 'CUP', lugar: 'Mercado Agropecuario' });
  });

  it('keeps the currency of each line, so one purchase can mix CUP and USD', async () => {
    renderForm();
    await screen.findByText('Aún no hay productos');
    await addLine('Arroz', '1', '520');
    fireEvent.press(screen.getByText('USD'));
    await addLine('Leche', '2', '3');
    expect(screen.getByText('520.00 CUP + US$ 6.00')).toBeTruthy();
    fireEvent.press(screen.getByText('Guardar compra'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockAddItem).toHaveBeenNthCalledWith(1, 'l1', expect.objectContaining({ name: 'Arroz', currency: 'CUP' }));
    expect(mockAddItem).toHaveBeenNthCalledWith(2, 'l1', expect.objectContaining({ name: 'Leche', currency: 'USD', unitPrice: 3, quantity: 2 }));
  });

  it('creates the month list first when it does not exist yet', async () => {
    mockGetLists.mockResolvedValue([]);
    mockCreateList.mockResolvedValue({ id: 'new' });
    renderForm();
    await screen.findByText('Aún no hay productos');
    await addLine('Arroz', '1', '520');
    fireEvent.press(screen.getByText('Guardar compra'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockCreateList).toHaveBeenCalledWith({ id: expect.stringMatching(UUID_RE), name: '2026-11' });
    expect(mockAddItem).toHaveBeenCalledWith('new', expect.objectContaining({ name: 'Arroz' }));
  });

  it('warns when the purchase passes the shopping budget but still lets you save', async () => {
    mockGetLists.mockResolvedValue([list({ budget: 100, items: [{ id: 'i', name: 'Pan', quantity: 1, unitPrice: 60, currency: 'CUP' }] })]);
    renderForm();
    await screen.findByText(/Presupuesto de compras/);
    await addLine('Carne', '1', '50');
    expect(screen.getByText(/supera el presupuesto de compras por/i)).toBeTruthy();
    fireEvent.press(screen.getByText('Guardar compra'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('keeps only the unsaved lines when one fails, and does not finish', async () => {
    mockAddItem.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('boom'));
    renderForm();
    await screen.findByText('Aún no hay productos');
    await addLine('Arroz', '1', '520');
    await addLine('Aceite', '1', '1200');
    fireEvent.press(screen.getByText('Guardar compra'));
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Error', expect.stringContaining('boom')));
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByText('Arroz')).toBeNull();
    expect(screen.getByText('Aceite')).toBeTruthy();
  });
});
