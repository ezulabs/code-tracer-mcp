import { AuthService } from '../../../../src/services/auth-service';

const authService = new AuthService();

export async function POST(request: Request) {
  try {
    const { email, password, name } = await request.json();
    const result = await authService.register(email, password, name);
    return Response.json(result, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Registration failed';
    return Response.json({ code: 'REGISTER_ERROR', message }, { status: 400 });
  }
}
