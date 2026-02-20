import { apiGet, apiPost, apiDelete } from '../../../src/lib/api-client';
import type { Post, PaginatedResponse } from '../../../src/types/models';

export function usePosts() {
  const fetchPosts = async (page = 1, status?: string): Promise<PaginatedResponse<Post>> => {
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set('status', status);
    return apiGet<PaginatedResponse<Post>>(`/api/posts?${params}`);
  };

  const createPost = async (data: { title: string; body: string; authorId: string; tags?: string[] }): Promise<Post> => {
    return apiPost<Post>('/api/posts', data);
  };

  const deletePost = async (id: string): Promise<void> => {
    await apiDelete(`/api/posts/${id}`);
  };

  const fetchComments = async (postId: string) => {
    return apiGet<{ data: Array<{ id: string; body: string; authorName: string }> }>(
      `/api/posts/${postId}/comments`,
    );
  };

  const addComment = async (postId: string, body: string, authorId: string) => {
    return apiPost(`/api/posts/${postId}/comments`, { body, authorId });
  };

  return { fetchPosts, createPost, deletePost, fetchComments, addComment };
}
