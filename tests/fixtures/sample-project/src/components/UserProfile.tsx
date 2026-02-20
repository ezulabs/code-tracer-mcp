import { formatName } from '../utils/format';

interface Props {
  firstName: string;
  lastName: string;
}

export function UserProfile({ firstName, lastName }: Props) {
  return <div>{formatName(firstName, lastName)}</div>;
}
