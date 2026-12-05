import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { User, LoginDto, AuthResponse } from '../types';
import apiClient, { registerUnauthorizedHandler } from '../services/apiClient';
import { clearReadCache } from '../offline/readCache';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: LoginDto) => Promise<void>;
  logout: () => Promise<void>;
  /** Re-reads the current user (country, modules) from the API and stores it. */
  refreshUser: () => Promise<void>;
  /** Saves the residence country (ISO-2) and refreshes the user. */
  updateCountry: (country: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const refreshUser = useCallback(async () => {
    const res = await apiClient.get<User>('/auth/profile');
    const { country, modules } = res.data;
    const merged = {
      ...(userRef.current ?? res.data),
      ...(country !== undefined && { country }),
      ...(modules !== undefined && { modules }),
    } as User;
    userRef.current = merged;
    setUser(merged);
    await AsyncStorage.setItem('user', JSON.stringify(merged));
  }, []);

  // Al montar: restaurar sesión desde AsyncStorage
  useEffect(() => {
    const restore = async () => {
      try {
        const [savedToken, savedUser] = await AsyncStorage.multiGet(['token', 'user']);
        const t = savedToken[1];
        const u = savedUser[1];
        if (t && u) {
          setToken(t);
          const stored = JSON.parse(u) as User;
          userRef.current = stored;
          setUser(stored);
          // Pick up country/modules changes made since the last login (best effort).
          refreshUser().catch(() => undefined);
        }
      } catch {
        // Sesión corrupta — ignorar y solicitar login
      } finally {
        setIsLoading(false);
      }
    };
    restore();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    await AsyncStorage.multiRemove(['token', 'user']);
    await clearReadCache();
    queryClient.clear();
    setToken(null);
    setUser(null);
  }, [queryClient]);

  // Registrar el callback de 401 para el interceptor de axios
  useEffect(() => {
    registerUnauthorizedHandler(logout);
  }, [logout]);

  const login = useCallback(async (credentials: LoginDto) => {
    const res = await apiClient.post<AuthResponse>('/auth/login', credentials);
    const { access_token, user: userData } = res.data;
    await AsyncStorage.multiSet([
      ['token', access_token],
      ['user', JSON.stringify(userData)],
    ]);
    // Query keys carry no user id: drop any previous user's cached data.
    queryClient.clear();
    setToken(access_token);
    setUser(userData);
  }, [queryClient]);

  const updateCountry = useCallback(async (country: string) => {
    if (!user) return;
    await apiClient.patch('/auth/profile', { country });
    await refreshUser();
  }, [user, refreshUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token,
        isLoading,
        login,
        logout,
        refreshUser,
        updateCountry,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  }
  return ctx;
}
