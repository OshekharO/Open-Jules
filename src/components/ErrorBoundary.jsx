import { Component } from 'react';
import { loadLanguage } from '../language.js';
import { translate } from '../i18n.jsx';

export default class ErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Jules Web render error', error, errorInfo);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    const t = (key, vars) => translate(key, vars, loadLanguage());
    return (
      <div className="error-boundary" role="alert">
        <p className="error-boundary-eyebrow">Jules Web</p>
        <h1>{t('errorBoundary.title')}</h1>
        <p>{t('errorBoundary.copy')}</p>
        <button type="button" onClick={() => window.location.reload()}>
          {t('errorBoundary.reload')}
        </button>
      </div>
    );
  }
}