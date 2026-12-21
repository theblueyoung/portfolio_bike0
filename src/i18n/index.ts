import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import enIntro from '../locales/en/intro.json'
import enUi from '../locales/en/ui.json'
import enSystem from '../locales/en/system.json'
import enChapters from '../locales/en/chapters.json'
import enContent from '../locales/en/content.json'
import koIntro from '../locales/ko/intro.json'
import koUi from '../locales/ko/ui.json'
import koSystem from '../locales/ko/system.json'
import koChapters from '../locales/ko/chapters.json'
import koContent from '../locales/ko/content.json'

export type Lang = 'en' | 'ko'
const KEY = 'lang'

function initial(): Lang {
  try { const v = localStorage.getItem(KEY); if (v === 'en' || v === 'ko') return v } catch { /* ignore */ }
  return 'en' // default: English
}

i18n.use(initReactI18next).init({
  resources: {
    en: { intro: enIntro, ui: enUi, system: enSystem, chapters: enChapters, content: enContent },
    ko: { intro: koIntro, ui: koUi, system: koSystem, chapters: koChapters, content: koContent },
  },
  lng: initial(),
  fallbackLng: 'en',
  defaultNS: 'ui',
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
})

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng
  try { localStorage.setItem(KEY, lng) } catch { /* ignore */ }
})
document.documentElement.lang = i18n.language

export default i18n
