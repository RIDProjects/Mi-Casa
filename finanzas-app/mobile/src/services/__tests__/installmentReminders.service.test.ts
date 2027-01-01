import apiClient from '../apiClient';
import { installmentRemindersService } from '../installmentReminders.service';

jest.mock('../apiClient', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const api = apiClient as jest.Mocked<typeof apiClient>;

describe('installmentRemindersService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('getPending asks for the month and returns the list', async () => {
    api.get.mockResolvedValue({ data: [{ id: 'r1' }] });
    expect(await installmentRemindersService.getPending('2026-11')).toEqual([{ id: 'r1' }]);
    expect(api.get).toHaveBeenCalledWith('/installment-reminders/pending', { params: { month: '2026-11' } });
  });

  it('getPending falls back to an empty list on an unexpected body', async () => {
    api.get.mockResolvedValue({ data: null });
    expect(await installmentRemindersService.getPending('2026-11')).toEqual([]);
  });

  it('confirm posts to the confirm endpoint of the reminder', async () => {
    api.post.mockResolvedValue({ data: { id: 'r1', status: 'confirmed' } });
    expect(await installmentRemindersService.confirm('r1')).toEqual({ id: 'r1', status: 'confirmed' });
    expect(api.post).toHaveBeenCalledWith('/installment-reminders/r1/confirm');
  });

  it('dismiss posts to the dismiss endpoint of the reminder', async () => {
    api.post.mockResolvedValue({ data: { id: 'r1', status: 'dismissed' } });
    expect(await installmentRemindersService.dismiss('r1')).toEqual({ id: 'r1', status: 'dismissed' });
    expect(api.post).toHaveBeenCalledWith('/installment-reminders/r1/dismiss');
  });
});
