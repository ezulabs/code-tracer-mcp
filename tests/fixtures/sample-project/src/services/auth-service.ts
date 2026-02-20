import { formatName } from '../utils/format';

export interface User {
  id: string;
  name: string;
  email: string;
}

export class AuthService {
  async login(email: string, password: string): Promise<User> {
    // Simulated login
    return { id: '1', name: formatName('John', 'Doe'), email };
  }

  async logout(): Promise<void> {
    // Simulated logout
  }
}
