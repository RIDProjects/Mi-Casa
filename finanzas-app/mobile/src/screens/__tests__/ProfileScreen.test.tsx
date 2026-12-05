import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import ProfileScreen from '../ProfileScreen';
import { ThemeProvider } from '../../theme/ThemeContext';
import { Alert } from 'react-native';
import { enqueue, resetOutboxForTests } from '../../offline/outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }) }));
jest.mock('../../services/account.service', () => ({ accountService: { deleteAccount: jest.fn() } }));
let mockUser: Record<string, unknown> = { id: 7, name: 'Ana Pérez', email: 'ana@example.com', roles: [{ name: 'user' }] };
const mockUpdateCountry = jest.fn().mockResolvedValue(undefined);
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, logout: jest.fn(), updateCountry: mockUpdateCountry }),
}));

const renderProfile = () =>
  render(
    <ThemeProvider>
      <ProfileScreen />
    </ThemeProvider>,
  );

describe('ProfileScreen', () => {
  beforeEach(() => {
    mockUpdateCountry.mockClear();
    mockUser = { id: 7, name: 'Ana Pérez', email: 'ana@example.com', roles: [{ name: 'user' }] };
  });

  describe('logging out with records that were not sent yet', () => {
    const queue = (id: string, userId: string) =>
      enqueue({ id, userId, kind: 'transaction', url: '/transactions', body: { id }, label: id });

    beforeEach(async () => {
      await resetOutboxForTests();
      mockUser = { id: 'u7', name: 'Ana Pérez', email: 'ana@example.com', roles: [{ name: 'user' }] };
    });

    it('warns how many are waiting and that they stay on the phone for the next login', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await queue('a', 'u7');
      await queue('b', 'u7');
      await queue('c', 'someone-else');
      renderProfile();
      await waitFor(() => expect(screen.getByText('Cerrar sesión')).toBeTruthy());
      fireEvent.press(screen.getByText('Cerrar sesión'));
      expect(alertSpy).toHaveBeenCalledWith(
        'Cerrar sesión',
        expect.stringMatching(/2 registros sin enviar.*vuelvas a entrar/s),
        expect.any(Array),
      );
      alertSpy.mockRestore();
    });

    it('keeps the plain question when nothing is waiting', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      renderProfile();
      fireEvent.press(screen.getByText('Cerrar sesión'));
      expect(alertSpy).toHaveBeenCalledWith('Cerrar sesión', '¿Estás seguro que quieres cerrar sesión?', expect.any(Array));
      alertSpy.mockRestore();
    });
  });

  it('shows the account info and highlights the current theme mode', () => {
    renderProfile();
    expect(screen.getAllByText('ana@example.com').length).toBe(2);
    expect(screen.getByLabelText('Oscuro').props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('Claro').props.accessibilityState.selected).toBe(false);
  });

  it('switches the theme mode when an option is pressed', () => {
    renderProfile();
    fireEvent.press(screen.getByLabelText('Claro'));
    expect(screen.getByLabelText('Claro').props.accessibilityState.selected).toBe(true);
    expect(screen.getByLabelText('Oscuro').props.accessibilityState.selected).toBe(false);
  });

  it('opens the delete-account modal asking for the password', () => {
    renderProfile();
    fireEvent.press(screen.getByText('Eliminar cuenta'));
    expect(screen.getByPlaceholderText('Tu contraseña')).toBeTruthy();
    fireEvent.press(screen.getByText('Eliminar'));
    expect(screen.getByText('Ingresa tu contraseña para confirmar.')).toBeTruthy();
  });

  it('shows the country of residence and the keep-data note', () => {
    mockUser = { ...mockUser, country: 'CU' };
    renderProfile();
    expect(screen.getByText('País de residencia')).toBeTruthy();
    expect(screen.getByText('Cuba')).toBeTruthy();
    expect(screen.getByText('Si cambias de país no se borra nada: los módulos ocultos conservan sus datos.')).toBeTruthy();
  });

  it('opens the selector from the row and saves the chosen country', async () => {
    mockUser = { ...mockUser, country: 'CU' };
    renderProfile();
    fireEvent.press(screen.getByLabelText('País de residencia'));
    fireEvent.press(screen.getByLabelText('España'));
    fireEvent.press(screen.getByText('Continuar'));
    await waitFor(() => expect(mockUpdateCountry).toHaveBeenCalledWith('ES'));
  });
});
