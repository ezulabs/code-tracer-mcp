import { db } from '../lib/db';
import { formatDate } from '../utils/format';
import type { User } from '../types/models';

export class UserService {
  getAll(): User[] {
    return db.users.findAll();
  }

  getById(id: string): User | undefined {
    return db.users.findById(id);
  }

  getByEmail(email: string): User | undefined {
    return db.users.findByEmail(email);
  }

  update(id: string, data: Partial<Pick<User, 'name' | 'email' | 'role'>>): User | undefined {
    return db.users.update(id, data);
  }

  delete(id: string): boolean {
    return db.users.delete(id);
  }

  formatUserForDisplay(user: User): { name: string; email: string; memberSince: string } {
    return {
      name: user.name,
      email: user.email,
      memberSince: formatDate(user.createdAt),
    };
  }
}
