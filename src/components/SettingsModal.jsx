import { useEffect, useRef, useState } from 'react';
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
  {
    name: 'Metadata',
    access: 'Read-only',
    detail: 'Lists the repositories the app or token can reach.',
  },
  {
    name: 'Contents',
    access: 'Read and write',
    detail: 'Reads the workflow sha and writes the agent workflow file and commits.',
  },
  {
    name: 'Pull requests',
    access: 'Read and write',
    detail: 'Creates the pull request and updates its title and body.',
  },
  {
    name: 'Workflows',
    access: 'Read and write',
    detail: 'Required for any write under .github/workflows/.',
  },
  {
    name: 'Actions',
    access: 'Read and write',
    detail: 'Stores the Gemini secret and dispatches the workflow.',
  },
  {
    name: 'Secrets',
    access: 'Read and write',
    detail: 'Writes the encrypted Gemini key to repository secrets.',
  },
];

const THEME_OPTIONS = [
  { id: 'system', label: 'System', hint: 'Follow your device', icon: <Monitor size={20} /> },
  { id: 'light', label: 'Light', hint: 'Warm paper light', icon: <Sun size={20} /> },
  { id: 'dark', label: 'Dark', hint: 'Easy on the eyes', icon: <Moon size={20} /> },
];

export default function SettingsModal({
  token,
  account,
  geminiKey,
  remember,
  theme,
  chatCount,
  storageError,
  notice,
  onClose,
  onSave,
  onForget,
  onSignIn,
  onSignOut,
  onThemeChange,
  onClearChats,
}) {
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
        Gemini API key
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
          aria-label={showKey ? 'Hide Gemini API key' : 'Show Gemini API key'}
        >
          {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      <p className="hint">
        Stored as the <code>GEMINI_API_KEY</code> repository secret, encrypted with
        LibSodium sealed box before it leaves this app.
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
            <p className="eyebrow">Preferences</p>
            <h2 id="settings-title">Settings</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close settings">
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
              <h3>{signedIn ? 'Account' : 'Credentials'}</h3>
              <span className="settings-pill">
                {signedIn ? (
                  <>
                    <Github size={13} /> Signed in
                  </>
                ) : (
                  <>
                    <Gear size={13} /> Per request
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
                    <small>{account.email || 'GitHub account'}</small>
                  </div>
                  <button type="button" className="button button-secondary" onClick={onSignOut}>
                    Sign out
                  </button>
                </div>

                <p className="settings-section-copy">
                  Your GitHub token is encrypted on the server and used only for your
                  requests. It is not kept in this browser. Tasks run against repositories
                  where the Jules Web GitHub App is installed.
                </p>

                {keyField}

                <label className="switch-row">
                  <span>
                    <strong>Remember on this device</strong>
                    <small>
                      The Gemini key is saved in this browser&apos;s local storage when
                      enabled.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={rememberDraft}
                    onChange={(event) => setRememberDraft(event.target.checked)}
                  />
                </label>

                {rememberDraft ? (
                  <p className="settings-warning">
                    <Alert size={15} /> The saved copy is plain text. Anyone using this
                    browser profile can read it.
                  </p>
                ) : null}

                {storageError ? <p className="settings-error">{storageError}</p> : null}

                <div className="settings-actions">
                  <button type="button" className="button button-ghost" onClick={onSignOut}>
                    Sign out
                  </button>
                  <button type="button" className="button button-primary" onClick={handleSave}>
                    Save changes
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="settings-signin">
                  <div className="settings-signin-copy">
                    <strong>Prefer a secure sign-in?</strong>
                    <small>
                      Use the GitHub App to avoid storing a personal token in this browser.
                    </small>
                  </div>
                  <button type="button" className="button button-secondary" onClick={onSignIn}>
                    <Github size={16} /> Sign in with GitHub
                  </button>
                </div>

                <div className="field">
                  <label className="label" htmlFor="settings-token">
                    GitHub token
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
                      aria-label={showToken ? 'Hide GitHub token' : 'Show GitHub token'}
                    >
                      {showToken ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  <p className="hint">
                    Fine-grained token with Metadata (read), Contents, Pull requests,
                    Workflows, Actions and Secrets (read/write).
                  </p>
                </div>

                {keyField}

                <label className="switch-row">
                  <span>
                    <strong>Remember on this device</strong>
                    <small>
                      Both values are saved in this browser&apos;s local storage when enabled.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={rememberDraft}
                    onChange={(event) => setRememberDraft(event.target.checked)}
                  />
                </label>

                {rememberDraft ? (
                  <p className="settings-warning">
                    <Alert size={15} /> The saved copy is plain text. Anyone using this
                    browser profile can read it.
                  </p>
                ) : null}

                {storageError ? <p className="settings-error">{storageError}</p> : null}

                <div className="settings-actions">
                  <button type="button" className="button button-ghost" onClick={onForget}>
                    Forget credentials
                  </button>
                  <button type="button" className="button button-primary" onClick={handleSave}>
                    Save changes
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="settings-section">
            <div className="settings-section-head">
              <h3>Appearance</h3>
              <span className="settings-pill">Theme</span>
            </div>
            <div className="theme-options" role="radiogroup" aria-label="Appearance">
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
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </span>
                  {theme === option.id ? <Check size={16} className="theme-check" /> : null}
                </label>
              ))}
            </div>
            <p className="hint">Theme changes apply immediately. &quot;System&quot; follows your device.</p>
          </section>

          <section className="settings-section chats-section">
            <div className="settings-section-head">
              <h3>Chats</h3>
              <span className="settings-pill">{chatCount} saved</span>
            </div>
            <div className={`chats-card ${confirmClear ? 'is-confirming' : ''}`}>
              <div className="chats-card-copy">
                <p className="settings-section-copy">
                  Conversations are stored in this browser. Clearing them removes every
                  message and cannot be undone.
                </p>
              </div>
              {confirmClear ? (
                <div className="chats-confirm">
                  <p>Delete all conversations? This cannot be undone.</p>
                  <div className="confirm-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setConfirmClear(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="button button-danger"
                      onClick={handleClearChats}
                    >
                      Delete all
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="button button-danger-ghost chats-clear"
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash size={16} /> Clear all chats
                </button>
              )}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-head">
              <h3>Token permissions</h3>
              <span className="settings-pill">Fine-grained</span>
            </div>
            <ul className="permission-compact">
              {PERMISSIONS.map((permission) => (
                <li key={permission.name}>
                  <div>
                    <strong>{permission.name}</strong>
                    <span>{permission.detail}</span>
                  </div>
                  <b>{permission.access}</b>
                </li>
              ))}
            </ul>
            <a
              className="text-link"
              href="https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens"
              target="_blank"
              rel="noreferrer"
            >
              GitHub fine-grained token docs
              <External size={14} />
            </a>
          </section>
        </div>

        <footer className="modal-foot">
          <p>
            <Alert size={14} /> Jules Web can make mistakes. Review the run log and pull
            request before merging.
          </p>
          <button type="button" className="button button-primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}