const SECTION_META = [
  { key: 'what', label: 'What' },
  { key: 'why', label: 'Why' },
  { key: 'impact', label: 'Impact' },
  { key: 'measurement', label: 'Measurement' },
];

const KEY_BY_LABEL = new Map(
  SECTION_META.map((section) => [section.label.toLowerCase(), section.key]),
);

const SECTION_SEPARATOR = /(?=(?:💡|🎯|📊|🔬)\s*(?:What|Why|Impact|Measurement)\s*:)/gi;
const SECTION_HEADING = /^\s*(?:💡|🎯|📊|🔬)\s*(What|Why|Impact|Measurement)\s*:\s*/i;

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
  };
}