import { useApp } from '@l400/client/net';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { Room } from '../../src/screens/Room';

export default function RoomRoute() {
  const { code = '' } = useLocalSearchParams<{ code: string }>();
  const session = useApp((s) => s.session);
  if (!session) return <Redirect href="/" />;
  return <Room code={code.toUpperCase()} />;
}
