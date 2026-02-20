import { useAuth } from '../hooks/useAuth';
import { formatDate } from '../../../src/utils/format';
import type { User } from '../../../src/types/models';

interface UserProfileProps {
  user?: User;
}

export function UserProfile({ user: propUser }: UserProfileProps) {
  const { user: authUser, logout, isAuthenticated } = useAuth();
  const user = propUser || authUser;

  if (!user) {
    return <div className="profile-empty">No user logged in</div>;
  }

  return (
    <div className="user-profile">
      <h3>{user.name}</h3>
      <p>{user.email}</p>
      <p>Role: {user.role}</p>
      <p>Member since: {formatDate(user.createdAt)}</p>
      {isAuthenticated && (
        <button onClick={logout}>Logout</button>
      )}
    </div>
  );
}
