import { isGuest, useApp } from '@l400/client/net';
import { Redirect } from 'expo-router';
import { accountsEnabled } from '../src/net/auth';
import { Welcome } from '../src/screens/Welcome';

/** A guest creates an account (D30): their progress moves to it. Signed-in players go home. */
export default function AccountRoute() {
  const session = useApp((s) => s.session);
  if (!accountsEnabled || (session && !isGuest(session))) return <Redirect href="/" />;
  return <Welcome upgrade={!!session} />;
}
