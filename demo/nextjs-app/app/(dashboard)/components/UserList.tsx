import { useUsers } from '../hooks/useUsers';
import { UserProfile } from './UserProfile';
import type { User } from '../../../src/types/models';

interface UserListProps {
  initialUsers?: User[];
}

export function UserList({ initialUsers }: UserListProps) {
  const { fetchUsers, deleteUser } = useUsers();

  const handleRefresh = async () => {
    const result = await fetchUsers();
    console.log('Users:', result.data.length);
  };

  const handleDelete = async (id: string) => {
    if (confirm('Delete this user?')) {
      await deleteUser(id);
    }
  };

  const users = initialUsers || [];

  return (
    <div className="user-list">
      <h2>Users</h2>
      <button onClick={handleRefresh}>Refresh</button>
      {users.map(user => (
        <div key={user.id} className="user-list-item">
          <UserProfile user={user} />
          <button onClick={() => handleDelete(user.id)}>Remove</button>
        </div>
      ))}
    </div>
  );
}
