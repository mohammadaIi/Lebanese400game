import { useTranslation } from 'react-i18next';
import { useWindowDimensions } from 'react-native';

/** The reading direction of the app's language (Arabic is right-to-left). */
export function useDir(): 'rtl' | 'ltr' {
  const { i18n } = useTranslation();
  return i18n.language === 'ar' ? 'rtl' : 'ltr';
}

/** Tablets and wide windows use the web's larger layout (its `sm` size, 640 px and up). */
export function useWide(): boolean {
  return useWindowDimensions().width >= 640;
}
