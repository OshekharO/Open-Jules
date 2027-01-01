function inline(text, keyPrefix) {
  const nodes = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let lastIndex = 0;
  let match;
  let index = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<span key={`${keyPrefix}-t-${index}`}>{text.slice(lastIndex, match.index)}</span>);
    }
    const token = match[0];
    if (token.startsWith('`')) {
      nodes.push(
        <code key={`${keyPrefix}-c-${index}`}>{token.slice(1, -1)}</code>,
      );
    } else {
      nodes.push(
        <strong key={`${keyPrefix}-b-${index}`}>{token.slice(2, -2)}</strong>,
      );
    }
    lastIndex = pattern.lastIndex;
    index += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(<span key={`${keyPrefix}-t-${index}`}>{text.slice(lastIndex)}</span>);
  }

  return nodes;
}

export default function Markdown({ text }) {
  if (!text) return null;

  const blocks = text.split(/\n{2,}/);

  return (
    <div className="markdown">
      {blocks.map((block, blockIndex) => {
        const trimmed = block.trim();
        if (!trimmed) return null;

        if (/^```/.test(block)) {
          const match = block.match(/^```[^\n]*\n?([\s\S]*?)\n?```\s*$/);
          return (
            <pre className="code-block" key={blockIndex}>
              <code>{match ? match[1] : block.replace(/^```[^\n]*\n?/, '')}</code>
            </pre>
          );
        }

        const lines = block.split('\n');
        if (lines.every((line) => /^\s*>\s?/.test(line))) {
          return (
            <blockquote className="markdown-quote" key={blockIndex}>
              <Markdown text={lines.map((line) => line.replace(/^\s*>\s?/, '')).join('\n\n')} />
            </blockquote>
          );
        }

        if (lines.some((line) => /^\s*[-*]\s+\S/.test(line))) {
          return (
            <ul className="markdown-list" key={blockIndex}>
              {lines
                .filter((line) => /^\s*[-*]\s+\S/.test(line))
                .map((line, index) => (
                  <li key={index}>
                    {inline(line.replace(/^\s*[-*]\s+/, ''), `${blockIndex}-${index}`)}
                  </li>
                ))}
            </ul>
          );
        }

        return (
          <p key={blockIndex}>{inline(block, String(blockIndex))}</p>
        );
      })}
    </div>
  );
}