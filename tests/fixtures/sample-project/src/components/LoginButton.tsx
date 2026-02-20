import { useAuth } from '../hooks/useAuth';
import { UserProfile } from './UserProfile';

export function LoginButton() {
  const { login } = useAuth();

  async function handleClick() {
    await login('user@example.com', 'password');
  }

  return (
    <div>
      <UserProfile firstName="John" lastName="Doe" />
      <button onClick={handleClick}>Login</button>
    </div>
  );
}
