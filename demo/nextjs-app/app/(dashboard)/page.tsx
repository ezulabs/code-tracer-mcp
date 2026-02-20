import { LoginForm } from './components/LoginForm';
import { UserProfile } from './components/UserProfile';
import { PostList } from './components/PostList';
import { CreatePostForm } from './components/CreatePostForm';
import { UserList } from './components/UserList';

export default function DashboardPage() {
  return (
    <main>
      <h1>Task Manager Dashboard</h1>

      <section>
        <LoginForm />
        <UserProfile />
      </section>

      <section>
        <CreatePostForm />
        <PostList status="published" />
      </section>

      <section>
        <UserList />
      </section>
    </main>
  );
}
