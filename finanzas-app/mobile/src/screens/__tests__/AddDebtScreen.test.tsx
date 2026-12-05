import { Alert } from 'react-native';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

import { AxiosError } from 'axios';
import { listOps, resetOutboxForTests } from '../../offline/outbox';
import { markOffline, resetConnectivityForTests } from '../../offline/connectivity';

jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
import AddDebtScreen from '../debts/AddDebtScreen';
import { debtsService } from '../../services/debts.service';

const mockGoBack = jest.fn();
let mockParams: any = undefined;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('../../services/debts.service', () => ({
  debtsService: { create: jest.fn(), update: jest.fn() },
}));

const svc = debtsService as jest.Mocked<typeof debtsService>;

const renderScreen = (existing?: any) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (existing) client.setQueryData(['debts'], [existing]);
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <AddDebtScreen />
      </ThemeProvider>
    </QueryClientProvider>,
  );
};

describe('AddDebtScreen', () => {
  let alert: jest.SpyInstance;
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
    resetConnectivityForTests();
    mockParams = undefined;
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => alert.mockRestore());

  describe('without a connection', () => {
    const fillDebt = () => {
      fireEvent.changeText(screen.getByPlaceholderText('Ej: Juan, Papá, Empresa X...'), 'Ana');
      fireEvent.changeText(screen.getByPlaceholderText('0.00'), '50');
    };

    it('sends the debt with an id when online and keeps the usual label', async () => {
      svc.create.mockResolvedValue({} as any);
      renderScreen();
      expect(screen.queryByText('Guardar en el teléfono')).toBeNull();
      fillDebt();
      fireEvent.press(screen.getByText('Registrar deuda'));
      await waitFor(() => expect(svc.create).toHaveBeenCalled());
      expect(String((svc.create.mock.calls[0][0] as any).id)).toMatch(UUID_RE);
    });

    it('queues the debt on the phone when it already knows it is offline', async () => {
      markOffline();
      renderScreen();
      fillDebt();
      fireEvent.press(screen.getByText('Guardar en el teléfono'));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      expect(svc.create).not.toHaveBeenCalled();
      const [op] = await listOps();
      expect(op).toMatchObject({ kind: 'debt', url: '/debts', userId: 'u1', label: 'Ana' });
      expect(op.body).toMatchObject({ personName: 'Ana', amount: 50, type: 'they_owe_me' });
      expect(String(op.body.id)).toMatch(UUID_RE);
      expect(alert).toHaveBeenCalledWith('Guardado en el teléfono', expect.stringContaining('conexión'));
    });

    it('queues under the id it already sent when the request is lost on the way', async () => {
      svc.create.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
      renderScreen();
      fillDebt();
      fireEvent.press(screen.getByText('Registrar deuda'));
      await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
      const sentId = (svc.create.mock.calls[0][0] as any).id;
      expect((await listOps()).map((o) => o.id)).toEqual([sentId]);
    });
  });

  it('renders the form with the default type', () => {
    renderScreen();
    expect(screen.getByText('Nombre de la persona')).toBeTruthy();
    expect(screen.getByText('Monto')).toBeTruthy();
    expect(screen.getByText('Nota (opcional)')).toBeTruthy();
    expect(screen.getByText('Alguien te debe dinero a ti')).toBeTruthy();
    expect(screen.getByText('Registrar deuda')).toBeTruthy();
  });

  it('switches the type chips and the hint', () => {
    renderScreen();
    fireEvent.press(screen.getByText('LES DEBO'));
    expect(screen.getByText('Tú le debes dinero a alguien')).toBeTruthy();
  });

  it('asks for a priority only on debts I owe, defaulting to Media', () => {
    renderScreen();
    expect(screen.queryByText('Prioridad')).toBeNull();
    fireEvent.press(screen.getByText('LES DEBO'));
    expect(screen.getByText('Prioridad')).toBeTruthy();
    for (const label of ['Alta', 'Media', 'Baja']) expect(screen.getByText(label)).toBeTruthy();
  });

  it('sends the chosen priority', async () => {
    svc.create.mockResolvedValue({} as any);
    renderScreen();
    fireEvent.press(screen.getByText('LES DEBO'));
    fireEvent.press(screen.getByText('Alta'));
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Juan, Papá, Empresa X...'), 'Ana');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '50');
    fireEvent.press(screen.getByText('Registrar deuda'));
    await waitFor(() => expect(svc.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'i_owe', priority: 'alta' })));
  });

  it('does not send a priority for what is owed to me', async () => {
    svc.create.mockResolvedValue({} as any);
    renderScreen();
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Juan, Papá, Empresa X...'), 'Ana');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '50');
    fireEvent.press(screen.getByText('Registrar deuda'));
    await waitFor(() => expect(svc.create).toHaveBeenCalled());
    expect(svc.create.mock.calls[0][0]).not.toHaveProperty('priority');
  });

  it('rejects an empty name without calling the mutation', () => {
    renderScreen();
    fireEvent.press(screen.getByText('Registrar deuda'));
    expect(alert).toHaveBeenCalledWith('Falta el nombre', 'Ingresa el nombre de la persona.');
    expect(svc.create).not.toHaveBeenCalled();
  });

  it.each([[''], ['0'], ['-5'], ['abc']])('rejects the invalid amount %p', (amount) => {
    renderScreen();
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Juan, Papá, Empresa X...'), 'Juan');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), amount);
    fireEvent.press(screen.getByText('Registrar deuda'));
    expect(alert).toHaveBeenCalledWith('Monto inválido', 'Ingresa un monto mayor a cero.');
    expect(svc.create).not.toHaveBeenCalled();
  });

  it('creates the debt with a trimmed payload (comma decimals) and goes back', async () => {
    svc.create.mockResolvedValue({} as any);
    renderScreen();
    fireEvent.press(screen.getByText('LES DEBO'));
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Juan, Papá, Empresa X...'), '  Ana ');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '12,5');
    fireEvent.changeText(screen.getByPlaceholderText('Descripción adicional...'), '  cena ');
    fireEvent.press(screen.getByText('Registrar deuda'));
    await waitFor(() =>
      expect(svc.create).toHaveBeenCalledWith({ id: expect.stringMatching(UUID_RE), personName: 'Ana', amount: 12.5, note: 'cena', type: 'i_owe', priority: 'media' }),
    );
    await waitFor(() => expect(mockGoBack).toHaveBeenCalled());
  });

  it('pre-fills and updates an existing debt when editing', async () => {
    mockParams = { debtId: 'd1' };
    svc.update.mockResolvedValue({} as any);
    renderScreen({ id: 'd1', personName: 'Juan', amount: 100, type: 'they_owe_me', note: 'x', isPaid: false });
    expect(screen.getByDisplayValue('Juan')).toBeTruthy();
    expect(screen.getByDisplayValue('100')).toBeTruthy();
    fireEvent.changeText(screen.getByDisplayValue('100'), '80');
    fireEvent.press(screen.getByText('Guardar cambios'));
    await waitFor(() =>
      expect(svc.update).toHaveBeenCalledWith('d1', { personName: 'Juan', amount: 80, note: 'x', type: 'they_owe_me' }),
    );
    expect(svc.create).not.toHaveBeenCalled();
  });

  it('shows the server error message when saving fails', async () => {
    svc.create.mockRejectedValue({ response: { data: { message: ['uno', 'dos'] } } });
    renderScreen();
    fireEvent.changeText(screen.getByPlaceholderText('Ej: Juan, Papá, Empresa X...'), 'Ana');
    fireEvent.changeText(screen.getByPlaceholderText('0.00'), '5');
    fireEvent.press(screen.getByText('Registrar deuda'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Error', 'uno, dos'));
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('cancel goes back', () => {
    renderScreen();
    fireEvent.press(screen.getByText('Cancelar'));
    expect(mockGoBack).toHaveBeenCalled();
  });
});
