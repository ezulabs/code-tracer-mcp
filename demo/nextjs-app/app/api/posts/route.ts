import { PostService } from '../../../src/services/post-service';

const postService = new PostService();

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') || '1');
  const pageSize = parseInt(searchParams.get('pageSize') || '10');
  const status = searchParams.get('status') || undefined;

  const result = postService.getPaginated(page, pageSize, { status });
  return Response.json(result);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const post = postService.create(body);
    return Response.json(post, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create post';
    return Response.json({ code: 'CREATE_ERROR', message }, { status: 400 });
  }
}
