import { authAPI } from '../services/api';
import { useAuthStore } from '../store/auth.store';

/** Countries the app can set (ISO-2). "Otro país" is handled by the callers: it saves nothing. */
export const COUNTRY_OPTIONS = [
  { code: 'CU', label: 'Cuba' },
  { code: 'ES', label: 'España' },
  { code: 'US', label: 'Estados Unidos' },
  { code: 'MX', label: 'México' },
];

export const OTHER_COUNTRY = 'OTHER';

/** Saves the residence country and refreshes the stored user so the menu follows the new edition. */
export async function saveCountry(country: string): Promise<void> {
  const { user, token, setAuth } = useAuthStore.getState();
  if (!user || !token) return;
  await authAPI.updateProfile({ country });
  const { data } = await authAPI.profile();
  setAuth({ ...user, ...data, country: data?.country ?? country }, token);
}
