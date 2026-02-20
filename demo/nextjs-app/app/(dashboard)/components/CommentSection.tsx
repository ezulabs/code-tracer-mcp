import { usePosts } from '../hooks/usePosts';
import { useAuth } from '../hooks/useAuth';
import { formatRelativeTime } from '../../../src/utils/format';

interface CommentSectionProps {
  postId: string;
}

export function CommentSection({ postId }: CommentSectionProps) {
  const { fetchComments, addComment } = usePosts();
  const { user } = useAuth();

  const handleLoadComments = async () => {
    const result = await fetchComments(postId);
    console.log('Comments:', result.data);
  };

  const handleAddComment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    const formData = new FormData(e.currentTarget);
    const body = formData.get('comment') as string;
    await addComment(postId, body, user.id);
  };

  return (
    <div className="comment-section">
      <button onClick={handleLoadComments}>Show Comments</button>
      {user && (
        <form onSubmit={handleAddComment}>
          <textarea name="comment" placeholder="Add a comment..." required />
          <button type="submit">Post Comment</button>
        </form>
      )}
    </div>
  );
}
