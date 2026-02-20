import { AuthService } from '../../../../src/services/auth-service';

const authService = new AuthService();

export async function POST(request: Request) {
  const { email, password } = await request.json();
  const user = await authService.login(email, password);
  return Response.json({ user, token: 'fake-jwt' });
}
