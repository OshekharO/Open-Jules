import { ArrowRight, Folder, Refresh, Spinner } from './Icons.jsx';
import { useT } from '../i18n.jsx';

export default function RepoOptions({
  repos,
  onPick,
  onReload,
  loading,
  error,
  lockedRepo,
}) {
  const t = useT();
  return (
    <div
      className="repo-options"
      role="group"
      aria-label={t('repoOptions.choose')}
    >
      <div className="repo-options-head">
        <p className="repo-options-title">{t('repoOptions.choose')}</p>
        <button
          type="button"
          className="repo-options-reload"
          onClick={onReload}
          disabled={loading}
        >
          {loading ? <Spinner size={13} /> : <Refresh size={13} />}
          {loading ? t('repoOptions.loading') : t('repoOptions.reload')}
        </button>
      </div>

      <div className="repo-options-list">
        {repos.map((repo) => {
          const meta = [
            repo.private ? t('repoOptions.private') : null,
            repo.defaultBranch,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <button
              key={repo.id}
              type="button"
              className="repo-option"
              onClick={() => onPick(repo)}
              title={repo.fullName}
            >
              <span className="repo-option-icon" aria-hidden="true">
                <Folder size={14} />
              </span>
              <span className="repo-option-name">{repo.fullName}</span>
              {meta ? <span className="repo-option-meta">{meta}</span> : null}
              <span className="repo-option-arrow" aria-hidden="true">
                <ArrowRight size={14} />
              </span>
            </button>
          );
        })}
      </div>

      {error ? <p className="repo-options-error">{error}</p> : null}
      {lockedRepo ? (
        <p className="repo-options-note">
          {t('repoOptions.lockedNote', { repo: lockedRepo })}
        </p>
      ) : null}
      {repos.length === 0 && !error ? (
        <p className="repo-options-empty">{t('repoOptions.empty')}</p>
      ) : null}
    </div>
  );
}