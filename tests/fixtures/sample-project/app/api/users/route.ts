import { AuthService } from '../../../src/services/auth-service';

const authService = new AuthService();

export async function GET() {
  return Response.json({ users: [] });
}

export async function POST(request: Request) {
  const body = await request.json();
  const user = await authService.login(body.email, body.password);
  return Response.json(user);
}
