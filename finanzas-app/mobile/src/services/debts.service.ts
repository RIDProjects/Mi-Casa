import apiClient from './apiClient';
import { Debt, DebtsSummary, CreateDebtDto, DebtOffset } from '../types';

export const debtsService = {
  getAll: async (): Promise<Debt[]> => {
    const res = await apiClient.get<Debt[]>('/debts');
    return res.data;
  },

  getSummary: async (): Promise<DebtsSummary> => {
    const res = await apiClient.get<DebtsSummary>('/debts/summary');
    return res.data;
  },

  getOffset: async (): Promise<DebtOffset> => {
    const res = await apiClient.get<DebtOffset>('/debts/offset');
    return res.data;
  },

  create: async (data: CreateDebtDto): Promise<Debt> => {
    const res = await apiClient.post<Debt>('/debts', data);
    return res.data;
  },

  update: async (id: string, data: Partial<CreateDebtDto>): Promise<Debt> => {
    const res = await apiClient.put<Debt>(`/debts/${id}`, data);
    return res.data;
  },

  markAsPaid: async (id: string): Promise<Debt> => {
    const res = await apiClient.put<Debt>(`/debts/${id}`, { isPaid: true });
    return res.data;
  },

  /** Registers an abono: lowers what is owed and keeps the history. */
  addPayment: async (id: string, amount: number, paymentId?: string): Promise<{ debt: Debt }> => {
    const res = await apiClient.post<{ debt: Debt }>(`/debts/${id}/payments`, { amount, ...(paymentId ? { id: paymentId } : {}) });
    return res.data;
  },

  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/debts/${id}`);
  },
};
