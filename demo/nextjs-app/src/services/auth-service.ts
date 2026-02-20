import { db } from '../lib/db';
import { validateEmail, validatePassword } from '../utils/validation';
import type { User, AuthToken } from '../types/models';

export class AuthService {
  async login(email: string, password: string): Promise<{ user: User; token: AuthToken }> {
    if (!validateEmail(email)) {
      throw new Error('Invalid email format');
    }

    const user = db.users.findByEmail(email);
    if (!user) {
      throw new Error('Invalid credentials');
    }

    // In a real app, verify password hash here
    const token = this.generateToken(user);
    return { user, token };
  }

  async register(email: string, password: string, name: string): Promise<{ user: User; token: AuthToken }> {
    if (!validateEmail(email)) {
      throw new Error('Invalid email format');
    }

    const { valid, errors } = validatePassword(password);
    if (!valid) {
      throw new Error(`Password validation failed: ${errors.join(', ')}`);
    }

    const existing = db.users.findByEmail(email);
    if (existing) {
      throw new Error('Email already registered');
    }

    const user = db.users.create({ email, name, role: 'member' });
    const token = this.generateToken(user);
    return { user, token };
  }

  async refreshToken(refreshToken: string): Promise<AuthToken> {
    // In a real app, verify the refresh token
    if (!refreshToken) throw new Error('Invalid refresh token');
    return {
      accessToken: `access-${Date.now()}`,
      refreshToken: `refresh-${Date.now()}`,
      expiresAt: Date.now() + 3600000,
    };
  }

  private generateToken(user: User): AuthToken {
    return {
      accessToken: `access-${user.id}-${Date.now()}`,
      refreshToken: `refresh-${user.id}-${Date.now()}`,
      expiresAt: Date.now() + 3600000,
    };
  }
}
