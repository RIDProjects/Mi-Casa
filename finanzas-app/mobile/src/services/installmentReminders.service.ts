import apiClient from './apiClient';
import { InstallmentReminder } from '../types';

/** Monthly installment reminders (S13): due-day notice the user confirms with one tap. */
export const installmentRemindersService = {
  getPending: async (month: string): Promise<InstallmentReminder[]> => {
    const res = await apiClient.get<InstallmentReminder[]>('/installment-reminders/pending', {
      params: { month },
    });
    return Array.isArray(res.data) ? res.data : [];
  },

  /** "Lo pagué": registers the payment once for that obligation and month. */
  confirm: async (id: string): Promise<InstallmentReminder> => {
    const res = await apiClient.post<InstallmentReminder>('/installment-reminders/' + id + '/confirm');
    return res.data;
  },

  /** "No lo pagué": dismisses the reminder without changing the obligation. */
  dismiss: async (id: string): Promise<InstallmentReminder> => {
    const res = await apiClient.post<InstallmentReminder>('/installment-reminders/' + id + '/dismiss');
    return res.data;
  },
};
