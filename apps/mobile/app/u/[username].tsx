import { useLocalSearchParams } from 'expo-router';
import { Profile } from '../../src/screens/Profile';

export default function ProfileRoute() {
  const { username = '' } = useLocalSearchParams<{ username: string }>();
  return <Profile key={username} username={username} />;
}
