import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Close,
  Chevron,
  External,
  Folder,
  Gear,
  Github,
  Lock,
  Menu,
  Mic,
  Refresh,
  Send,
  Sparkle,
  Stop,
} from './Icons.jsx';
import Markdown from './Markdown.jsx';
import RepoOptions from './RepoOptions.jsx';
import RunPanel from './RunPanel.jsx';
import { getBranchForRepo } from '../repoBranches.js';

const SUGGESTIONS = [
  'Add input validation to the signup form',
  'Write a README with local setup steps',
  'Refactor the API client to use async/await',
  'Fix the failing test in the auth module',
];

function MessageActions({ action, onOpenSettings, onReloadOptions }) {
  if (action.type === 'open-settings') {
    return (
      <button type="button" className="message-action" onClick={onOpenSettings}>
        <Gear size={16} /> Open settings
      </button>
    );
  }
  if (action.type === 'reload-repos') {
    return (
      <button type="button" className="message-action" onClick={onReloadOptions}>
        <Refresh size={16} /> Reload repositories
      </button>
    );
  }
  return null;
}

function AssistantMessage({
  message,
  onOpenSettings,
  onReloadOptions,
  onPickRepo,
}) {
  const showOptions = Boolean(message.options);
  return (
    <div className="message message-assistant">
      <span className="message-avatar" aria-hidden="true">
        <Sparkle size={16} />
      </span>
      <div className="message-content">
        {message.content ? (
          <Markdown text={message.content} />
        ) : message.run &&
          ['queued', 'setting up', 'dispatching', 'running'].includes(message.run.phase) ? (
          <span className="assistant-thinking">Working on it…</span>
        ) : null}
        {message.run ? <RunPanel run={message.run} /> : null}
        {showOptions ? (
          <RepoOptions
            repos={message.options.repos}
            loading={message.options.loading}
            error={message.options.error}
            onPick={(repo) => onPickRepo(message.id, repo)}
            onReload={() => onReloadOptions(message.id)}
          />
        ) : null}
        {message.action ? (
          <MessageActions
            action={message.action}
            onOpenSettings={onOpenSettings}
            onReloadOptions={() => onReloadOptions(message.id)}
          />
        ) : null}
        {message.links?.length ? (
          <div className="message-links">
            {message.links.map((link) => (
              <a
                key={link.href}
                className="message-link"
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
    </div>
  );
}

function Welcome({ token, geminiKey, onOpenSettings, onDraftChange }) {
  const missingCreds = !token.trim() || !geminiKey.trim();
  return (
    <div className="welcome">
      <span className="welcome-mark" aria-hidden="true">
        <Sparkle size={30} />
      </span>
      <p className="welcome-eyebrow">Open-source Jules alternative</p>
      <h1>What should we build?</h1>
      <p className="welcome-subtitle">
        An open-source alternative to Google Jules: ask for a change and we run Gemini CLI on
        your GitHub repository through Actions. Pick a repo below or send a prompt.
      </p>

      {missingCreds ? (
        <div className="welcome-credentials">
          <p>
            <Lock size={16} />
            Add a GitHub token and a Gemini key to run tasks. They stay in this browser.
          </p>
          <button type="button" className="button button-primary" onClick={onOpenSettings}>
            <Gear size={16} /> Open settings
          </button>
        </div>
      ) : null}

      <div className="suggestions" role="list">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            role="listitem"
            className="suggestion"
            onClick={() => {
              onDraftChange(suggestion);
              window.requestAnimationFrame(() => {
                const textarea = document.querySelector('.composer-textarea');
                textarea?.focus();
              });
            }}
          >
            {suggestion}
          </button>
        ))}
      </div>

      <div className="welcome-faq">
        <h2>Frequently asked questions</h2>
        <p>Straight answers about Jules Web, how it works, and where your credentials go.</p>
        <details>
          <summary>What is Jules Web?</summary>
          <p>
            Jules Web is an open-source, self-hostable web app that turns a chat prompt into a
            GitHub change. It picks a repository, runs Gemini CLI through GitHub Actions, and
            opens a pull request or commits to a branch, then shows the run summary and links.
          </p>
        </details>
        <details>
          <summary>Is Jules Web an open-source alternative to Google Jules?</summary>
          <p>
            Yes. Jules Web is an independent open-source tool and is not affiliated with Google.
            It runs Gemini CLI in GitHub Actions with your own GitHub token and Gemini API key,
            rather than using Google's Jules service.
          </p>
        </details>
        <details>
          <summary>What do I need to use Jules Web?</summary>
          <p>
            A GitHub personal access token with access to the repository and a Gemini API key.
            The app has no user accounts or database; remembered credentials stay in this
            browser's local storage.
          </p>
        </details>
        <details>
          <summary>How does a Jules Web run work?</summary>
          <p>
            Setup stores the Gemini key as an encrypted GitHub repository secret and installs the
            workflow. Run dispatches a workflow_dispatch event; the agent edits the checkout and
            commits or opens a pull request. The app polls the run and shows the summary and links
            when it finishes.
          </p>
        </details>
        <details>
          <summary>Are my credentials and code safe with Jules Web?</summary>
          <p>
            The app has no database or server-side accounts. Your GitHub token is used per request
            and remembered credentials stay in your browser. Setup stores the Gemini key as an
            encrypted GitHub repository secret. The agent runs in GitHub Actions with your
            repository access, so review the diff and pull request before merging.
          </p>
        </details>
      </div>

      <p className="welcome-note">
        <Alert size={14} /> Jules Web can make mistakes. Review the run log and pull request
        before merging.
      </p>
    </div>
  );
}

export default function ChatView({
  chat,
  token,
  geminiKey,
  repos,
  reposState,
  draft,
  onDraftChange,
  onSend,
  onSelectRepo,
  onUpdateChat,
onPickRepo,
  onReloadOptions,
  onReloadRepos,
  onOpenSettings,
  onToggleSidebar,
  sidebarOpen,
  focusNonce,
}) {
  const [taskSettingsOpen, setTaskSettingsOpen] = useState(false);
  const composerRef = useRef(null);
  const popoverRef = useRef(null);
  const scrollRef = useRef(null);
  const wasOpen = useRef(false);
  const recognitionRef = useRef(null);
  const baseDraftRef = useRef('');
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [speechError, setSpeechError] = useState('');

  const repo = repos.find((item) => item.fullName === chat.repo) || null;
  const repoLabel = repo ? repo.fullName : chat.repo || 'Select repository';
  const rememberedBranch =
    chat.repo && !chat.branchTouched ? getBranchForRepo(chat.repo)?.branch || '' : '';
  const showBranchNote =
    Boolean(chat.repo) &&
    !chat.branchTouched &&
    Boolean(rememberedBranch) &&
    (!chat.branch || chat.branch === rememberedBranch);

  useEffect(() => {
    if (focusNonce > 0) composerRef.current?.focus();
  }, [focusNonce]);

  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 220)}px`;
  }, [draft]);

  useEffect(() => {
    if (!scrollRef.current) return undefined;
    if (!chat?.messages.length) return undefined;
    const target = scrollRef.current;
    requestAnimationFrame(() => {
      target.scrollTo({ top: target.scrollHeight, behavior: 'smooth' });
    });
  }, [chat?.messages.length, chat?.messages.at(-1)?.run?.phase, chat?.messages.at(-1)?.options]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    setSpeechSupported(Boolean(SpeechRecognition) && window.isSecureContext);
  }, []);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setListening(false);
    };
  }, [chat?.id]);

  const toggleListening = () => {
    if (listening) {
      if (recognitionRef.current) recognitionRef.current.stop();
      else setListening(false);
      return;
    }
    if (recognitionRef.current) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setListening(false);
      setSpeechError('Voice input is not supported in this browser. Try Chrome, Edge, or Safari.');
      return;
    }
    if (!window.isSecureContext) {
      setListening(false);
      setSpeechError('Voice input requires a secure connection (HTTPS or localhost).');
      return;
    }

    baseDraftRef.current = draft;
    setSpeechError('');
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';
    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      if (!event.results) return;
      let finals = '';
      let interim = '';
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript || '';
        if (result.isFinal) finals += transcript;
        else interim += transcript;
      }
      const next = `${baseDraftRef.current} ${finals}${interim}`.trim();
      baseDraftRef.current = `${baseDraftRef.current} ${finals}`.trim();
      onDraftChange(next);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };
    recognition.onerror = (event) => {
      recognitionRef.current = null;
      setListening(false);
      if (event.error === 'not-allowed') {
        setSpeechError('Microphone access was denied. Allow microphone access and try again.');
      } else if (event.error === 'no-speech') {
        setSpeechError('Did not catch any speech. Try again.');
      } else if (event.error === 'audio-capture') {
        setSpeechError('No microphone was found. Check your device settings.');
      } else if (event.error === 'network') {
        setSpeechError('Voice recognition needs a network connection. Try again.');
      } else {
        setSpeechError('Voice input stopped. Try again.');
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setSpeechError('Could not start voice input. Try again.');
    }
  };

  useEffect(() => {
    if (!taskSettingsOpen) {
      wasOpen.current = false;
      return undefined;
    }

    if (!wasOpen.current && token.trim() && reposState.status === 'idle') {
      onReloadRepos(token);
    }
    wasOpen.current = true;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') setTaskSettingsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // Reload only when the popover is opened, not on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskSettingsOpen, token]);

  useEffect(() => {
    if (!taskSettingsOpen) return undefined;
    const onMouseDown = (event) => {
      if (!popoverRef.current?.contains(event.target)) setTaskSettingsOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [taskSettingsOpen]);

  const messageList = useMemo(() => chat?.messages || [], [chat]);

  if (!chat) {
    return (
      <div className="chat-app">
        <header className="chat-header">
          <div className="chat-header-titles">
            <h1>No chat selected</h1>
            <p>Start a new chat to continue.</p>
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="chat-app">
      <header className="chat-header">
        <button
          type="button"
          className="icon-button menu-button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Close chats' : 'Open chats'}
          aria-expanded={sidebarOpen}
        >
          <Menu size={21} />
        </button>
        <div className="chat-header-titles">
          <h1>{chat.title}</h1>
          {chat.repo ? (
            <p>
              <Folder size={13} /> {repoLabel}
              {chat.branch ? (
                <>
                  <span className="header-branch-separator" aria-hidden="true"> · </span>
                  <span className="header-branch">branch {chat.branch}</span>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="chat-header-actions">
          <a
            className="icon-button"
            href="https://github.com/OshekharO/Open-Jules"
            target="_blank"
            rel="noreferrer"
            aria-label="Open GitHub repository"
          >
            <Github size={19} />
          </a>
          <button
            type="button"
            className="icon-button"
            onClick={onOpenSettings}
            aria-label="Open settings"
          >
            <Gear size={19} />
          </button>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollRef} role="log" aria-live="polite">
        {messageList.length === 0 ? (
          <Welcome
            token={token}
            geminiKey={geminiKey}
            onOpenSettings={onOpenSettings}
            onDraftChange={onDraftChange}
          />
        ) : (
          <div className="messages">
            {messageList.map((message) =>
              message.role === 'user' ? (
                <div className="message message-user" key={message.id}>
                  <div className="message-bubble">{message.content}</div>
                </div>
              ) : (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  onOpenSettings={onOpenSettings}
                  onReloadOptions={(messageId) => onReloadOptions(chat.id, messageId)}
                  onPickRepo={(messageId, repo) => onPickRepo(chat.id, messageId, repo)}
                />
              ),
            )}
          </div>
        )}

      </div>

      <div className="composer-wrap">
        <div className="composer-inner">
          {(!token.trim() || !geminiKey.trim()) ? (
            <button
              type="button"
              className="composer-credentials"
              onClick={onOpenSettings}
            >
              <Lock size={14} />
              <span>
                {!token.trim() && !geminiKey.trim()
                  ? 'Add a GitHub token and Gemini key to run tasks.'
                  : !token.trim()
                    ? 'Add a GitHub token to run tasks.'
                    : 'Add a Gemini API key to run tasks.'}
              </span>
              <span className="composer-credentials-action">Open settings</span>
            </button>
          ) : null}

          <form
            className={`composer ${taskSettingsOpen ? 'has-popover' : ''}`}
            onSubmit={(event) => {
              event.preventDefault();
              if (!listening) onSend();
            }}
          >
            <div className="composer-context">
              <button
                type="button"
                className="context-chip"
                onClick={() => setTaskSettingsOpen((value) => !value)}
                title="Task settings"
              >
                <Folder size={14} />
                {repoLabel}
                <span className="context-caret" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m8 10 4 4 4-4" />
                  </svg>
                </span>
              </button>
              <span className="context-chip static" title={`Model: ${chat.model}`}>
                {chat.model}
              </span>
              {chat.branch ? (
                <span className="context-chip static" title="Branch to update">
                  {chat.branch}
                </span>
              ) : null}
            </div>

            <textarea
              ref={composerRef}
              className="composer-textarea"
              value={draft}
              placeholder="Ask Jules Web to change your repository…"
              aria-label="Message Jules Web"
              rows={1}
              readOnly={listening}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (listening) {
                  if (event.key === 'Enter') event.preventDefault();
                  return;
                }
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  onSend();
                }
              }}
            />

            <div className="composer-bottom">
              {listening || speechError ? (
                <p
                  className={`composer-status voice-status ${listening ? 'is-listening' : 'is-error'}`}
                  role="status"
                  aria-live="polite"
                  title={speechError || undefined}
                >
                  {listening ? (
                    <>
                      <span className="voice-dot" aria-hidden="true" />
                      <span className="status-text">Listening… tap the mic to stop</span>
                    </>
                  ) : (
                    <>
                      <Alert size={13} />
                      <span className="status-text">{speechError}</span>
                    </>
                  )}
                </p>
              ) : (
                <p className="composer-hint">
                  <Lock size={13} /> Enter to send · Shift+Enter for a new line
                </p>
              )}
              <div className="composer-actions">
                <button
                  type="button"
                  className={`voice-button ${listening ? 'is-listening' : ''}`}
                  onClick={toggleListening}
                  aria-label={listening ? 'Stop voice input' : 'Use voice input'}
                  aria-pressed={listening}
                  title={
                    listening
                      ? 'Stop voice input'
                      : speechSupported
                        ? 'Use voice input'
                        : 'Voice input is not available in this browser'
                  }
                >
                  {listening ? <Stop size={18} /> : <Mic size={19} />}
                </button>
                <button
                  type="submit"
                  className="send-button"
                  disabled={!draft.trim() || listening}
                  aria-label="Send message"
                >
                  <Send size={19} />
                </button>
              </div>
            </div>
          </form>

          {taskSettingsOpen ? (
            <div className="popover" ref={popoverRef} role="dialog" aria-label="Task settings">
              <div className="popover-head">
                <h3>Task settings</h3>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setTaskSettingsOpen(false)}
                  aria-label="Close task settings"
                >
                  <Close size={17} />
                </button>
              </div>

              <div className="field">
                <label className="label" htmlFor="chat-repo">
                  Repository
                </label>
                <div className="select-wrap">
                  <select
                    id="chat-repo"
                    className="select"
                    value={chat.repo}
                    onChange={(event) => onSelectRepo(event.target.value)}
                  >
                    <option value="">
                      {reposState.status === 'loading'
                        ? 'Loading repositories...'
                        : repos.length > 0
                          ? 'Select a repository'
                          : 'No repositories loaded'}
                    </option>
                    {chat.repo && !repos.some((item) => item.fullName === chat.repo) ? (
                      <option value={chat.repo}>{chat.repo} (not loaded)</option>
                    ) : null}
                    {repos.map((item) => (
                      <option key={item.id} value={item.fullName}>
                        {item.fullName}
                        {item.private ? ' (private)' : ''}
                      </option>
                    ))}
                  </select>
                  <span className="select-caret" aria-hidden="true">
                    <Chevron size={14} />
                  </span>
                </div>
              </div>

              <div className="popover-row">
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => onReloadRepos()}
                  disabled={reposState.status === 'loading'}
                >
                  <Refresh size={14} />
                  {reposState.status === 'loading' ? 'Loading' : 'Reload'}
                </button>
                <button
                  type="button"
                  className="button button-ghost button-small"
                  onClick={onOpenSettings}
                >
                  <Gear size={14} /> Credentials
                </button>
              </div>

              {reposState.status === 'error' ? (
                <p className="settings-error">{reposState.error.message}</p>
              ) : null}
              {reposState.status === 'ready' && repos.length === 0 ? (
                <p className="empty-note">
                  This GitHub token can access no repositories. Check its repository access or
                  use a token that can read the repository.
                </p>
              ) : null}

              <div className="field">
                <label className="label" htmlFor="chat-model">
                  Model
                </label>
                <input
                  id="chat-model"
                  className="input"
                  value={chat.model}
                  onChange={(event) => onUpdateChat({ model: event.target.value })}
                  placeholder="gemini-3.5-flash-lite"
                  spellCheck="false"
                  autoComplete="off"
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="chat-branch">
                  Branch to update <span className="label-optional">optional</span>
                </label>
                <input
                  id="chat-branch"
                  className="input"
                  value={chat.branch}
                  onChange={(event) => onUpdateChat({ branch: event.target.value })}
                  placeholder="Leave blank to open a new pull request"
                  spellCheck="false"
                  autoComplete="off"
                />
                {showBranchNote ? (
                  <div className="branch-note">
                    <span>
                      {chat.branch ? 'Continuing ' : 'Last run used '}
                      <code>{rememberedBranch}</code>
                      {chat.branch ? ' from the last run.' : '. It will be used automatically.'}
                    </span>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => onUpdateChat({ branch: '', branchTouched: true })}
                    >
                      {chat.branch ? 'New branch' : 'Use new branch'}
                    </button>
                  </div>
                ) : null}
              </div>

              <p className="hint">Changes apply to the next message in this chat.</p>
            </div>
          ) : null}
        </div>

        <p className="disclaimer">
          Jules Web can make mistakes. Review the run log and pull request before merging.
        </p>
      </div>
    </div>
  );
}