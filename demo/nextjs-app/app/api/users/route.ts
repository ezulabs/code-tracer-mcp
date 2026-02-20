import { UserService } from '../../../src/services/user-service';

const userService = new UserService();

export async function GET() {
  const users = userService.getAll();
  return Response.json({ data: users });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const user = userService.update(body.id, body);
    if (!user) {
      return Response.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
    }
    return Response.json(user);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update user';
    return Response.json({ code: 'UPDATE_ERROR', message }, { status: 400 });
  }
}
