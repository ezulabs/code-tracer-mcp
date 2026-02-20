import { formatRelativeTime, truncate } from '../../../src/utils/format';
import { CommentSection } from './CommentSection';
import type { Post } from '../../../src/types/models';

interface PostCardProps {
  post: Post;
  onDelete?: (id: string) => void;
}

export function PostCard({ post, onDelete }: PostCardProps) {
  return (
    <article className="post-card">
      <header>
        <h3>{post.title}</h3>
        <time>{formatRelativeTime(post.createdAt)}</time>
        <span className={`status status-${post.status}`}>{post.status}</span>
      </header>
      <p>{truncate(post.body, 200)}</p>
      <div className="tags">
        {post.tags.map(tag => (
          <span key={tag} className="tag">{tag}</span>
        ))}
      </div>
      <CommentSection postId={post.id} />
      {onDelete && (
        <button onClick={() => onDelete(post.id)} className="delete-btn">
          Delete
        </button>
      )}
    </article>
  );
}
