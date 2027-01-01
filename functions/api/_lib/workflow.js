export const WORKFLOW_PATH = '.github/workflows/jules-web-agent.yml';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

// Escaped \${ keeps GitHub expression syntax literal inside a JS template string.
export const WORKFLOW_YAML = `name: Jules Web Agent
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
        default: '${DEFAULT_GEMINI_MODEL}'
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
      pull-requests: write
    env:
      # Gemini CLI refuses to run in an untrusted directory. GitHub Actions
      # checkouts are always untrusted, so mark the workspace trusted.
      GEMINI_CLI_TRUST_WORKSPACE: 'true'
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          ref: \${{ inputs.branch || github.ref }}
      - name: Run Gemini CLI
        id: run-gemini
        uses: google-github-actions/run-gemini-cli@v0
        with:
          gemini_api_key: \${{ secrets.GEMINI_API_KEY }}
          prompt: |
            You are running in a GitHub Actions checkout of this repository.
            Make the requested changes directly in the working tree. Do not commit or push; a later step commits and opens a pull request.

            Request: \${{ inputs.user_prompt }}

            When you are done, output a pull request description in this exact format:
            💡 What: <what changed>
            🎯 Why: <why it matters>
            📊 Impact: <effect on behavior or performance>
            🔬 Measurement: <how it was verified, or "Not verified">
          gemini_model: \${{ inputs.gemini_model }}
      - name: Save Gemini response
        if: always()
        env:
          SUMMARY: \${{ steps.run-gemini.outputs.summary }}
        run: printf '%s' "$SUMMARY" > gemini-response.md
      - name: Commit changes and open a pull request
        id: commit
        env:
          GH_TOKEN: \${{ github.token }}
          USER_PROMPT: \${{ inputs.user_prompt }}
          UPDATE_BRANCH: \${{ inputs.branch }}
        run: |
          set -euo pipefail

          # The action writes these into the workspace; never commit them.
          printf '%s\\n' '.gemini/' 'gemini-artifacts/' 'gha-creds-*.json' '__pycache__/' '*.pyc' 'node_modules/' 'gemini-response.md' 'run-meta.json' 'pr-body.md' >> .git/info/exclude

          if [[ -z "$(git status --porcelain)" ]]; then
            echo 'Gemini CLI made no file changes; skipping commit.'
            echo 'committed=false' >> "$GITHUB_OUTPUT"
            exit 0
          fi

          {
            if [[ -s gemini-response.md ]]; then
              cat gemini-response.md
              printf '\\n\\n'
            else
              printf '%s\\n' 'No Gemini summary was available.'
              printf '\\n\\n'
            fi
            printf 'This PR was created with [Jules Web](https://jules-web.pages.dev). Workflow run: https://github.com/%s/actions/runs/%s\\n' "$GITHUB_REPOSITORY" "$GITHUB_RUN_ID"
          } > pr-body.md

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
          git push "\${push_args[@]}"

          if [[ -n "$UPDATE_BRANCH" ]]; then
            echo "Committed to $branch."
            echo 'committed=true' >> "$GITHUB_OUTPUT"
            pr_number="$(gh pr view "$branch" --json number -q .number 2>/dev/null || true)"
            if [[ -n "$pr_number" ]]; then
              gh pr edit "$pr_number" --body-file pr-body.md
            fi
            exit 0
          fi

          # Bash substring, not \`head\`: head closes the pipe and pipefail turns
          # the resulting SIGPIPE into a step failure for large prompts.
          first_line="\${USER_PROMPT%%$'\\n'*}"
          title="Gemini CLI: \${first_line:0:72}"
          gh pr create --base "$GITHUB_REF_NAME" --head "$branch" --title "$title" --body-file pr-body.md
          echo 'committed=true' >> "$GITHUB_OUTPUT"
      - name: Write run metadata
        if: always()
        env:
          GH_TOKEN: \${{ github.token }}
          INPUT_BRANCH: \${{ inputs.branch }}
          COMMITTED: \${{ steps.commit.outputs.committed }}
        run: |
          set -euo pipefail
          if [[ -n "$INPUT_BRANCH" ]]; then
            branch="$INPUT_BRANCH"
          else
            branch="jules/run-$GITHUB_RUN_ID"
          fi
          pr_number="$(gh pr view "$branch" --json number -q .number 2>/dev/null || true)"
          committed="$COMMITTED"
          if [[ -z "$committed" ]]; then
            committed=false
          fi
          pr="$pr_number"
          if [[ -z "$pr" ]]; then
            pr=null
          fi
          pr_url=""
          if [[ -n "$pr_number" ]]; then
            pr_url="https://github.com/$GITHUB_REPOSITORY/pull/$pr_number"
          fi
          jq -n \
            --arg branch "$branch" \
            --argjson committed "$committed" \
            --argjson pr "$pr" \
            --arg pr_url "$pr_url" \
            '{branch: $branch, committed: $committed, prNumber: $pr, prUrl: (if $pr_url == "" then null else $pr_url end)}' > run-meta.json
      - name: Upload run response
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: jules-web-run
          path: |
            gemini-response.md
            run-meta.json
          if-no-files-found: warn
      `;