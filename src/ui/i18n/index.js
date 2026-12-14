/**
 * @file src/ui/i18n/index.js
 * @brief Trilingual (`en`, `fr`, `es`) i18n manager with neutral `'en'` fallback.
 */

import { EN_MESSAGES } from './en.js';
import { ES_MESSAGES } from './es.js';
import { FR_MESSAGES } from './fr.js';

export const DICTIONARIES = Object.freeze({
  en: EN_MESSAGES,
  fr: FR_MESSAGES,
  es: ES_MESSAGES,
});

export const SUPPORTED_LANGS = Object.freeze(['en', 'fr', 'es']);

const STORAGE_KEY = 'arcadematrix_sign_studio_lang';

export function detectInitialLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && SUPPORTED_LANGS.includes(saved)) return saved;
  } catch {
    // Ignore storage restriction in private iframes
  }
  const nav = (typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en')
    .slice(0, 2)
    .toLowerCase();
  return SUPPORTED_LANGS.includes(nav) ? nav : 'en';
}

let currentLang = detectInitialLang();

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  if (!SUPPORTED_LANGS.includes(lang)) return currentLang;
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage restriction
  }
  applyDomTranslations();
  return currentLang;
}

export function t(key) {
  const dict = DICTIONARIES[currentLang] || EN_MESSAGES;
  return dict[key] !== undefined ? dict[key] : (EN_MESSAGES[key] || key);
}

export function applyDomTranslations(root = document) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLang;
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  }
}
