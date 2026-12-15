import { useApp } from '@l400/client/net';
import { Redirect } from 'expo-router';
import { Profile } from '../src/screens/Profile';

/** My own profile (also before I have a username, e.g. as a guest). */
export default function MeRoute() {
  const signedIn = useApp((s) => !!s.session);
  if (!signedIn) return <Redirect href="/" />;
  return <Profile own />;
}
