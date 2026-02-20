import { AuthService } from '../../../../src/services/auth-service';

const authService = new AuthService();

export async function POST(request: Request) {
  try {
    const { email, password } = await request.json();
    const result = await authService.login(email, password);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Login failed';
    return Response.json({ code: 'AUTH_ERROR', message }, { status: 401 });
  }
}
