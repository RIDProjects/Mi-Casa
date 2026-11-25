import { render, fireEvent, screen } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../../theme/ThemeContext';
import MainTabs from '../MainTabs';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
let mockUser: any = { id: '1' };
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../../screens/DashboardScreen', () => () => null);
jest.mock('../../screens/MovimientosScreen', () => () => null);
jest.mock('../DebtsStack', () => () => null);
jest.mock('../MasStack', () => () => null);

const Stack = createNativeStackNavigator();
const FormStub = () => <Text>formulario-movimiento</Text>;

const renderTabs = () =>
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ThemeProvider>
        <NavigationContainer>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            <Stack.Screen name="MainTabs" component={MainTabs} />
            <Stack.Screen name="MovimientoForm" component={FormStub} />
          </Stack.Navigator>
        </NavigationContainer>
      </ThemeProvider>
    </SafeAreaProvider>,
  );

describe('MainTabs', () => {
  it('shows the four destinations of the A design', () => {
    renderTabs();
    for (const label of ['Inicio', 'Movimientos', 'Deudas', 'Más']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it('no longer has Gastos or Presupuesto as tabs (they live in Más)', () => {
    renderTabs();
    expect(screen.queryByText('Gastos')).toBeNull();
    expect(screen.queryByText('Presupuesto')).toBeNull();
  });

  describe('center register button', () => {
    beforeEach(() => {
      mockUser = { id: '1' };
    });

    it('asks Movimiento or Compra instead of opening a form directly', () => {
      renderTabs();
      expect(screen.queryByText('¿Qué quieres registrar?')).toBeNull();
      fireEvent.press(screen.getByLabelText('Registrar movimiento'));
      expect(screen.getByText('¿Qué quieres registrar?')).toBeTruthy();
      expect(screen.getByLabelText('Movimiento')).toBeTruthy();
      expect(screen.getByLabelText('Compra')).toBeTruthy();
      expect(screen.queryByText('formulario-movimiento')).toBeNull();
    });

    it('opens the movement form when Movimiento is chosen', () => {
      renderTabs();
      fireEvent.press(screen.getByLabelText('Registrar movimiento'));
      fireEvent.press(screen.getByLabelText('Movimiento'));
      expect(screen.getByText('formulario-movimiento')).toBeTruthy();
    });

    it('only offers Movimiento when the edition has no shopping list', () => {
      mockUser = { id: '1', modules: ['dashboard', 'transacciones'] };
      renderTabs();
      fireEvent.press(screen.getByLabelText('Registrar movimiento'));
      expect(screen.getByLabelText('Movimiento')).toBeTruthy();
      expect(screen.queryByLabelText('Compra')).toBeNull();
    });
  });
});
