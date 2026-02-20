import { apiGet, apiPut, apiDelete } from '../../../src/lib/api-client';
import type { User } from '../../../src/types/models';

export function useUsers() {
  const fetchUsers = async (): Promise<{ data: User[] }> => {
    return apiGet<{ data: User[] }>('/api/users');
  };

  const fetchUser = async (id: string): Promise<User> => {
    return apiGet<User>(`/api/users/${id}`);
  };

  const updateUser = async (id: string, data: Partial<User>): Promise<User> => {
    return apiPut<User>(`/api/users/${id}`, data);
  };

  const deleteUser = async (id: string): Promise<void> => {
    await apiDelete(`/api/users/${id}`);
  };

  return { fetchUsers, fetchUser, updateUser, deleteUser };
}
