import { Check, External } from './Icons.jsx';
import { useT } from '../i18n.jsx';

export default function RunSummary({ summary, links = [] }) {
  if (!summary) return null;
  const t = useT();

  return (
    <div className="run-summary" aria-label={t('runSummary.ariaLabel')}>
      <div className="run-summary-head">
        <span className="run-summary-icon" aria-hidden="true">
          <Check size={18} />
        </span>
        <div className="run-summary-titles">
          <p className="run-summary-eyebrow">{t('runSummary.title')}</p>
          <h3 className="run-summary-title">
            {t(summary.titleKey || 'runSummary.title')}
          </h3>
        </div>
      </div>

      {summary.preamble ? (
        <p className="run-summary-preamble">{summary.preamble}</p>
      ) : null}

      <div className="run-summary-grid">
        {summary.sections.map((section) => (
          <div className="run-summary-section" key={section.key}>
            <p className="run-summary-label">
            {t(`runSummary.labels.${section.key}`)}
          </p>
            <p className="run-summary-value">{section.text}</p>
          </div>
        ))}
      </div>

      {links.length > 0 ? (
        <div className="run-summary-links">
          {links.map((link) => (
            <a
              key={link.href}
              className="run-summary-link"
              href={link.href}
              target="_blank"
              rel="noreferrer"
            >
              {link.label}
              <External size={13} />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}