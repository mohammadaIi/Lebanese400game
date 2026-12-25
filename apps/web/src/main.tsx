import '@fontsource/cairo/400.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/900.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { configureClient } from '@l400/client/config';
import { detectLang, initI18n, type Lang } from '@l400/client/i18n';
import { client, hydrate, push, useApp, wakeServer } from '@l400/client/net';
import { App } from './App';
import { sound } from './audio/SoundEngine';
import { E2E } from './flags';
import { setupTelegram } from './telegram';
import { webPush } from './push/webPush';

configureClient({
  serverUrl: (import.meta.env.VITE_SERVER_URL as string | undefined) ?? `${location.protocol}//${location.hostname}:8080`,
  testHooks: E2E,
  // Arabic is right-to-left; numbers stay Western (Lebanese usage).
  onLangApplied: (lang: Lang) => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  },
});

hydrate(detectLang());
initI18n(useApp.getState().settings.lang);

// Browsers only allow audio after a gesture.
window.addEventListener('pointerdown', () => sound.unlock(), { capture: true });
const applySound = () => {
  const s = useApp.getState().settings;
  sound.configure({ soundOn: s.soundOn, soundVolume: s.soundVolume, musicOn: s.musicOn, musicVolume: s.musicVolume });
};
applySound();
useApp.subscribe((s, prev) => {
  if (s.settings !== prev.settings) applySound();
});

// D53: push goes only where the game is not on screen; the browser's push, once switched on in Settings
setupTelegram(); // D61: inside Telegram (the bot's Play button)
void wakeServer(); // D61: the free server may be asleep (D59)
const onScreen = () => client.setOnScreen(document.visibilityState === 'visible');
onScreen();
document.addEventListener('visibilitychange', onScreen);
push.configure(webPush);

if (useApp.getState().session) client.connect();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
