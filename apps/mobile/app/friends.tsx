import { useApp } from '@l400/client/net';
import { Redirect } from 'expo-router';
import { Friends } from '../src/screens/Friends';

export default function FriendsRoute() {
  const signedIn = useApp((s) => !!s.session);
  if (!signedIn) return <Redirect href="/" />;
  return <Friends />;
}
