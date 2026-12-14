import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { clientConfig } from '../config';
import { ar } from './ar';
import { en } from './en';

export type Lang = 'en' | 'ar';

/** Arabic devices start in Arabic, all others in English. `locale` defaults to the browser's language. */
export function detectLang(locale?: string): Lang {
  const tag = locale ?? (typeof navigator !== 'undefined' ? navigator.language : undefined) ?? 'en';
  return tag.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

export function initI18n(lang: Lang): typeof i18n {
  void i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, ar: { translation: ar } },
    lng: lang,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  clientConfig().onLangApplied(lang);
  return i18n;
}

/** Arabic is right-to-left; numbers stay Western (Lebanese usage). Each app applies the direction (D46). */
export async function setLang(lang: Lang): Promise<void> {
  await i18n.changeLanguage(lang);
  clientConfig().onLangApplied(lang);
}
