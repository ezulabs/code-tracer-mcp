import { UserService } from '../../../../src/services/user-service';

const userService = new UserService();

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const user = userService.getById(id);
  if (!user) {
    return Response.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
  }
  const display = userService.formatUserForDisplay(user);
  return Response.json({ ...user, display });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await request.json();
  const user = userService.update(id, body);
  if (!user) {
    return Response.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
  }
  return Response.json(user);
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const deleted = userService.delete(id);
  if (!deleted) {
    return Response.json({ code: 'NOT_FOUND', message: 'User not found' }, { status: 404 });
  }
  return Response.json({ success: true });
}
