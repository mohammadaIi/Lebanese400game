import { useApp } from '@l400/client/net';
import { ChooseUsername } from '../src/screens/Account';
import { Home } from '../src/screens/Home';
import { Welcome } from '../src/screens/Welcome';

export default function Index() {
  const session = useApp((s) => s.session);
  if (!session) return <Welcome />;
  if (session.needsUsername) return <ChooseUsername />;
  return <Home />;
}
