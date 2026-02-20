import { usePosts } from '../hooks/usePosts';
import { useAuth } from '../hooks/useAuth';
import { validatePostTitle } from '../../../src/utils/validation';

export function CreatePostForm() {
  const { createPost } = usePosts();
  const { user } = useAuth();

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) {
      alert('You must be logged in to create a post');
      return;
    }

    const formData = new FormData(e.currentTarget);
    const title = formData.get('title') as string;
    const body = formData.get('body') as string;
    const tagsRaw = formData.get('tags') as string;

    if (!validatePostTitle(title)) {
      alert('Title must be between 3 and 200 characters');
      return;
    }

    const tags = tagsRaw ? tagsRaw.split(',').map(t => t.trim()) : [];

    const post = await createPost({ title, body, authorId: user.id, tags });
    console.log('Created post:', post.id);
  };

  return (
    <form onSubmit={handleSubmit} className="create-post-form">
      <h2>Create Post</h2>
      <input name="title" placeholder="Post title" required />
      <textarea name="body" placeholder="Write your post..." required />
      <input name="tags" placeholder="Tags (comma-separated)" />
      <button type="submit">Create</button>
    </form>
  );
}
