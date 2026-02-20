import { CommentService } from '../../../../../src/services/comment-service';

const commentService = new CommentService();

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const comments = commentService.getWithAuthor(id);
  return Response.json({ data: comments });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const body = await request.json();
    const comment = commentService.create({
      postId: id,
      authorId: body.authorId,
      body: body.body,
    });
    return Response.json(comment, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create comment';
    return Response.json({ code: 'CREATE_ERROR', message }, { status: 400 });
  }
}
