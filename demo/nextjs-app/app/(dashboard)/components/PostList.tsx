import { usePosts } from '../hooks/usePosts';
import { PostCard } from './PostCard';
import type { Post } from '../../../src/types/models';

interface PostListProps {
  initialPosts?: Post[];
  status?: string;
}

export function PostList({ initialPosts, status }: PostListProps) {
  const { fetchPosts, deletePost } = usePosts();

  const handleLoadMore = async () => {
    const result = await fetchPosts(2, status);
    console.log('Loaded more:', result.data.length);
  };

  const handleDelete = async (id: string) => {
    if (confirm('Are you sure?')) {
      await deletePost(id);
    }
  };

  const posts = initialPosts || [];

  return (
    <div className="post-list">
      <h2>Posts {status && `(${status})`}</h2>
      {posts.length === 0 ? (
        <p>No posts found.</p>
      ) : (
        posts.map(post => (
          <PostCard key={post.id} post={post} onDelete={handleDelete} />
        ))
      )}
      <button onClick={handleLoadMore}>Load More</button>
    </div>
  );
}
