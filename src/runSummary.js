const SECTION_META = [
  {
    key: 'what',
    label: 'What',
    titleKey: 'runSummary.whatChanged',
    labels: ['What', 'Что', '改动', '更改'],
  },
  {
    key: 'why',
    label: 'Why',
    titleKey: 'runSummary.why',
    labels: ['Why', 'Почему', '原因'],
  },
  {
    key: 'impact',
    label: 'Impact',
    titleKey: 'runSummary.impact',
    labels: ['Impact', 'Влияние', '影响'],
  },
  {
    key: 'measurement',
    label: 'Measurement',
    titleKey: 'runSummary.measurement',
    labels: ['Measurement', 'Измерение', '衡量'],
  },
];

const LABELS = SECTION_META.flatMap((section) => section.labels);
const KEY_BY_LABEL = new Map(
  SECTION_META.flatMap((section) => section.labels.map((label) => [label.toLowerCase(), section.key])),
);

const SECTION_SEPARATOR = new RegExp(
  `(?=(?:💡|🎯|📊|🔬)\\s*(?:${LABELS.join('|')})\\s*:)`,
  'gi',
);
const SECTION_HEADING = new RegExp(
  `^\\s*(?:💡|🎯|📊|🔬)\\s*(${LABELS.join('|')})\\s*:\\s*`,
  'i',
);

export function parseRunSummary(text) {
  if (typeof text !== 'string' || !text.trim()) return null;

  const sections = new Map();
  const preamble = [];

  for (const chunk of text.split(SECTION_SEPARATOR)) {
    const heading = chunk.match(SECTION_HEADING);
    if (!heading) {
      if (chunk.trim()) preamble.push(chunk.trim());
      continue;
    }

    const key = KEY_BY_LABEL.get(heading[1].toLowerCase());
    const value = chunk
      .slice(heading[0].length)
      .replace(/\s+/g, ' ')
      .trim();
    if (key && value) sections.set(key, value);
  }

  const parsed = SECTION_META.map((section) => ({
    ...section,
    text: sections.get(section.key) || '',
  })).filter((section) => section.text);

  if (parsed.length === 0) return null;

  return {
    sections: parsed,
    preamble: preamble.join('\n').trim(),
    title: parsed.some((section) => section.key === 'what')
      ? 'What changed'
      : 'Run summary',
    titleKey: parsed.some((section) => section.key === 'what')
      ? 'runSummary.whatChanged'
      : 'runSummary.title',
  };
}