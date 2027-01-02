import { Alert, Check, Clock, Folder, External, Spinner } from './Icons.jsx';
import { useT } from '../i18n.jsx';

const PHASES = {
  queued: {
    icon: <Spinner size={18} />,
    titleKey: 'run.queued.title',
    detailKey: 'run.queued.detail',
  },
  'setting up': {
    icon: <Spinner size={18} />,
    titleKey: 'run.settingUp.title',
    detailKey: 'run.settingUp.detail',
  },
  dispatching: {
    icon: <Spinner size={18} />,
    titleKey: 'run.dispatching.title',
    detailKey: 'run.dispatching.detail',
  },
  running: {
    icon: null,
    titleKey: 'run.running.title',
    detailKey: 'run.running.detail',
  },
  success: {
    icon: <Check size={19} />,
    titleKey: 'run.success.title',
    detailKey: 'run.success.detail',
  },
  failure: {
    icon: <Alert size={19} />,
    titleKey: 'run.failure.title',
    detailKey: 'run.failure.detail',
  },
  error: {
    icon: <Alert size={19} />,
    titleKey: 'run.error.title',
    detailKey: '',
  },
  timeout: {
    icon: <Clock size={19} />,
    titleKey: 'run.timeout.title',
    detailKey: 'run.timeout.detail',
  },
};

export default function RunPanel({ run }) {
  if (!run) return null;

  const t = useT();
  const source = PHASES[run.phase] || PHASES.queued;
  const phase = {
    ...source,
    title: t(source.titleKey),
    detail: source.detailKey ? t(source.detailKey) : '',
  };
  const statusLabel = (status) =>
    t(
      {
        queued: 'run.status.queued',
        in_progress: 'run.status.inProgress',
        completed: 'run.status.completed',
      }[status] || 'run.status.pending',
    );
  const conclusionLabel = (conclusion) =>
    t(
      {
        success: 'run.conclusion.success',
        failure: 'run.conclusion.failure',
        cancelled: 'run.conclusion.cancelled',
        skipped: 'run.conclusion.skipped',
        timed_out: 'run.conclusion.timedOut',
        action_required: 'run.conclusion.actionRequired',
        neutral: 'run.conclusion.neutral',
        stale: 'run.conclusion.stale',
        pushed: 'run.conclusion.pushed',
      }[conclusion] || 'run.conclusion.unknown',
    );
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
            {active ? <span className="run-live">{t('run.live')}</span> : null}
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
          <Folder size={13} /> {run.repo || t('run.noRepository')}
        </span>
        {run.model ? <span className="run-panel-model">{run.model}</span> : null}
        {run.branch ? <span className="run-panel-branch">{t('run.toBranch', { branch: run.branch })}</span> : null}
      </div>

      {runData?.htmlUrl ? (
        <a
          className="run-panel-link"
          href={runData.htmlUrl}
          target="_blank"
          rel="noreferrer"
        >
          {isSuccess || isFailure ? t('run.viewRun') : t('run.followRun')}
          <External size={13} />
        </a>
      ) : null}

      {runData ? (
        <div className="run-panel-status">
          <span
            className={`status-dot status-${runData.status || 'unknown'}`}
            aria-hidden="true"
          />
          {t('run.githubRun', { id: runData.id })}
          {runData.conclusion ? ` · ${conclusionLabel(runData.conclusion)}` : ''}
        </div>
      ) : null}

      {run.summaryError ? (
          <p className="run-summary-error">{run.summaryError}</p>
        ) : null}

      {showServerError ? (
        <div className="run-error-notice" role="alert">
          <strong>{error.message}</strong>
          {error.hint ? <span className="run-error-hint">{error.hint}</span> : null}
          {typeof error.status === 'number' ? <span>{t('run.http', { status: error.status })}</span> : null}
          {error.cfRay ? <span>{t('run.cloudflareRay', { ray: error.cfRay })}</span> : null}
        </div>
      ) : null}

      {showError ? (
        <details className="run-panel-details">
          <summary>{t('run.showErrorDetails')}</summary>
          {error ? <p className="run-error-step">{error.message}</p> : null}
          {error?.hint ? <p className="run-error-hint">{error.hint}</p> : null}
          {error && typeof error.status === 'number' ? (
            <p className="run-error-step">{t('run.http', { status: error.status })}</p>
          ) : null}
          {error?.cfRay ? (
            <p className="run-error-step">{t('run.cloudflareRay', { ray: error.cfRay })}</p>
          ) : null}
          {run.error.step ? (
            <p className="run-error-step">{t('run.step', { step: run.error.step })}</p>
          ) : null}
          {run.error.githubStatus ? (
            <p className="run-error-step">
              {t('run.githubStatus', {
                status: run.error.githubStatus,
                message: run.error.githubMessage ? `: ${run.error.githubMessage}` : '.',
              })}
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