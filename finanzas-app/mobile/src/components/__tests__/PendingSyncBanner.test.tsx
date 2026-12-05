import { render, screen, fireEvent, act } from '@testing-library/react-native';
import PendingSyncBanner from '../PendingSyncBanner';
import { ThemeProvider } from '../../theme/ThemeContext';
import { enqueue, updateOp, resetOutboxForTests } from '../../offline/outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

const op = (id: string, over: Record<string, unknown> = {}) => ({
  id, userId: 'u1', kind: 'transaction' as const, url: '/transactions', body: { id }, label: `Mov ${id}`, ...over,
});
const onPress = jest.fn();
const renderBanner = async () => {
  const view = render(<ThemeProvider><PendingSyncBanner onPress={onPress} /></ThemeProvider>);
  await act(async () => {});
  return view;
};

describe('PendingSyncBanner', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await resetOutboxForTests();
  });

  it('shows nothing when nothing is waiting', async () => {
    await renderBanner();
    expect(screen.queryByLabelText('Registros pendientes de enviar')).toBeNull();
  });

  it('says how many records are waiting, whatever their kind, and only the signed-in user\'s', async () => {
    await enqueue(op('a'));
    await enqueue(op('b', { kind: 'household-expense' }));
    await enqueue(op('c', { userId: 'someone-else' }));
    await renderBanner();
    expect(screen.getByText('2 registros pendientes de enviar')).toBeTruthy();
    expect(screen.getByText('Se enviarán solos cuando haya conexión.')).toBeTruthy();
  });

  it('uses the singular for one record', async () => {
    await enqueue(op('a'));
    await renderBanner();
    expect(screen.getByText('1 registro pendiente de enviar')).toBeTruthy();
  });

  it('puts what the server refused first, with its own wording', async () => {
    await enqueue(op('a'));
    await enqueue(op('b'));
    await updateOp('b', { status: 'attention', error: 'No válido' });
    await renderBanner();
    expect(screen.getByText('1 registro requiere atención')).toBeTruthy();
    expect(screen.getByText('Revisa y decide qué hacer con él.')).toBeTruthy();
  });

  it('opens the synchronization screen when pressed', async () => {
    await enqueue(op('a'));
    await renderBanner();
    fireEvent.press(screen.getByLabelText('Registros pendientes de enviar'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
