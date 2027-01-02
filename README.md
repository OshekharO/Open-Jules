# Jules Web

Jules Web runs Gemini CLI on a GitHub repository through GitHub Actions. Each user can sign in with the Jules Web GitHub App (OAuth) or paste a fine-grained token, plus provide a Gemini API key. The server keeps the session and encrypts the GitHub connection token in D1; the Gemini key is stored as an encrypted repository secret.

## What it does

1. Sign in with GitHub (or paste a fine-grained token) and add a Gemini API key. Tick **Remember on this device** if you want the Gemini key to survive a refresh or a browser restart. A signed-in GitHub token is stored encrypted on the server and is not kept in the browser.
2. Choose a language in **Settings**. The interface uses that language, and the agent workflow writes the run summary prose in that language too.
3. Pick a repository and run **Setup repo**. This writes the encrypted `GEMINI_API_KEY` repository secret and installs `.github/workflows/jules-web-agent.yml` on the repository's default branch.
4. Write a prompt, optionally choose a model and an existing branch, and run **Run task**. The workflow edits the checkout and commits or pushes. The app polls the run until it finishes, then creates or updates the pull request and links to it and its log.

Each chat is locked to the repository selected in it. Choosing a different repository in a chat starts a new chat with that repository; existing chats are left unchanged.

## Stack

- Cloudflare Pages with Pages Functions (`functions/api/`), deployed as a static frontend plus a Worker.
- React 19 and Vite for the frontend.
- Cloudflare D1 for users, encrypted GitHub connections, sessions, and OAuth state.
- GitHub App OAuth (PKCE) for sign-in, with optional manual fine-grained tokens.
- `tweetnacl` and `blakejs` for LibSodium `crypto_box_seal` in the Workers runtime.
- No KV. Remembered Gemini keys live only in the browser's `localStorage` when the user opts in.

## How it works

`/api/auth/login` and `/api/auth/callback` handle GitHub App OAuth, and `/api/auth/me` / `/api/auth/logout` manage the session. `/api/repos` lists the repositories the token can reach. `/api/setup` writes the Gemini key as an encrypted repository secret and installs the workflow file. `/api/run` dispatches the workflow, `/api/run-status` reports the run, and `/api/run-summary` downloads the run artifact, reads its metadata, and creates or updates the pull request.

```
Browser (React state, plus localStorage when remembered)
  POST /api/repos   -> GET    /user/repos
  POST /api/setup   -> GET    /repos/{owner}/{repo}
                    -> GET    /repos/{owner}/{repo}/actions/secrets/public-key
                    -> seal  GEMINI_API_KEY with crypto_box_seal
                    -> PUT    /repos/{owner}/{repo}/actions/secrets/GEMINI_API_KEY
                    -> GET    /repos/{owner}/{repo}/contents/.github/workflows/jules-web-agent.yml
                    -> PUT    /repos/{owner}/{repo}/contents/.github/workflows/jules-web-agent.yml
  POST /api/run     -> GET    /repos/{owner}/{repo}
                    -> POST   /repos/{owner}/{repo}/actions/workflows/jules-web-agent.yml/dispatches
  POST /api/run-status
                    -> GET    /repos/{owner}/{repo}/actions/workflows/jules-web-agent.yml/runs
                    -> GET    /repos/{owner}/{repo}/actions/runs/{run_id}
  POST /api/run-summary
                    -> GET    /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts
                    -> GET    {artifact archive URL}   (no GitHub token)
                    -> GET|PATCH|POST /repos/{owner}/{repo}/pulls[...]

`workflow_dispatch` answers `204 No Content` on success, not `200`. The function treats both as success and returns GitHub's error body unchanged when the dispatch fails.

## Prerequisites

- Node.js 22.12 or newer. Wrangler 4 refuses to run on Node 20.
- A Cloudflare account and `npx wrangler login`.
- A GitHub fine-grained personal access token.
- A Gemini API key.

## Run locally

```bash
npm install
npm run dev:pages
```

This builds the frontend and serves the UI and Pages Functions together at `http://127.0.0.1:8788`.

For frontend-only iteration, run the two halves separately:

```bash
npm run build
npx wrangler pages dev dist --port 8788   # API on :8788
npm run dev                               # Vite on :5173, proxies /api to :8788
```

## Deploy to Cloudflare Pages

```bash
npx wrangler login
npx wrangler pages project create jules-web --production-branch main
npm run deploy
```

`npm run deploy` builds `dist/` and uploads it with Wrangler, using the `jules-web` Pages project name from `package.json`. Create the project once. To deploy through the Cloudflare dashboard instead, connect the repository and set:

- Build command: `npm run build`
- Build output directory: `dist`

The `functions/` directory is picked up automatically. `public/_routes.json` limits Function invocation to `/api/*`, so static assets are served without a Function charge.

## Automatic deployment

`.github/workflows/deploy.yml` builds `dist/` and deploys it on every push to `main`, on pull requests targeting `main`, and on manual runs.

Add a Cloudflare API token as a repository secret first:

1. In the Cloudflare dashboard, create an API token with the **Cloudflare Pages: Edit** permission for the account that owns the project.
2. In GitHub, open Settings, Secrets and variables, Actions, and add `CLOUDFLARE_API_TOKEN`.

The workflow creates the `jules-web` Pages project on its first run, then deploys to it. To create the project yourself, run `npx wrangler pages project create jules-web --production-branch main` once, or use the Cloudflare dashboard under Workers & Pages, Create, Pages, Upload assets. The project must exist before the first deploy; otherwise Wrangler exits with "The Pages project does not exist".

Pushes to `main` deploy to the project's production branch. Pull requests create preview deployments named after the source branch. Fork pull requests do not receive repository secrets, so their deploy step fails by design.

The workflow uses `npm ci` and `npx wrangler`, so the Wrangler version comes from `devDependencies` instead of a global install. The `environment.url` in the workflow points at the default `https://jules-web.pages.dev`; change it if the project uses a custom domain.

## GitHub App install (sign-in mode)

When you sign in with the GitHub App, the app must be installed on each repository you use. Open `https://github.com/apps/jules-web-cf/installations/new`, choose `OshekharO/Ganesh-Dham` (or choose **Only select repositories** and pick it), and approve the app permissions: Metadata read, Contents read/write, Actions read/write, Secrets read/write, Workflows read/write, and Pull requests read/write.

If setup fails with `403 Resource not accessible by integration` while fetching the Actions public 
key, the app is not installed on that repository, the repository is not selected in the installation, 
Actions is disabled for the repository, or the app's Actions/Secrets permissions have not been approved. 
Install or select the repository, open `https://github.com/settings/installations`, choose **Jules Web 
CF**, approve any new permissions, and enable **Actions** under the repository's Settings, Actions, 
General. Then retry; if it persists, sign out and sign in again to refresh the app authorization.

## GitHub token permissions (manual mode)

Create the token under GitHub Settings, Developer settings, Personal access tokens, Fine-grained tokens. Set repository access to **Only select repositories** and pick the repositories you want to use.

| Permission | Access | Why it is needed |
| --- | --- | --- |
| Metadata | Read-only | Lists the repositories the token can reach. |
| Contents | Read and write | Reads the current workflow file `sha`, writes the workflow file, and pushes commits. |
| Pull requests | Read and write | Creates the pull request and updates its title/body after the run. |
| Workflows | Read and write | GitHub requires this for any write under `.github/workflows/`. |
| Actions | Read and write | Writes the `GEMINI_API_KEY` secret and dispatches the workflow. |
| Secrets | Read and write | Stores the encrypted Gemini key as a repository secret. |

GitHub returns `403` when a permission is missing. The UI shows the failing step and GitHub's raw response body, so the missing permission is visible without guessing.

## Installed workflow

The installed workflow is `.github/workflows/jules-web-agent.yml`:

```yaml
name: Jules Web Agent
on:
  workflow_dispatch:
    inputs:
      user_prompt:
        description: 'Prompt for Gemini CLI'
        required: true
        type: string
      gemini_model:
        description: 'Gemini model to run'
        required: false
        default: 'gemini-3.5-flash-lite'
        type: string
      branch:
        description: 'Existing branch to update (blank opens a new PR)'
        required: false
        default: ''
        type: string
jobs:
  run-gemini:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    env:
      # Gemini CLI refuses to run in an untrusted directory. GitHub Actions
      # checkouts are always untrusted, so mark the workspace trusted.
      GEMINI_CLI_TRUST_WORKSPACE: 'true'
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          ref: ${{ inputs.branch || github.ref }}
      - uses: google-github-actions/run-gemini-cli@v0
        with:
          gemini_api_key: ${{ secrets.GEMINI_API_KEY }}
          prompt: |
            You are running in a GitHub Actions checkout of this repository.
            Make the requested changes directly in the working tree. Do not commit or push; a later step commits and the app creates the pull request.

            Request: ${{ inputs.user_prompt }}
          gemini_model: ${{ inputs.gemini_model }}
      - name: Commit changes
        id: commit
        env:
          USER_PROMPT: ${{ inputs.user_prompt }}
          UPDATE_BRANCH: ${{ inputs.branch }}
        run: |
          set -euo pipefail

          # The action writes these into the workspace; never commit them.
          printf '%s\n' '.gemini/' 'gemini-artifacts/' 'gha-creds-*.json' '__pycache__/' '*.pyc' 'node_modules/' 'gemini-response.md' 'run-meta.json' >> .git/info/exclude

          if [[ -z "$(git status --porcelain)" ]]; then
            echo 'Gemini CLI made no file changes; skipping commit.'
            echo 'committed=false' >> "$GITHUB_OUTPUT"
            exit 0
          fi

          git config user.name 'OshekharO'
          git config user.email '95137948+OshekharO@users.noreply.github.com'

          if [[ -n "$UPDATE_BRANCH" ]]; then
            branch="$UPDATE_BRANCH"
            git checkout "$branch"
            push_args=(origin "$branch")
          else
            branch="jules/run-$GITHUB_RUN_ID"
            git checkout -b "$branch"
            push_args=(--set-upstream origin "$branch")
          fi

          git add -A
          git commit -m "Apply Gemini CLI changes from run $GITHUB_RUN_ID [skip ci]"
          git push "${push_args[@]}"
          echo "Committed to $branch."
          echo 'committed=true' >> "$GITHUB_OUTPUT"
      - name: Write run metadata
        if: always()
        env:
          INPUT_BRANCH: ${{ inputs.branch }}
          COMMITTED: ${{ steps.commit.outputs.committed }}
          USER_PROMPT: ${{ inputs.user_prompt }}
          BASE_BRANCH: ${{ github.default_branch }}
        run: |
          set -euo pipefail
          if [[ -n "$INPUT_BRANCH" ]]; then
            branch="$INPUT_BRANCH"
          else
            branch="jules/run-$GITHUB_RUN_ID"
          fi
          committed="$COMMITTED"
          if [[ -z "$committed" ]]; then
            committed=false
          fi
          first_line="${USER_PROMPT%%$'\n'*}"
          title="Gemini CLI: ${first_line:0:72}"
          commit_sha="$(git rev-parse HEAD)"
          jq -n \
            --arg branch "$branch" \
            --argjson committed "$committed" \
            --arg title "$title" \
            --arg base "$BASE_BRANCH" \
            --arg sha "$commit_sha" \
            --argjson pr null \
            --arg pr_url "" \
            --argjson run_id "$GITHUB_RUN_ID" \
            '{branch: $branch, committed: $committed, prNumber: $pr, prUrl: (if $pr_url == "" then null else $pr_url end), title: $title, baseBranch: $base, commitSha: $sha, runId: $run_id}' > run-meta.json
```

### Commit and pull request behavior

The commit step runs after the CLI and pushes the branch. It does not create or update a pull request. After the run finishes, the web app reads `run-meta.json` from the workflow artifact and creates the pull request, or updates the existing pull request for that head branch, using the GitHub token the user authorized.

- With **Branch to update** blank, the workflow pushes `jules/run-<run id>`; the app creates a pull request against the default branch.
- With **Branch to update** set to a pull request's head branch, the workflow pushes that branch; the app finds the existing pull request and refreshes its title and body, or creates one if it no longer exists.
- If the CLI made no changes, the commit step exits without committing and the app skips pull request creation.
- The workflow keeps `contents: write` for the commit and push. It does not need `pull-requests: write` because pull request creation and updates use the token in `/api/run-summary`.

The commit step excludes `.gemini/`, `gemini-artifacts/`, `gha-creds-*.json`, `__pycache__/`, `*.pyc`, `node_modules/`, `gemini-response.md`, and `run-meta.json` so the action's files, build artifacts, and metadata are never committed.

### Model

The `gemini_model` input defaults to `gemini-3.5-flash-lite`. Gemini 2.5 Flash is deprecated and Google routes it to this model from December 1, 2026, so pinning the replacement avoids the deprecation path. The web UI's **Model** field overrides it per run; leave the field blank to use the default. You can also override it from the Actions tab's **Run workflow** form, or by sending `inputs.gemini_model` to the dispatch API.

### Workspace trust

The `GEMINI_CLI_TRUST_WORKSPACE` environment variable is required. Every `actions/checkout` workspace is untrusted, and Gemini CLI 0.68 refuses to start there. The env var applies to the whole job, including the action's internal step, so the action needs no extra input.

### Dispatch ref

The workflow file must exist on the repository's default branch for `workflow_dispatch` to find it. Setup writes it there, and Run always dispatches with `ref` set to that same branch, so the workflow that executes is the current one on the default branch even when it updates an older pull request branch. **Branch to update** only selects what the job checks out and commits to. If you install the file manually on another branch, dispatch returns `404`.

### Action version

`run-gemini-cli` is pre-1.0, so its moving major tag is `v0` and there is no `v1`. `v0` currently resolves to `v0.1.22`; pin that exact tag if you want a fixed version. The template uses the action's `gemini_api_key`, `prompt`, and `gemini_model` inputs.

## Security model

- Credentials live in React state and are sent as JSON request bodies to this app's own `/api/*` routes. They are never written to URLs, logs, KV, or D1.
- **Remember on this device** is off by default. When it is on, the app writes both values to `localStorage` under `jules-web.credentials.v1` as plain JSON so they survive a refresh or a browser restart; **Forget** removes that entry and clears the fields. Nothing is written unless the box is ticked.
- That stored copy is plain text, so any script running on the origin can read it. The bundle ships no third-party scripts, but the option should stay off on shared machines.
- The functions keep the token and key in request-scoped variables and discard them when the response is returned. Responses never echo either credential.
- The Gemini key is not sent to GitHub as plaintext. The function fetches the repository's Actions public key, seals the value with LibSodium `crypto_box_seal` (X25519 plus XSalsa20-Poly1305 with a BLAKE2b derived nonce), base64 encodes it, and sends `{ encrypted_value, key_id }`.
- The app operator still terminates TLS and can observe request bodies, which is true of any proxy that forwards user credentials. Do not add request logging to these functions.

`libsodium-wrappers` is deliberately not used: it loads WASM, which has a history of failing in the Workers runtime. `tweetnacl` and `blakejs` are pure JavaScript and run in workerd. `npm run test:crypto` proves the sealed box round trip in Node.

## API reference

All routes are `POST` with a JSON body. The GitHub token is only accepted in the body, never in a URL.

### `POST /api/repos`

```json
{ "userToken": "github_pat_..." }
```

Returns `{ ok: true, repos: [{ id, name, fullName, owner, private, defaultBranch, htmlUrl, archived }] }`. The function reads up to five pages of 100 repositories, so at most 500 are returned.

`GET /api/repos` with an `x-github-token` header returns the same payload. The UI uses POST so the token never appears in a URL. Other methods return `405`.

### `POST /api/setup`

```json
{ "repo": "owner/name", "userToken": "github_pat_...", "geminiKey": "AIza..." }
```

Returns:

```json
{
  "ok": true,
  "repo": "owner/name",
  "defaultBranch": "main",
  "workflowPath": ".github/workflows/jules-web-agent.yml",
  "steps": { "secret": "created", "workflow": "created" }
}
```

Each step is `created` or `updated`. On failure the response carries `error`, `step`, `githubStatus`, `githubMessage`, and `githubBody`.

### `POST /api/run`

```json
{ "repo": "owner/name", "prompt": "...", "userToken": "github_pat_...", "model": "gemini-3.5-flash-lite", "branch": "jules/run-123" }
```

`model` is optional. It must match `^[A-Za-z0-9._:-]+$` and be at most 100 characters. When it is blank or omitted, the request sends no `gemini_model` input, so the workflow's default applies.

`branch` is optional. When set, it is forwarded as the `branch` dispatch input, and the workflow checks that branch out, commits on it, and pushes, which updates its pull request. It must be a branch name, not a full ref: `refs/...`, values over 255 characters, names containing `..`, names ending in `/`, and names starting with `-` are rejected, and so is the repository's default branch. When blank or omitted, the response's `branch` is `null`.

The response returns `{ ok: true, repo, ref, model, branch, workflowPath, dispatchedAt }` after GitHub answers `204`. `model` is the value sent, or the workflow default when the field is blank. `dispatchedAt` is the time the dispatch was accepted, and the client passes it to `/api/run-status` to find the run. Failures use the same shape as `/api/setup`.

The response returns as soon as the dispatch is accepted. The workflow then runs the CLI and, if it changed files, commits to the supplied `branch` or pushes `jules/run-<run id>`. It does not create the pull request; `/api/run-summary` does that after the run finishes. The commit log is printed in the Actions run log; the API does not wait for the commit.

### `POST /api/run-status`

```json
{ "repo": "owner/name", "userToken": "github_pat_...", "since": "2026-11-13T06:40:00.000Z", "runId": 43373690605, "branch": "main" }
```

`runId` and `branch` are optional. With `runId`, the function reads that single run. Without it, the function lists the workflow's `workflow_dispatch` runs on `branch` (when given) and returns the newest one created at or after `since`. `since` is the dispatch timestamp; a 30 second skew allowance covers clock differences between the Pages host and GitHub.

Returns `{ ok: true, run: { id, status, conclusion, event, headBranch, displayName, htmlUrl, createdAt, updatedAt } }`, or `{ ok: true, run: null }` when no run has appeared yet. The client polls every ten seconds until `status` is `completed`, then reports `success` or `failure` and links to the run. Failures use the same shape as `/api/setup`.

## Tests

```bash
npm test
```

- `scripts/verify-crypto.mjs` seals a message, opens it with the recipient secret key, checks the base64 round trip, and asserts the workflow template kept its GitHub expressions, the `branch` input, the `ref` checkout, both push paths, and the run metadata fields. It also asserts the workflow no longer creates or updates pull requests with `gh`.
- `scripts/verify-api.mjs` mocks the GitHub API, runs `onRequestPost` for setup, run, and run status, decrypts the `encrypted_value` that setup sends, checks the workflow PUT carries `sha` only when the file exists, checks the model input is forwarded when set and omitted when blank, rejects a malformed model, checks that `branch` is forwarded and that bad branch names, `refs/...`, and the default branch are rejected, checks that a GitHub `403` body reaches the client unchanged, and checks that run status finds the newest dispatch after `since`, ignores older runs, filters by branch, reads a run by id, rejects malformed payloads, and passes a `403` through.
- `scripts/verify-run-summary.mjs` builds ZIP artifacts and mocks GitHub to check the summary response, artifact downloads without a token, metadata PR short-circuiting, existing PR updates, PR creation with the metadata base branch, skipped PRs when there is no commit, and PR failures that still return the summary.
- `scripts/verify-auth.mjs` covers the OAuth PKCE flow, encrypted token storage, hashed sessions, single-use OAuth state, session-authenticated API routes, manual token fallback, logout, and invalid sessions.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `401 Bad credentials` | The token is wrong, expired, or revoked. |
| `403` on listing repositories | The token was not granted access to any repository, or Metadata is missing. |
| `403` on setup, step `fetch the repository Actions public key` | The app is not installed or not selected on the repository, Actions is disabled for the repository, or the app's Actions/Secrets permissions are not approved. |
| `403` on setup, step `write the GEMINI_API_KEY repository secret` | Secrets read/write is missing. |
| `403` on setup, step `write the workflow file` | Contents or Workflows read/write is missing. |
| `403` on run, step `dispatch the workflow` | Actions read/write is missing. |
| `404` on run | The workflow file is not on the default branch, or the token cannot read Actions. |
| Run fails at `Run actions/checkout@v4` with `couldn't find remote ref` | **Branch to update** points at a branch that does not exist or was deleted. Leave it blank or use an existing branch. |
| `422` on setup | The workflow file changed on GitHub between the read and the write. Run Setup repo again. |
| `Gemini CLI is not running in a trusted directory` in the run log | The installed workflow predates the `GEMINI_CLI_TRUST_WORKSPACE` job env. Run Setup repo again, or add that env var to the job by hand. |
| `503 ... This model is currently experiencing high demand` after 10 retries | Google's side is out of capacity. The CLI already retried for about five minutes. Re-run the workflow; the template already uses `gemini-3.5-flash-lite` for this reason. |

## Project layout

```
.github/workflows/deploy.yml  Builds and deploys this project to Cloudflare Pages
functions/
  api/
    _crypto.js        LibSodium sealed box (not routed)
    _lib/http.js      GitHub fetch, errors, base64 helpers (not routed)
    _lib/workflow.js  Workflow template (not routed)
    _lib/pull-request.js  Creates or updates the run's pull request (not routed)
    _lib/zip.js       Minimal ZIP reader for run artifacts (not routed)
    repos.js          POST /api/repos
    setup.js          POST /api/setup
    run.js            POST /api/run
    run-status.js     POST /api/run-status
    run-summary.js    POST /api/run-summary (artifact summary, metadata, and PR create/update)
public/
  _routes.json        Limits Function invocation to /api/*
  og.png              1200x630 social card
  robots.txt          Crawler rules and sitemap URL
  sitemap.xml         Canonical URL
  llms.txt            Summary for AI/answer crawlers
src/
  App.jsx             Chat state, polling, branch reuse, and request handling
  api.js              fetch wrapper and error details
  chats.js            Chat storage and normalization
  credentials.js      Optional localStorage persistence for credentials
  repoBranches.js     Per-repo remembered branches (localStorage)
  theme.js            Theme state and persistence
  components/         ChatView, RunPanel, RepoOptions, SettingsModal, Sidebar, Icons, Markdown
  styles.css
scripts/              Crypto, API, and credential verification
wrangler.toml         Pages project config
```

Files and directories under `functions/` that start with an underscore are not routed by Pages. `GET /api/_crypto` falls back to the SPA, which is the expected behavior.

## Limits

- This is v1: run status polling covers the run itself, not the live log. The UI polls every ten seconds until the run completes, then links to the run log for the step output.
- **Remember on this device** writes the Gemini key to `localStorage` in plain text. Leave it off on shared machines; it is off by default. A signed-in GitHub token is never stored in the browser.
- The workflow commits or pushes a branch; it does not open or update a pull request. The app creates or updates the pull request after the run finishes.
- The GitHub token is scoped to whatever the user grants it. The app asks for the six permissions above and nothing else.
- The frontend sends credentials over the same origin, so a deployed instance needs HTTPS, which Cloudflare Pages provides by default.
