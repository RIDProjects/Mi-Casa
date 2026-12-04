import { render, fireEvent, screen } from '@testing-library/react-native';
import RegisterChooser from '../RegisterChooser';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const renderChooser = (props: Partial<React.ComponentProps<typeof RegisterChooser>> = {}) => {
  const onPick = jest.fn();
  const onClose = jest.fn();
  render(
    <ThemeProvider>
      <RegisterChooser visible allowPurchase onPick={onPick} onClose={onClose} {...props} />
    </ThemeProvider>,
  );
  return { onPick, onClose };
};

describe('RegisterChooser', () => {
  it('offers Movimiento and Compra and reports the choice', () => {
    const { onPick } = renderChooser();
    fireEvent.press(screen.getByLabelText('Compra'));
    expect(onPick).toHaveBeenCalledWith('compra');
    fireEvent.press(screen.getByLabelText('Movimiento'));
    expect(onPick).toHaveBeenCalledWith('movimiento');
  });

  it('hides Compra when the edition has no shopping list', () => {
    renderChooser({ allowPurchase: false });
    expect(screen.getByLabelText('Movimiento')).toBeTruthy();
    expect(screen.queryByLabelText('Compra')).toBeNull();
  });

  it('closes from Cancelar', () => {
    const { onClose } = renderChooser();
    fireEvent.press(screen.getByLabelText('Cancelar'));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing when not visible', () => {
    renderChooser({ visible: false });
    expect(screen.queryByText('¿Qué quieres registrar?')).toBeNull();
  });
});
