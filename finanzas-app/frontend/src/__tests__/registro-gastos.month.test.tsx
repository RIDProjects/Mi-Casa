import React from 'react';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from 'react-query';
import RegistroGastosPage from '../pages/registro-gastos';
import { householdExpensesAPI } from '../services/api';

jest.mock('next/link', () => ({ __esModule: true, default: ({ children }: any) => <>{children}</> }));
jest.mock('../components/layout/Layout', () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
}));
jest.mock('react-hot-toast', () => {
  const t: any = jest.fn();
  t.success = jest.fn();
  t.error = jest.fn();
  return { __esModule: true, default: t };
});
jest.mock('../store/currency.store', () => ({
  useCurrencyStore: () => ({
    activeCurrencyCode: 'USD',
    rates: { USD: 1 },
    currencies: [{ currencyCode: 'USD', symbol: '$', isLocal: true }],
  }),
}));
jest.mock('../services/api', () => ({
  householdExpensesAPI: { getMonth: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
}));

const havanaMonth = (d: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Havana', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d).reduce((acc: any, p) => { acc[p.type] = p.value; return acc; }, {});
  return `${parts.year}-${parts.month}`;
};

const previousMonth = (monthStr: string): string => {
  const [y, m] = monthStr.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

const item = (over: any = {}) => ({
  id: 's1', fecha: '2026-11-05', descripcion: 'Gasto s1', categoria: 'Salidas',
  monto: 82, moneda: 'USD', montoLocal: 82, montoCUP: 82, lugar: '', ...over,
});

const month = (over: any = {}) => ({
  month: '2026-11', comprasMercado: [], totalCompras: 0, resumenCategoria: [], unconvertedItems: 0, monedaLocal: 'USD',
  monedas: [{ code: 'USD', symbol: '$' }],
  salidas: [item()], totalSalidas: 82, total: 82,
  outings: { items: [item()], total: 82, budget: 120, remaining: 38, exceeded: false },
  otros: { items: [], total: 0 },
  ...over,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><RegistroGastosPage /></QueryClientProvider>);
}

const fillAndSave = async (fecha: string) => {
  await userEvent.click(await screen.findByRole('button', { name: /nueva salida/i }));
  fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: fecha } });
  await userEvent.type(screen.getByLabelText('Descripción'), 'Cena');
  await userEvent.type(screen.getByLabelText('Monto'), '10');
  await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
};

describe('RegistroGastosPage month handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (householdExpensesAPI.getMonth as jest.Mock).mockResolvedValue({ data: month() });
    (householdExpensesAPI.create as jest.Mock).mockResolvedValue({ data: { id: 'n', budgetWarning: null } });
    (householdExpensesAPI.update as jest.Mock).mockResolvedValue({ data: { id: 's1', budgetWarning: null } });
  });

  it('sends the month derived from the chosen fecha, not the viewed month', async () => {
    renderPage();
    await screen.findByText('Gasto s1');
    await fillAndSave('2020-03-15');

    await waitFor(() => expect(householdExpensesAPI.create).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: '2020-03-15', mes: '2020-03' }),
    ));
  });

  it('defaults a new expense to a date inside the viewed past month', async () => {
    renderPage();
    await screen.findByText('Gasto s1');
    const viewedPrevious = previousMonth(havanaMonth());

    await userEvent.click(screen.getByRole('button', { name: /mes anterior/i }));
    await waitFor(() => expect(householdExpensesAPI.getMonth).toHaveBeenCalledWith(viewedPrevious));

    await userEvent.click(await screen.findByRole('button', { name: /nueva salida/i }));
    expect((screen.getByLabelText('Fecha') as HTMLInputElement).value).toMatch(new RegExp(`^${viewedPrevious}-\\d{2}$`));
  });

  it('keeps today as the default date when viewing the current month', async () => {
    renderPage();
    await screen.findByText('Gasto s1');

    await userEvent.click(await screen.findByRole('button', { name: /nueva salida/i }));
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Havana', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    expect(screen.getByLabelText('Fecha')).toHaveValue(parts);
  });

  it('shows an ISO timestamp fecha as a YYYY-MM-DD date input value when editing', async () => {
    const iso = item({ id: 's9', fecha: '2026-02-01T02:00:00.000Z', descripcion: 'Gasto ISO' });
    (householdExpensesAPI.getMonth as jest.Mock).mockResolvedValue({
      data: month({ salidas: [iso], outings: { items: [iso], total: 82, budget: null, remaining: null, exceeded: false } }),
    });
    renderPage();
    const salidas = await screen.findByRole('region', { name: 'Salidas' });
    await userEvent.click(within(salidas).getByRole('button', { name: 'Editar' }));

    expect(screen.getByLabelText('Fecha')).toHaveValue('2026-01-31');
  });
});
