/**
 * Security: installs a global fetch wrapper so every request to our own
 * backend (/api/*) automatically carries the admin token obtained at login.
 * This lets every existing `fetch('/api/...')` call across the app stay
 * exactly as it is written, while still being authenticated.
 */

export const TOKEN_STORAGE_KEY = 'bonsono_admin_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

let installed = false;

export function installAuthFetch(onUnauthorized: () => void) {
  if (installed) return;
  installed = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input.url);
    const isApiCall = url.startsWith('/api/') || url.includes('/api/');
    const isLoginCall = url.includes('/api/auth/login');

    if (isApiCall && !isLoginCall) {
      const token = getStoredToken();
      if (token) {
        const headers = new Headers(init.headers || {});
        headers.set('x-admin-token', token);
        init = { ...init, headers };
      }
    }

    const response = await originalFetch(input, init);

    if (isApiCall && !isLoginCall && response.status === 401) {
      clearStoredToken();
      onUnauthorized();
    }

    return response;
  };
}
