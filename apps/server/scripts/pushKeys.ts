/**
 * D53 — makes the server's Web Push key pair (VAPID) for browsers' push notifications.
 *   pnpm --filter @l400/server push:keys
 * Put both lines in the game server's settings (secrets). Keep the private key secret;
 * the public one is given to browsers. Changing them later means every browser has to
 * turn notifications on again.
 */
import { newWebPushKeys } from '../src/push/PushService';

const { publicKey, privateKey } = newWebPushKeys();
console.log(`WEB_PUSH_PUBLIC_KEY=${publicKey}`);
console.log(`WEB_PUSH_PRIVATE_KEY=${privateKey}`);
console.log('WEB_PUSH_CONTACT=mailto:you@example.com   # where the push services can reach you');
