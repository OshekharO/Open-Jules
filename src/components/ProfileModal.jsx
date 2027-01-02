import { useEffect, useRef } from 'react';
import { Close, Github } from './Icons.jsx';
import { useT } from '../i18n.jsx';

export default function ProfileModal({ account, profile, onClose }) {
  const t = useT();
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!dialogRef.current) return undefined;
    const previouslyFocused = document.activeElement;
    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.querySelector('button, [tabindex]:not([tabindex="-1"])')?.focus();
    }, 30);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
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

  const login = profile?.login || account?.login || '';
  const name = profile?.name || account?.login || '';
  const avatarUrl = profile?.avatarUrl || account?.avatarUrl;

  return (
    <div className="modal-shell" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title" ref={dialogRef} tabIndex={-1}>
        <header className="modal-head">
          <div>
            <p className="eyebrow">{t('profile.eyebrow')}</p>
            <h2 id="profile-title">{t('profile.title')}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t('common.close')}>
            <Close size={20} />
          </button>
        </header>

        <div className="modal-body">
          <div className="profile-card">
            <div className="profile-avatar">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" />
              ) : (
                <span aria-hidden="true">{login.slice(0, 1).toUpperCase() || '?'}</span>
              )}
            </div>
            <div className="profile-copy">
              <strong>{name}</strong>
              {login ? <span>@{login}</span> : null}
              {account?.email ? <small>{account.email}</small> : null}
            </div>
          </div>

          {profile ? (
            <div className="profile-stats">
              <div>
                <strong>{profile.followers}</strong>
                <span>{t('profile.followers')}</span>
              </div>
              <div>
                <strong>{profile.following}</strong>
                <span>{t('profile.following')}</span>
              </div>
              <div>
                <strong>{profile.publicRepos}</strong>
                <span>{t('profile.repositories')}</span>
              </div>
              <div>
                <strong>{profile.stars}</strong>
                <span>{t('profile.stars')}</span>
              </div>
            </div>
          ) : (
            <p className="settings-section-copy">{t('profile.loading')}</p>
          )}
        </div>

        <footer className="modal-foot">
          <a
            className="text-link"
            href={login ? `https://github.com/${login}` : 'https://github.com'}
            target="_blank"
            rel="noreferrer"
          >
            <Github size={14} /> {t('profile.openGitHub')}
          </a>
          <button type="button" className="button button-primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </footer>
      </div>
    </div>
  );
}