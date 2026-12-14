import { useLocalSearchParams } from 'expo-router';
import { Join } from '../../src/screens/Join';

export default function WatchRoute() {
  const { code = '' } = useLocalSearchParams<{ code: string }>();
  return <Join code={code} watch />;
}
