import { router } from 'expo-router';

/** Back to the home screen, closing the room screens above it. */
export function goHome(): void {
  router.dismissTo('/');
}

/** A page's back button: the screen before, or home when the page was opened from a link. */
export function goBack(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
