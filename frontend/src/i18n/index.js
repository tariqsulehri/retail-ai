// ============================================================
// i18n initialisation — react-i18next
// Supports: English, Arabic, Urdu, French
// RTL locales: ar, ur — handled in App.jsx via dir attribute
// ============================================================

import i18n from 'i18next'
import { initReactI18next }         from 'react-i18next'
import LanguageDetector             from 'i18next-browser-languagedetector'

// Inline translations — no server round-trip on first load
import en from './locales/en.json'
import ar from './locales/ar.json'
import ur from './locales/ur.json'
import fr from './locales/fr.json'

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      ar: { translation: ar },
      ur: { translation: ur },
      fr: { translation: fr },
    },
    fallbackLng:  'en',
    supportedLngs: ['en', 'ar', 'ur', 'fr'],
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
  })

export default i18n
