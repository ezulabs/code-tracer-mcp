import { db } from '../lib/db';
import { slugify } from '../utils/format';
import { sanitizeHtml } from '../utils/validation';
import { validatePostTitle } from '../utils/validation';
import type { Post, PaginatedResponse } from '../types/models';

export class PostService {
  getAll(filters?: { status?: string; authorId?: string }): Post[] {
    return db.posts.findAll(filters);
  }

  getPaginated(page: number, pageSize: number, filters?: { status?: string }): PaginatedResponse<Post> {
    const all = db.posts.findAll(filters);
    const start = (page - 1) * pageSize;
    return {
      data: all.slice(start, start + pageSize),
      total: all.length,
      page,
      pageSize,
    };
  }

  getById(id: string): Post | undefined {
    return db.posts.findById(id);
  }

  create(data: { title: string; body: string; authorId: string; tags?: string[] }): Post {
    if (!validatePostTitle(data.title)) {
      throw new Error('Post title must be between 3 and 200 characters');
    }

    return db.posts.create({
      title: sanitizeHtml(data.title),
      body: sanitizeHtml(data.body),
      authorId: data.authorId,
      status: 'draft',
      tags: data.tags ?? [],
    });
  }

  update(id: string, data: Partial<Pick<Post, 'title' | 'body' | 'status' | 'tags'>>): Post | undefined {
    if (data.title && !validatePostTitle(data.title)) {
      throw new Error('Post title must be between 3 and 200 characters');
    }
    return db.posts.update(id, data);
  }

  publish(id: string): Post | undefined {
    return db.posts.update(id, { status: 'published' });
  }

  archive(id: string): Post | undefined {
    return db.posts.update(id, { status: 'archived' });
  }

  delete(id: string): boolean {
    return db.posts.delete(id);
  }

  getSlug(post: Post): string {
    return slugify(post.title);
  }

  getWithAuthor(id: string): { post: Post; author: { name: string } } | undefined {
    const post = db.posts.findById(id);
    if (!post) return undefined;
    const author = db.users.findById(post.authorId);
    return { post, author: { name: author?.name ?? 'Unknown' } };
  }
}
