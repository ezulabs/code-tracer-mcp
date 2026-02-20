import { apiPost } from '../lib/api-client';

export function useAuth() {
  async function login(email: string, password: string) {
    return apiPost('/api/auth/login', { email, password });
  }

  async function logout() {
    return apiPost('/api/auth/logout', {});
  }

  return { login, logout };
}
