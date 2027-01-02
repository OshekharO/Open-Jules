import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n.jsx';
import {
  Alert,
  Check,
  Close,
  Eye,
  EyeOff,
  External,
  Gear,
  Github,
  Monitor,
  Moon,
  Sun,
  Trash,
} from './Icons.jsx';

const PERMISSIONS = [
  'metadata',
  'contents',
  'pull-requests',
  'workflows',
  'actions',
  'secrets',
];

const THEME_OPTIONS = [
  { id: 'system', icon: <Monitor size={20} /> },
  { id: 'light', icon: <Sun size={20} /> },
  { id: 'dark', icon: <Moon size={20} /> },
];

export default function SettingsModal({
  token,
  account,
  geminiKey,
  remember,
  theme,
  language,
  chatCount,
  storageError,
  notice,
  onClose,
  onSave,
  onForget,
  onSignIn,
  onSignOut,
  onThemeChange,
  onLanguageChange,
  onClearChats,
}) {
  const t = useT();
  const LANGUAGE_OPTIONS = [
    { id: 'en', label: t('settings.language.en'), hint: t('settings.interface') },
    { id: 'zh', label: t('settings.language.zh'), hint: t('settings.interface') },
    { id: 'ru', label: t('settings.language.ru'), hint: t('settings.interface') },
  ];
  const themeLabel = (id) => t(`settings.theme.${id}`);
  const themeHint = (id) => t(`settings.theme.${id}Hint`);
  const signedIn = Boolean(account);
  const [tokenDraft, setTokenDraft] = useState(token);
  const [keyDraft, setKeyDraft] = useState(geminiKey);
  const [rememberDraft, setRememberDraft] = useState(remember);
  const [showToken, setShowToken] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    setTokenDraft(token);
    setKeyDraft(geminiKey);
    setRememberDraft(remember);
    setShowToken(false);
    setShowKey(false);
    setConfirmClear(false);
  }, [token, geminiKey, remember, account?.id]);

  useEffect(() => {
    if (!dialogRef.current) return undefined;
    const previouslyFocused = document.activeElement;
    const focusTimer = window.setTimeout(() => {
      const target = dialogRef.current?.querySelector('input, button, a, [tabindex]:not([tabindex="-1"])');
      target?.focus();
    }, 30);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = [
        ...root.querySelectorAll(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [onClose]);

  function handleSave() {
    const payload = { geminiKey: keyDraft.trim(), remember: rememberDraft };
    if (!signedIn) payload.token = tokenDraft.trim();
    onSave(payload);
  }

  function handleClearChats() {
    onClearChats();
    setConfirmClear(false);
  }

  const keyField = (
    <div className="field">
      <label className="label" htmlFor="settings-key">
        {t('settings.geminiKey')}
      </label>
      <div className="input-with-action">
        <input
          id="settings-key"
          className="input"
          type={showKey ? 'text' : 'password'}
          value={keyDraft}
          onChange={(event) => setKeyDraft(event.target.value)}
          placeholder="AIza..."
          autoComplete="off"
          spellCheck="false"
        />
        <button
          type="button"
          className="icon-button input-action"
          onClick={() => setShowKey((value) => !value)}
          aria-label={showKey ? t('settings.hideGeminiKey') : t('settings.showGeminiKey')}
        >
          {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      <p className="hint">
        {t('settings.keyHint')}
      </p>
    </div>
  );

  return (
    <div
      className="modal-shell"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <header className="modal-head">
          <div>
            <p className="eyebrow">{t('settings.preferences')}</p>
            <h2 id="settings-title">{t('settings.title')}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t('settings.close')}>
            <Close size={20} />
          </button>
        </header>

        {notice ? (
          <div className="modal-notice" role="status">
            <Check size={16} />
            {notice}
          </div>
        ) : null}

        <div className="modal-body">
          <section className="settings-section">
            <div className="settings-section-head">
              <h3>{t(signedIn ? 'settings.account' : 'settings.credentials')}</h3>
              <span className="settings-pill">
                {signedIn ? (
                  <>
                    <Github size={13} /> {t('settings.signedIn')}
                  </>
                ) : (
                  <>
                    <Gear size={13} /> {t('settings.perRequest')}
                  </>
                )}
              </span>
            </div>

            {signedIn ? (
              <>
                <div className="account-card">
                  {account.avatarUrl ? (
                    <img className="account-avatar" src={account.avatarUrl} alt="" />
                  ) : (
                    <span className="account-avatar account-avatar-fallback" aria-hidden="true">
                      {String(account.login).slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="account-card-copy">
                    <strong>{account.login}</strong>
                    <small>{account.email || t('settings.githubAccount')}</small>
                  </div>
                  <button type="button" className="button button-secondary" onClick={onSignOut}>
                    {t('settings.signOut')}
                  </button>
                </div>

                <p className="settings-section-copy">{t('settings.accountCopy')}</p>

                {keyField}

                <label className="switch-row">
                  <span>
                    <strong>{t('settings.remember')}</strong>
                    <small>{t('settings.rememberHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={rememberDraft}
                    onChange={(event) => setRememberDraft(event.target.checked)}
                  />
                </label>

                {rememberDraft ? (
                  <p className="settings-warning">
                    <Alert size={15} /> {t('app.storageWarning')}
                  </p>
                ) : null}

                {storageError ? <p className="settings-error">{storageError}</p> : null}

                <div className="settings-actions">
                  <button type="button" className="button button-ghost" onClick={onSignOut}>
                    {t('settings.signOut')}
                  </button>
                  <button type="button" className="button button-primary" onClick={handleSave}>
                    {t('settings.saveChanges')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="settings-signin">
                  <div className="settings-signin-copy">
                    <strong>{t('settings.signInPrompt')}</strong>
                    <small>{t('settings.signInHint')}</small>
                  </div>
                  <button type="button" className="button button-secondary" onClick={onSignIn}>
                    <Github size={16} /> {t('settings.signInGitHub')}
                  </button>
                </div>

                <div className="field">
                  <label className="label" htmlFor="settings-token">
                    {t('settings.githubToken')}
                  </label>
                  <div className="input-with-action">
                    <input
                      id="settings-token"
                      className="input"
                      type={showToken ? 'text' : 'password'}
                      value={tokenDraft}
                      onChange={(event) => setTokenDraft(event.target.value)}
                      placeholder="github_pat_..."
                      autoComplete="off"
                      spellCheck="false"
                    />
                    <button
                      type="button"
                      className="icon-button input-action"
                      onClick={() => setShowToken((value) => !value)}
                      aria-label={showToken ? t('settings.hideToken') : t('settings.showToken')}
                    >
                      {showToken ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  <p className="hint">{t('settings.tokenHint')}</p>
                </div>

                {keyField}

                <label className="switch-row">
                  <span>
                    <strong>{t('settings.remember')}</strong>
                    <small>{t('settings.rememberHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={rememberDraft}
                    onChange={(event) => setRememberDraft(event.target.checked)}
                  />
                </label>

                {rememberDraft ? (
                  <p className="settings-warning">
                    <Alert size={15} /> {t('app.storageWarning')}
                  </p>
                ) : null}

                {storageError ? <p className="settings-error">{storageError}</p> : null}

                <div className="settings-actions">
                  <button type="button" className="button button-ghost" onClick={onForget}>
                    {t('settings.forgetCredentials')}
                  </button>
                  <button type="button" className="button button-primary" onClick={handleSave}>
                    {t('settings.saveChanges')}
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="settings-section">
            <div className="settings-section-head">
              <h3>{t('settings.appearance')}</h3>
              <span className="settings-pill">{t('settings.theme')}</span>
            </div>
            <div className="theme-options" role="radiogroup" aria-label={t('settings.appearance')}>
              {THEME_OPTIONS.map((option) => (
                <label
                  key={option.id}
                  className={`theme-option ${theme === option.id ? 'is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option.id}
                    checked={theme === option.id}
                    onChange={() => onThemeChange(option.id)}
                  />
                  <span className="theme-option-icon">{option.icon}</span>
                  <span className="theme-option-text">
                    <strong>{themeLabel(option.id)}</strong>
                    <small>{themeHint(option.id)}</small>
                  </span>
                  {theme === option.id ? <Check size={16} className="theme-check" /> : null}
                </label>
              ))}
            </div>
            <p className="hint">{t('settings.themeHint')}</p>
          </section>

          <section className="settings-section">
            <div className="settings-section-head">
              <h3>{t('settings.language')}</h3>
              <span className="settings-pill">{t('settings.interface')}</span>
            </div>
            <div
              className="theme-options"
              role="radiogroup"
              aria-label={t('settings.language')}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <label
                  key={option.id}
                  className={`theme-option ${language === option.id ? 'is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="language"
                    value={option.id}
                    checked={language === option.id}
                    onChange={() => onLanguageChange(option.id)}
                  />
                  <span className="theme-option-icon">Aa</span>
                  <span className="theme-option-text">
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </span>
                  {language === option.id ? <Check size={16} className="theme-check" /> : null}
                </label>
              ))}
            </div>
            <p className="hint">{t('settings.languageHint')}</p>
          </section>

          <section className="settings-section chats-section">
            <div className="settings-section-head">
              <h3>{t('settings.chats')}</h3>
              <span className="settings-pill">
                {t('settings.chatCount', { count: chatCount })}
              </span>
            </div>
            <div className={`chats-card ${confirmClear ? 'is-confirming' : ''}`}>
              <div className="chats-card-copy">
                <p className="settings-section-copy">{t('settings.chatHint')}</p>
              </div>
              {confirmClear ? (
                <div className="chats-confirm">
                  <p>{t('settings.deleteAllConfirm')}</p>
                  <div className="confirm-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setConfirmClear(false)}
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      className="button button-danger"
                      onClick={handleClearChats}
                    >
                      {t('settings.deleteAll')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="button button-danger-ghost chats-clear"
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash size={16} /> {t('settings.clearAllChats')}
                </button>
              )}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-head">
              <h3>{t('settings.tokenPermissions')}</h3>
              <span className="settings-pill">{t('settings.fineGrained')}</span>
            </div>
            <ul className="permission-compact">
              {PERMISSIONS.map((slug) => (
                <li key={slug}>
                  <div>
                    <strong>{t(`settings.permissions.${slug}.title`)}</strong>
                    <span>{t(`settings.permissions.${slug}.detail`)}</span>
                  </div>
                  <b>{t(`settings.permissions.${slug}.access`)}</b>
                </li>
              ))}
            </ul>
            <a
              className="text-link"
              href="https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens"
              target="_blank"
              rel="noreferrer"
            >
              {t('settings.permissionDocs')}
              <External size={14} />
            </a>
          </section>
        </div>

        <footer className="modal-foot">
          <p>
            <Alert size={14} /> {t('settings.disclaimer')}
          </p>
          <button type="button" className="button button-primary" onClick={onClose}>
            {t('settings.done')}
          </button>
        </footer>
      </div>
    </div>
  );
}