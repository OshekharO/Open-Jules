import { createContext, useCallback, useContext, useMemo } from 'react';
import en from './locales/en.js';
import zh from './locales/zh.js';
import ru from './locales/ru.js';

const I18nContext = createContext(null);

const DICTIONARIES = { en, zh, ru };

function interpolate(value, vars) {
  if (!vars) return value;
  return value.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

export function translate(key, vars, language) {
  const dictionary = DICTIONARIES[language] || en;
  return interpolate(dictionary[key] || en[key] || key, vars);
}

export function I18nProvider({ language, children }) {
  const t = useCallback((key, vars) => translate(key, vars, language), [language]);

  const value = useMemo(() => ({ language, t }), [language, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT() {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useT must be used inside I18nProvider.');
  return context.t;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider.');
  return context;
}