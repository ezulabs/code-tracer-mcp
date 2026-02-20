import { db } from '../lib/db';
import { sanitizeHtml } from '../utils/validation';
import type { Comment } from '../types/models';

export class CommentService {
  getByPostId(postId: string): Comment[] {
    return db.comments.findByPostId(postId);
  }

  create(data: { postId: string; authorId: string; body: string }): Comment {
    // Verify the post exists
    const post = db.posts.findById(data.postId);
    if (!post) {
      throw new Error(`Post ${data.postId} not found`);
    }

    return db.comments.create({
      postId: data.postId,
      authorId: data.authorId,
      body: sanitizeHtml(data.body),
    });
  }

  delete(id: string): boolean {
    return db.comments.delete(id);
  }

  getWithAuthor(postId: string): Array<Comment & { authorName: string }> {
    const comments = db.comments.findByPostId(postId);
    return comments.map(comment => {
      const author = db.users.findById(comment.authorId);
      return { ...comment, authorName: author?.name ?? 'Unknown' };
    });
  }
}
