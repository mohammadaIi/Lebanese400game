import { useApp } from '@l400/client/net';
import { Home } from '../src/screens/Home';
import { Welcome } from '../src/screens/Welcome';

export default function Index() {
  const session = useApp((s) => s.session);
  return session ? <Home /> : <Welcome />;
}
