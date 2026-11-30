import '@fontsource/cairo/400.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/900.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { sound } from './audio/SoundEngine';
import { detectLang, initI18n } from './i18n';
import { client } from './net/client';
import { hydrate, useApp } from './net/store';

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

if (useApp.getState().session) client.connect();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
