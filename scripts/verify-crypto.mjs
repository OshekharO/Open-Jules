import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import { blake2b } from 'blakejs';

import { cryptoBoxSeal } from '../functions/api/_crypto.js';
import { base64ToBytes, bytesToBase64, textToBase64 } from '../functions/api/_lib/http.js';
import { WORKFLOW_YAML } from '../functions/api/_lib/workflow.js';

const secret = 'AIza-roundtrip-check';
const recipient = nacl.box.keyPair();
const sealed = cryptoBoxSeal(new TextEncoder().encode(secret), recipient.publicKey);

const ephemeralPublicKey = sealed.subarray(0, nacl.box.publicKeyLength);
const encrypted = sealed.subarray(nacl.box.publicKeyLength);
const input = new Uint8Array(ephemeralPublicKey.length + recipient.publicKey.length);
input.set(ephemeralPublicKey, 0);
input.set(recipient.publicKey, ephemeralPublicKey.length);
const nonce = blake2b(input, undefined, nacl.box.nonceLength);

const opened = nacl.box.open(encrypted, nonce, ephemeralPublicKey, recipient.secretKey);
assert.ok(opened, 'sealed box did not open');
assert.equal(new TextDecoder().decode(opened), secret);

assert.deepEqual(base64ToBytes(bytesToBase64(sealed)), sealed);

const unicode = 'héllo ✓ 日本語';
assert.deepEqual(
  base64ToBytes(textToBase64(unicode)),
  new TextEncoder().encode(unicode),
);

assert.ok(
  WORKFLOW_YAML.includes('gemini_api_key: ${{ secrets.GEMINI_API_KEY }}'),
  'workflow template lost the secrets expression',
);
assert.ok(
  WORKFLOW_YAML.includes('Request: ${{ inputs.user_prompt }}'),
  'workflow template lost the input expression',
);
assert.ok(
  WORKFLOW_YAML.startsWith('name: Jules Web Agent\n'),
  'workflow template changed shape',
);
assert.ok(
  WORKFLOW_YAML.includes('google-github-actions/run-gemini-cli@v0'),
  'workflow template must use the v0 major tag',
);
assert.ok(
  !WORKFLOW_YAML.includes('run-gemini-cli@v1'),
  'run-gemini-cli has no v1 tag',
);
assert.ok(
  WORKFLOW_YAML.includes("GEMINI_CLI_TRUST_WORKSPACE: 'true'"),
  'workflow template must trust the Actions workspace for Gemini CLI',
);
assert.ok(
  WORKFLOW_YAML.includes("default: 'gemini-3.5-flash-lite'"),
  'workflow template must default the model input to gemini-3.5-flash-lite',
);
assert.ok(
  WORKFLOW_YAML.includes('gemini_model: ${{ inputs.gemini_model }}'),
  'workflow template must pass the model input to the action',
);
assert.ok(
  WORKFLOW_YAML.includes("description: 'Language for the run summary prose (en, zh, or ru)'"),
  'workflow template must declare the language input',
);
assert.ok(
  WORKFLOW_YAML.includes('Write all explanation prose in the language selected'),
  'workflow template must instruct the model to write localized prose',
);
assert.ok(
  WORKFLOW_YAML.includes('Keep the four headings exactly as written'),
  'workflow template must keep stable summary headings',
);
assert.ok(
  WORKFLOW_YAML.includes('push_args=(--set-upstream origin "$branch")'),
  'workflow template must push the agent branch',
);
assert.ok(
  WORKFLOW_YAML.includes('push_args=(origin "$branch")'),
  'workflow template must push to an existing branch',
);
assert.ok(
  WORKFLOW_YAML.includes("git config user.name 'OshekharO'"),
  'workflow template must use the configured commit author',
);
assert.ok(
  WORKFLOW_YAML.includes(
    "git config user.email '95137948+OshekharO@users.noreply.github.com'",
  ),
  'workflow template must use the configured commit email',
);
assert.ok(
  !WORKFLOW_YAML.includes('gh pr create') && !WORKFLOW_YAML.includes('gh pr view'),
  'workflow must not create or update pull requests',
);
assert.ok(
  !WORKFLOW_YAML.includes('pull-requests: write'),
  'workflow token must not need pull request write access',
);
assert.ok(
  !WORKFLOW_YAML.includes('head -n 1'),
  'PR title must not use head; pipefail turns its SIGPIPE into a failure',
);
assert.ok(
  !WORKFLOW_YAML.includes('### Prompt'),
  'workflow metadata must not embed the prompt body',
);
assert.ok(
  WORKFLOW_YAML.includes('run-meta.json') &&
  WORKFLOW_YAML.includes('baseBranch: $base') &&
  WORKFLOW_YAML.includes('commitSha: $sha'),
  'workflow metadata must include the PR inputs',
);
assert.ok(
  WORKFLOW_YAML.includes('ref: ${{ inputs.branch || github.ref }}'),
  'checkout must honour the branch input',
);
assert.ok(
  WORKFLOW_YAML.includes('UPDATE_BRANCH: ${{ inputs.branch }}'),
  'commit step must receive the branch input',
);

console.log('crypto round-trip OK');
console.log('sealed box bytes:', sealed.length);
console.log('workflow template lines:', WORKFLOW_YAML.split('\n').length);