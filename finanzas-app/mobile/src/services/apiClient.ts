import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';
import { getConnectivity, isNetworkError, markOffline, markOnline } from '../offline/connectivity';
import { canServeCachedResponse } from '../offline/cacheFreshness';
import { clearReadCache, loadRead, saveRead } from '../offline/readCache';
import type { CachedRead } from '../offline/readCache';
import { clearServedCache, recordServedFromCache } from '../offline/servedCache';

// Callback registrado por AuthContext para manejar sesión expirada
// sin crear una dependencia circular.
let _onUnauthorized: (() => void) | null = null;

export function registerUnauthorizedHandler(cb: () => void): void {
  _onUnauthorized = cb;
}

const FROM_CACHE_HEADER = 'x-served-from-cache';
const OFFLINE_TIMEOUT_MS = 5000;

/** Only plain reads are saved and replayed: never writes, and never authentication calls. */
function isCacheable(config: InternalAxiosRequestConfig): boolean {
  return (config.method ?? 'get').toLowerCase() === 'get' && !(config.url ?? '').startsWith('/auth');
}

/** A cached answer is only served when its saved copy is safe for today (S12); its saved time feeds the banner. */
function usableCachedRead(config: InternalAxiosRequestConfig, hit: CachedRead): boolean {
  return canServeCachedResponse(config.url, hit.at);
}

function servedFromCache(config: InternalAxiosRequestConfig, hit: CachedRead) {
  recordServedFromCache(hit.at);
  return { data: hit.data, status: 200, statusText: 'OK (saved)', headers: { [FROM_CACHE_HEADER]: '1' }, config, request: {} };
}

const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

// Interceptor de request: adjunta el JWT desde AsyncStorage
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    const token = await AsyncStorage.getItem('token');
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // Known offline: answer reads from what was saved, and fail fast when nothing was.
    if (isCacheable(config) && !getConnectivity().online) {
      const hit = await loadRead(apiClient.getUri(config));
      if (hit && usableCachedRead(config, hit)) config.adapter = async (cfg) => servedFromCache(cfg, hit);
      else config.timeout = Math.min(config.timeout ?? OFFLINE_TIMEOUT_MS, OFFLINE_TIMEOUT_MS);
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// Interceptor de response: maneja 401 y limpia sesión
// Solo dispara logout si HAY un token guardado (no durante el intento de login)
apiClient.interceptors.response.use(
  (response) => {
    if (!response.headers?.[FROM_CACHE_HEADER]) {
      markOnline();
      if (isCacheable(response.config)) {
        // Fresh server data replaced any saved copy on screen: the saved-on notice is no longer needed.
        clearServedCache();
        void saveRead(apiClient.getUri(response.config), response.data);
      }
    }
    return response;
  },
  async (error) => {
    if (isNetworkError(error)) {
      markOffline();
      // A read that cannot reach the server falls back to the last saved answer, so screens keep working.
      if (error.config && isCacheable(error.config)) {
        const hit = await loadRead(apiClient.getUri(error.config));
        if (hit && usableCachedRead(error.config, hit)) return servedFromCache(error.config, hit);
      }
    }
    if (error.response?.status === 401) {
      const token = await AsyncStorage.getItem('token');
      if (token) {
        await AsyncStorage.multiRemove(['token', 'user']);
        await clearReadCache();
        clearServedCache();
        _onUnauthorized?.();
      }
    }
    return Promise.reject(error);
  },
);

export default apiClient;
