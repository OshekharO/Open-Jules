import { ArrowRight, Folder, Refresh, Spinner } from './Icons.jsx';

export default function RepoOptions({
  repos,
  onPick,
  onReload,
  loading,
  error,
  lockedRepo,
}) {
  return (
    <div className="repo-options" role="group" aria-label="Choose a repository">
      <div className="repo-options-head">
        <p className="repo-options-title">Choose a repository</p>
        <button
          type="button"
          className="repo-options-reload"
          onClick={onReload}
          disabled={loading}
        >
          {loading ? <Spinner size={13} /> : <Refresh size={13} />}
          {loading ? 'Loading' : 'Reload'}
        </button>
      </div>

      <div className="repo-options-list">
        {repos.map((repo) => {
          const meta = [
            repo.private ? 'Private' : null,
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
          This chat is locked to <code>{lockedRepo}</code>. Choosing a different
          repository starts a new chat.
        </p>
      ) : null}
      {repos.length === 0 && !error ? (
        <p className="repo-options-empty">No repositories available.</p>
      ) : null}
    </div>
  );
}