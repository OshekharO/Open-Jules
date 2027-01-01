import assert from 'node:assert/strict';
import { parseRunSummary } from '../src/runSummary.js';

const sample = `💡 What: Added comprehensive local setup and installation instructions to README.md.
🎯 Why: To guide users and developers on how to easily clone, run, and test the static web application locally.
📊 Impact: Improves repository documentation clarity and onboarding experience.
🔬 Measurement: Verified manually by reviewing markdown structure and ensuring instructions cover direct browser opening as well as local Python/Node HTTP servers.`;

{
  const summary = parseRunSummary(sample);
  assert.ok(summary, 'full summary parses');
  assert.equal(summary.title, 'What changed');
  assert.equal(summary.sections.length, 4);
  assert.equal(summary.sections[0].label, 'What');
  assert.match(summary.sections[0].text, /Added comprehensive local setup/);
  assert.equal(summary.sections[3].label, 'Measurement');
  assert.match(summary.sections[3].text, /local Python\/Node HTTP servers/);
}

{
  const summary = parseRunSummary(
    'Here is the result.\n\n' +
      '💡 What: Changed one thing.\n' +
      '🎯 Why: It matters.\n' +
      '📊 Impact: It works better.\n' +
      '🔬 Measurement: Not verified',
  );
  assert.ok(summary, 'summary with preamble parses');
  assert.match(summary.preamble, /Here is the result/);
  assert.equal(summary.sections.length, 4);
  assert.equal(summary.sections[3].text, 'Not verified');
}

{
  const summary = parseRunSummary(
    '💡 What: Changed one thing. 🎯 Why: It matters. 📊 Impact: It works better. 🔬 Measurement: Not verified',
  );
  assert.ok(summary, 'inline sections parse');
  assert.equal(summary.sections.length, 4);
}

{
  const summary = parseRunSummary('💡 What: Only the what section.');
  assert.ok(summary, 'partial summary parses');
  assert.equal(summary.title, 'What changed');
  assert.equal(summary.sections.length, 1);
}

{
  assert.equal(parseRunSummary('Just a normal message.'), null);
  assert.equal(parseRunSummary(''), null);
  assert.equal(parseRunSummary(null), null);
}

console.log('RUN SUMMARY FORMAT TEST PASSED');