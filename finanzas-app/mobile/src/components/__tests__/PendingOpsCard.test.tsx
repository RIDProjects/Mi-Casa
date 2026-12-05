import { render, screen, act } from '@testing-library/react-native';
import PendingOpsCard from '../PendingOpsCard';
import { ThemeProvider } from '../../theme/ThemeContext';
import { enqueue, updateOp, resetOutboxForTests } from '../../offline/outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

const op = (id: string, over: Record<string, unknown> = {}) => ({
  id, userId: 'u1', kind: 'transaction' as const, url: '/transactions', body: { id }, label: `Mov ${id}`, detail: '-400 CUP', ...over,
});
const renderCard = (kinds: any = ['transaction']) => render(<ThemeProvider><PendingOpsCard kinds={kinds} /></ThemeProvider>);

describe('PendingOpsCard', () => {
  beforeEach(async () => {
    await resetOutboxForTests();
  });

  it('shows nothing when nothing is waiting', async () => {
    renderCard();
    await act(async () => {});
    expect(screen.queryByText(/Pendientes de enviar/)).toBeNull();
  });

  it('lists what is waiting, with its state and a note that totals do not include it yet', async () => {
    await enqueue(op('a'));
    await enqueue(op('b'));
    renderCard();
    await act(async () => {});
    expect(screen.getByText('Pendientes de enviar · 2')).toBeTruthy();
    expect(screen.getByText('Mov a')).toBeTruthy();
    expect(screen.getByText('Mov b')).toBeTruthy();
    expect(screen.getAllByText('Pendiente')).toHaveLength(2);
    expect(screen.getByText(/Los totales aún no los incluyen/)).toBeTruthy();
  });

  it('shows the reason when the server refused one', async () => {
    await enqueue(op('a'));
    await updateOp('a', { status: 'attention', error: 'La comida se registra desde Compra (botón +).' });
    renderCard();
    await act(async () => {});
    expect(screen.getByText('Requiere atención')).toBeTruthy();
    expect(screen.getByText('La comida se registra desde Compra (botón +).')).toBeTruthy();
  });

  it('shows "Enviando" while one is being sent', async () => {
    await enqueue(op('a'));
    await updateOp('a', { status: 'sending' });
    renderCard();
    await act(async () => {});
    expect(screen.getByText('Enviando')).toBeTruthy();
  });

  it('only shows the kinds it was asked for, and only the signed-in user\'s', async () => {
    await enqueue(op('a'));
    await enqueue(op('b', { kind: 'household-expense' }));
    await enqueue(op('c', { userId: 'someone-else' }));
    renderCard(['transaction']);
    await act(async () => {});
    expect(screen.getByText('Mov a')).toBeTruthy();
    expect(screen.queryByText('Mov b')).toBeNull();
    expect(screen.queryByText('Mov c')).toBeNull();
  });
});
