import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CountryDialog from '../CountryDialog';
import { useAuthStore } from '../../../store/auth.store';
import { authAPI } from '../../../services/api';

jest.mock('../../../services/api', () => ({
  
  authAPI: { profile: jest.fn(), logoutAll: jest.fn(), updateProfile: jest.fn() },
}));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn() } }));

const base = { id: '1', name: 'U', email: 'u@x.com', roles: [] };
const setUser = (extra: object) =>
  useAuthStore.setState({ user: { ...base, ...extra } as any, token: 't', isAuthenticated: true });

describe('CountryDialog', () => {
  beforeEach(() => { sessionStorage.clear(); jest.clearAllMocks(); });

  it('does not show when country is undefined or set', () => {
    setUser({});
    const { unmount } = render(<CountryDialog />);
    expect(screen.queryByText('¿Dónde resides?')).not.toBeInTheDocument();
    unmount();
    setUser({ country: 'CU' });
    render(<CountryDialog />);
    expect(screen.queryByText('¿Dónde resides?')).not.toBeInTheDocument();
  });

  it('shows when country is null and "Más tarde" dismisses for the session', async () => {
    setUser({ country: null });
    render(<CountryDialog />);
    expect(await screen.findByText('¿Dónde resides?')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Más tarde'));
    await waitFor(() => expect(screen.queryByText('¿Dónde resides?')).not.toBeInTheDocument());
    expect(authAPI.updateProfile).not.toHaveBeenCalled();
  });

  it('saves the ISO-2 code and refreshes the user on Continuar', async () => {
    setUser({ country: null });
    (authAPI.updateProfile as jest.Mock).mockResolvedValue({});
    (authAPI.profile as jest.Mock).mockResolvedValue({ data: { ...base, country: 'CU', modules: ['dashboard'] } });
    render(<CountryDialog />);
    fireEvent.change(await screen.findByLabelText('País'), { target: { value: 'CU' } });
    fireEvent.click(screen.getByText('Continuar'));
    await waitFor(() => expect(authAPI.updateProfile).toHaveBeenCalledWith({ country: 'CU' }));
    await waitFor(() => expect(useAuthStore.getState().user?.modules).toEqual(['dashboard']));
  });

  it('"Otro país" dismisses without saving', async () => {
    setUser({ country: null });
    render(<CountryDialog />);
    fireEvent.change(await screen.findByLabelText('País'), { target: { value: 'OTHER' } });
    fireEvent.click(screen.getByText('Continuar'));
    await waitFor(() => expect(screen.queryByText('¿Dónde resides?')).not.toBeInTheDocument());
    expect(authAPI.updateProfile).not.toHaveBeenCalled();
  });
});
