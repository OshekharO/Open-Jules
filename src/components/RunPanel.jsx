import { Alert, Check, Clock, Folder, External, Spinner } from './Icons.jsx';

const PHASES = {
  queued: {
    icon: <Spinner size={18} />,
    title: 'Starting',
    detail: 'Preparing the repository and dispatching the workflow.',
  },
  'setting up': {
    icon: <Spinner size={18} />,
    title: 'Setting up repository',
    detail: 'Writing the encrypted Gemini secret and the agent workflow.',
  },
  dispatching: {
    icon: <Spinner size={18} />,
    title: 'Dispatching workflow',
    detail: 'Asking GitHub Actions to start a run on the default branch.',
  },
  running: {
    icon: null,
    title: 'Run in progress',
    detail: 'Gemini CLI is working in the runner. Changes are committed after it finishes.',
  },
  success: {
    icon: <Check size={19} />,
    title: 'Run completed',
    detail: 'The workflow finished successfully. If files changed, a commit or pull request was created.',
  },
  failure: {
    icon: <Alert size={19} />,
    title: 'Run failed',
    detail: 'The workflow did not finish successfully. Open the run log to see which step failed.',
  },
  error: {
    icon: <Alert size={19} />,
    title: 'Could not run the task',
    detail: '',
  },
  timeout: {
    icon: <Clock size={19} />,
    title: 'The run never appeared',
    detail: 'GitHub Actions did not report a run for this dispatch within the hour.',
  },
};

function statusLabel(status) {
  if (status === 'queued') return 'Waiting for a runner';
  if (status === 'in_progress') return 'In progress';
  if (status === 'completed') return 'Completed';
  return status || 'Pending';
}

export default function RunPanel({ run }) {
  if (!run) return null;

  const phase = PHASES[run.phase] || PHASES.queued;
  const active = ['queued', 'setting up', 'dispatching', 'running'].includes(run.phase);
  const runData = run.run;
  const isSuccess = run.phase === 'success';
  const isFailure = run.phase === 'failure';
  const showError = Boolean(run.error) && run.phase !== 'success';
  const error = run.error && typeof run.error === 'object' ? run.error : null;
  const showServerError = Boolean(
    error &&
      ((typeof error.status === 'number' && error.status >= 500) || error.body),
  );

  return (
    <div className={`run-panel run-panel-${run.phase}`}>
      <div className="run-panel-head">
        <span className="run-panel-icon" aria-hidden="true">
          {phase.icon}
        </span>
        <div className="run-panel-titles">
          <p className="run-panel-title">
            {phase.title}
            {active ? <span className="run-live">live</span> : null}
          </p>
          <p className="run-panel-detail">
            {run.phase === 'running' && runData
              ? isFailure
                ? phase.detail
                : `${statusLabel(runData.status)}. ${phase.detail}`
              : phase.detail || run.error?.message}
          </p>
        </div>
      </div>

      <div className="run-panel-meta">
        <span className="run-panel-repo">
          <Folder size={13} /> {run.repo || 'No repository'}
        </span>
        {run.model ? <span className="run-panel-model">{run.model}</span> : null}
        {run.branch ? <span className="run-panel-branch">to {run.branch}</span> : null}
      </div>

      {runData?.htmlUrl ? (
        <a
          className="run-panel-link"
          href={runData.htmlUrl}
          target="_blank"
          rel="noreferrer"
        >
          {isSuccess || isFailure ? 'View the GitHub run' : 'Follow the run'}
          <External size={13} />
        </a>
      ) : null}

      {runData ? (
        <div className="run-panel-status">
          <span
            className={`status-dot status-${runData.status || 'unknown'}`}
            aria-hidden="true"
          />
          GitHub run #{runData.id}
          {runData.conclusion ? ` · ${runData.conclusion}` : ''}
        </div>
      ) : null}

      {run.summaryError ? (
          <p className="run-summary-error">{run.summaryError}</p>
        ) : null}

      {showServerError ? (
        <div className="run-error-notice" role="alert">
          <strong>{error.message}</strong>
          {error.hint ? <span className="run-error-hint">{error.hint}</span> : null}
          {typeof error.status === 'number' ? <span>HTTP {error.status}</span> : null}
          {error.cfRay ? <span>Cloudflare Ray {error.cfRay}</span> : null}
        </div>
      ) : null}

      {showError ? (
        <details className="run-panel-details">
          <summary>Show error details</summary>
          {error ? <p className="run-error-step">{error.message}</p> : null}
          {error?.hint ? <p className="run-error-hint">{error.hint}</p> : null}
          {error && typeof error.status === 'number' ? (
            <p className="run-error-step">HTTP {error.status}</p>
          ) : null}
          {error?.cfRay ? (
            <p className="run-error-step">Cloudflare Ray {error.cfRay}</p>
          ) : null}
          {run.error.step ? <p className="run-error-step">Step: {run.error.step}</p> : null}
          {run.error.githubStatus ? (
            <p className="run-error-step">
              GitHub {run.error.githubStatus}
              {run.error.githubMessage ? `: ${run.error.githubMessage}` : '.'}
            </p>
          ) : null}
          {run.error.githubBody ? (
            <pre className="error-body">{run.error.githubBody}</pre>
          ) : null}
          {error?.body ? <pre className="error-body">{error.body}</pre> : null}
        </details>
      ) : null}
    </div>
  );
}