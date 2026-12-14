import { router } from 'expo-router';

/** Back to the home screen, closing the room screens above it. */
export function goHome(): void {
  router.dismissTo('/');
}
