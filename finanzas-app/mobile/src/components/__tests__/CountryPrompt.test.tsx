import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import CountryPrompt from '../CountryPrompt';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

let mockUser: Record<string, unknown> | null = null;
const mockUpdateCountry = jest.fn().mockResolvedValue(undefined);
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, updateCountry: mockUpdateCountry }),
}));

const renderPrompt = () => render(<ThemeProvider><CountryPrompt /></ThemeProvider>);

describe('CountryPrompt', () => {
  beforeEach(() => {
    mockUpdateCountry.mockClear();
    mockUser = { name: 'Ana', country: null };
  });

  it('asks where the user lives when country is explicitly null', () => {
    renderPrompt();
    expect(screen.getByText('¿Dónde resides?')).toBeTruthy();
    expect(screen.getByText('Mostramos solo lo que necesitas según tu país. Puedes cambiarlo en Perfil.')).toBeTruthy();
    for (const name of ['Cuba', 'España', 'Estados Unidos', 'México', 'Otro país']) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
  });

  it.each([['undefined', { name: 'Ana' }], ['set', { name: 'Ana', country: 'CU' }]])(
    'does not appear when country is %s',
    (_label, user) => {
      mockUser = user;
      renderPrompt();
      expect(screen.queryByText('¿Dónde resides?')).toBeNull();
    },
  );

  it('saves the ISO-2 code on Continuar and closes', async () => {
    renderPrompt();
    fireEvent.press(screen.getByLabelText('Cuba'));
    fireEvent.press(screen.getByText('Continuar'));
    await waitFor(() => expect(mockUpdateCountry).toHaveBeenCalledWith('CU'));
    await waitFor(() => expect(screen.queryByText('¿Dónde resides?')).toBeNull());
  });

  it('Más tarde dismisses without saving', () => {
    renderPrompt();
    fireEvent.press(screen.getByText('Más tarde'));
    expect(mockUpdateCountry).not.toHaveBeenCalled();
    expect(screen.queryByText('¿Dónde resides?')).toBeNull();
  });

  it('Otro país just dismisses without saving', () => {
    renderPrompt();
    fireEvent.press(screen.getByLabelText('Otro país'));
    fireEvent.press(screen.getByText('Continuar'));
    expect(mockUpdateCountry).not.toHaveBeenCalled();
    expect(screen.queryByText('¿Dónde resides?')).toBeNull();
  });
});
