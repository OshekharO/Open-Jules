import { useCallback, useEffect, useState } from 'react';

const LANGUAGE_KEY = 'jules-web.language.v1';
const LANGUAGES = ['en', 'zh', 'ru'];

export function normalizeLanguage(value) {
  return LANGUAGES.includes(value) ? value : null;
}

export function loadLanguage() {
  try {
    const stored = normalizeLanguage(window.localStorage.getItem(LANGUAGE_KEY));
    if (stored) return stored;
  } catch {
    // Fall through to the browser preference.
  }

  try {
    const navLanguage = window.navigator.language.toLowerCase();
    if (navLanguage.startsWith('zh')) return 'zh';
    if (navLanguage.startsWith('ru')) return 'ru';
    return 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(language) {
  try {
    window.localStorage.setItem(LANGUAGE_KEY, normalizeLanguage(language) || 'en');
  } catch {
    // The choice still applies for this session.
  }
}

export function applyLanguage(language) {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : language === 'ru' ? 'ru' : 'en';
}

export function useLanguage() {
  const [language, setLanguageState] = useState(loadLanguage);

  useEffect(() => {
    applyLanguage(language);
    saveLanguage(language);
  }, [language]);

  const setLanguage = useCallback((next) => {
    const normalized = normalizeLanguage(next);
    if (normalized) setLanguageState(normalized);
  }, []);

  return [language, setLanguage];
}
