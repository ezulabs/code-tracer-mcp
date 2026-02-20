import { apiPost } from '../../../src/lib/api-client';
import type { User, AuthToken } from '../../../src/types/models';

interface AuthState {
  user: User | null;
  token: AuthToken | null;
  isLoading: boolean;
  error: string | null;
}

let authState: AuthState = {
  user: null,
  token: null,
  isLoading: false,
  error: null,
};

export function useAuth() {
  const login = async (email: string, password: string): Promise<void> => {
    authState = { ...authState, isLoading: true, error: null };
    try {
      const result = await apiPost<{ user: User; token: AuthToken }>(
        '/api/auth/login',
        { email, password },
      );
      authState = { user: result.user, token: result.token, isLoading: false, error: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Login failed';
      authState = { ...authState, isLoading: false, error: message };
      throw error;
    }
  };

  const register = async (email: string, password: string, name: string): Promise<void> => {
    authState = { ...authState, isLoading: true, error: null };
    try {
      const result = await apiPost<{ user: User; token: AuthToken }>(
        '/api/auth/register',
        { email, password, name },
      );
      authState = { user: result.user, token: result.token, isLoading: false, error: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Registration failed';
      authState = { ...authState, isLoading: false, error: message };
      throw error;
    }
  };

  const logout = (): void => {
    authState = { user: null, token: null, isLoading: false, error: null };
    if (typeof window !== 'undefined') {
      localStorage.removeItem('access_token');
    }
  };

  return {
    user: authState.user,
    isLoading: authState.isLoading,
    error: authState.error,
    isAuthenticated: !!authState.token,
    login,
    register,
    logout,
  };
}
