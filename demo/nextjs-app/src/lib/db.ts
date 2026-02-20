import type { User, Post, Comment } from '../types/models';

// In-memory mock database for the demo.
// In a real app this would be Prisma, Drizzle, etc.

const users: Map<string, User> = new Map([
  ['user-1', { id: 'user-1', email: 'alice@example.com', name: 'Alice Chen', role: 'admin', createdAt: '2025-01-15T10:00:00Z' }],
  ['user-2', { id: 'user-2', email: 'bob@example.com', name: 'Bob Smith', role: 'member', createdAt: '2025-02-01T08:30:00Z' }],
  ['user-3', { id: 'user-3', email: 'carol@example.com', name: 'Carol Davis', role: 'member', createdAt: '2025-03-10T14:20:00Z' }],
]);

const posts: Map<string, Post> = new Map([
  ['post-1', { id: 'post-1', title: 'Getting Started with Next.js', body: 'Next.js is a React framework...', authorId: 'user-1', status: 'published', tags: ['nextjs', 'react'], createdAt: '2025-04-01T12:00:00Z', updatedAt: '2025-04-01T12:00:00Z' }],
  ['post-2', { id: 'post-2', title: 'TypeScript Best Practices', body: 'Here are some tips for writing better TypeScript...', authorId: 'user-1', status: 'published', tags: ['typescript'], createdAt: '2025-04-10T09:00:00Z', updatedAt: '2025-04-15T11:30:00Z' }],
  ['post-3', { id: 'post-3', title: 'Draft: MCP Servers', body: 'Work in progress...', authorId: 'user-2', status: 'draft', tags: ['mcp', 'ai'], createdAt: '2025-05-01T16:00:00Z', updatedAt: '2025-05-01T16:00:00Z' }],
]);

const comments: Map<string, Comment> = new Map([
  ['comment-1', { id: 'comment-1', postId: 'post-1', authorId: 'user-2', body: 'Great article!', createdAt: '2025-04-02T08:00:00Z' }],
  ['comment-2', { id: 'comment-2', postId: 'post-1', authorId: 'user-3', body: 'Very helpful, thanks.', createdAt: '2025-04-03T14:15:00Z' }],
  ['comment-3', { id: 'comment-3', postId: 'post-2', authorId: 'user-3', body: 'I learned a lot from this.', createdAt: '2025-04-12T10:45:00Z' }],
]);

export const db = {
  users: {
    findAll: (): User[] => Array.from(users.values()),
    findById: (id: string): User | undefined => users.get(id),
    findByEmail: (email: string): User | undefined =>
      Array.from(users.values()).find(u => u.email === email),
    create: (data: Omit<User, 'id' | 'createdAt'>): User => {
      const user: User = { ...data, id: `user-${Date.now()}`, createdAt: new Date().toISOString() };
      users.set(user.id, user);
      return user;
    },
    update: (id: string, data: Partial<User>): User | undefined => {
      const user = users.get(id);
      if (!user) return undefined;
      const updated = { ...user, ...data };
      users.set(id, updated);
      return updated;
    },
    delete: (id: string): boolean => users.delete(id),
  },

  posts: {
    findAll: (filters?: { status?: string; authorId?: string }): Post[] => {
      let result = Array.from(posts.values());
      if (filters?.status) result = result.filter(p => p.status === filters.status);
      if (filters?.authorId) result = result.filter(p => p.authorId === filters.authorId);
      return result;
    },
    findById: (id: string): Post | undefined => posts.get(id),
    create: (data: Omit<Post, 'id' | 'createdAt' | 'updatedAt'>): Post => {
      const now = new Date().toISOString();
      const post: Post = { ...data, id: `post-${Date.now()}`, createdAt: now, updatedAt: now };
      posts.set(post.id, post);
      return post;
    },
    update: (id: string, data: Partial<Post>): Post | undefined => {
      const post = posts.get(id);
      if (!post) return undefined;
      const updated = { ...post, ...data, updatedAt: new Date().toISOString() };
      posts.set(id, updated);
      return updated;
    },
    delete: (id: string): boolean => posts.delete(id),
  },

  comments: {
    findByPostId: (postId: string): Comment[] =>
      Array.from(comments.values()).filter(c => c.postId === postId),
    create: (data: Omit<Comment, 'id' | 'createdAt'>): Comment => {
      const comment: Comment = { ...data, id: `comment-${Date.now()}`, createdAt: new Date().toISOString() };
      comments.set(comment.id, comment);
      return comment;
    },
    delete: (id: string): boolean => comments.delete(id),
  },
};
