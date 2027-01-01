import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorDetails, postJson } from './api.js';
import { fetchAccount, redirectToLogin, signOut } from './auth.js';
import {
  clearCredentials,
  loadCredentials,
  saveCredentials,
} from './credentials.js';
import {
  createChat,
  loadActiveChatId,
  loadChats,
  makeId,
  saveActiveChatId,
  saveChats,
  titleFromPrompt,
} from './chats.js';
import { useTheme } from './theme.js';
import { getBranchForRepo, rememberBranch } from './repoBranches.js';
import ChatView from './components/ChatView.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import Sidebar from './components/Sidebar.jsx';

const POLL_INTERVAL_MS = 3000;
const MAX_WAIT_MS = 60 * 60 * 1000;
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MAX_CHATS = 100;

function withToken(payload, tokenValue) {
  return tokenValue ? { ...payload, userToken: tokenValue } : payload;
}

function createChatInRepo(
  repoFullName,
  { model, prompt, branch } = {},
) {
  const now = new Date().toISOString();
  const chat = createChat();
  chat.repo = repoFullName;
  chat.branch = branch || '';
  chat.branchTouched = false;
  chat.model = model || DEFAULT_MODEL;
  chat.title = prompt ? titleFromPrompt(prompt) : 'New chat';
  chat.updatedAt = now;

  if (prompt) {
    chat.messages = [
      { id: makeId(), role: 'user', content: prompt, createdAt: now },
      {
        id: makeId(),
        role: 'assistant',
        content: `Running in ${repoFullName}.`,
        createdAt: now,
        run: {
          phase: 'setting up',
          repo: repoFullName,
          model: chat.model,
          branch: chat.branch || null,
        },
      },
    ];
  }

  return chat;
}

export default function App() {
  const [chats, setChats] = useState(() => {
    const stored = loadChats();
    if (stored.length > 0) return stored;
    const chat = createChat();
    saveChats([chat]);
    return [chat];
  });
  const [activeChatId, setActiveChatId] = useState(() => {
    const storedId = loadActiveChatId();
    const list = loadChats();
    if (storedId && list.some((chat) => chat.id === storedId)) return storedId;
    return list[0]?.id || null;
  });

  const [stored] = useState(loadCredentials);
  const [token, setToken] = useState(stored?.token || '');
  const [geminiKey, setGeminiKey] = useState(stored?.geminiKey || '');
  const [remember, setRemember] = useState(Boolean(stored));
  const [storageError, setStorageError] = useState('');
  const [account, setAccount] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(
    () =>
      new URLSearchParams(window.location.search).get('auth_error') ===
        'signin_failed'
        ? 'Sign-in did not complete. Try again.'
        : '',
  );

  const [theme, setTheme] = useTheme();
  const [draft, setDraft] = useState('');
  const [focusNonce, setFocusNonce] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [chatStorageError, setChatStorageError] = useState('');

  const [repos, setRepos] = useState([]);
  const [reposState, setReposState] = useState({ status: 'idle', error: null });

  const requestIdRef = useRef(0);
  const setupDoneRef = useRef(new Set());
  const previousAuthKeyRef = useRef('');
  const chatsRef = useRef(chats);

  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);

  useEffect(() => {
    let cancelled = false;
    fetchAccount().then((user) => {
      if (cancelled) return;
      setAccount(user);
      setAuthLoading(false);
      if (user) setAuthError('');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveToken = account ? '' : token;
  const authKey = `${account?.id || ''}::${token}`;

  useEffect(() => {
    if (previousAuthKeyRef.current === authKey) return;
    previousAuthKeyRef.current = authKey;
    requestIdRef.current += 1;
    setRepos([]);
    setReposState({ status: 'idle', error: null });
    setupDoneRef.current.clear();
  }, [authKey]);

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === activeChatId) || chats[0] || null,
    [chats, activeChatId],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!saveChats(chats)) {
        setChatStorageError('Chat history is not being saved in this browser.');
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [chats]);

  useEffect(() => {
    if (activeChatId) saveActiveChatId(activeChatId);
  }, [activeChatId]);

  const loadRepos = useCallback(
    async (tokenValue) => {
      const value = (tokenValue ?? effectiveToken).trim();
      if (!value && !account) {
        setRepos([]);
        setReposState({ status: 'idle', error: null });
        return [];
      }

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setReposState({ status: 'loading', error: null });

      try {
        const data = await postJson('/api/repos', withToken({}, value));
        if (requestId !== requestIdRef.current) return [];
        const next = Array.isArray(data.repos) ? data.repos : [];
        setRepos(next);
        setReposState({ status: 'ready', error: null });
        return next;
      } catch (error) {
        if (requestId !== requestIdRef.current) return [];
        setReposState({ status: 'error', error: errorDetails(error) });
        return [];
      }
    },
    [effectiveToken, account],
  );

  const reloadRepos = useCallback(() => loadRepos(), [loadRepos]);

  useEffect(() => {
    if (authLoading || !account) return;
    if (reposState.status === 'idle') loadRepos();
  }, [authLoading, account, reposState.status, loadRepos]);

  const updateChat = useCallback((chatId, updater) => {
    setChats((previous) =>
      previous.map((chat) => (chat.id === chatId ? updater(chat) : chat)),
    );
  }, []);

  const replaceMessage = useCallback(
    (chatId, messageId, patch) => {
      updateChat(chatId, (chat) => ({
        ...chat,
        updatedAt: new Date().toISOString(),
        messages: chat.messages.map((message) =>
          message.id === messageId ? { ...message, ...patch } : message,
        ),
      }));
    },
    [updateChat],
  );

  const fetchRunSummary = useCallback(
    async (repoFullName, runId, tokenValue, branch) => {
      try {
        const data = await postJson('/api/run-summary', withToken({
          repo: repoFullName,
          runId,
          branch,
        }, tokenValue));
        if (!data || data.ok === false) {
          return {
            data: null,
            error: { message: 'The workflow response could not be loaded.' },
          };
        }
        return { data, error: null };
      } catch (error) {
        return { data: null, error: errorDetails(error) };
      }
    },
    [],
  );

  const fetchRunBranch = useCallback(
    async (repoFullName, runId, tokenValue, branch) => {
      try {
        const data = await postJson('/api/run-branch', withToken({
          repo: repoFullName,
          runId,
          branch,
        }, tokenValue));
        if (data && data.ok && data.branch) return data.branch;
      } catch {
        // Fall through to the summary metadata.
      }
      return null;
    },
    [],
  );

  const appendRunSummary = useCallback(
    async (chatId, repoFullName, run, tokenValue) => {
      const branch = run.branch || `jules/run-${run.id}`;
      const result = await fetchRunSummary(
        repoFullName,
        run.id,
        tokenValue,
        branch,
      );
      const data = result.data;
      const meta = data?.meta || null;
      const summary = typeof data?.summary === 'string' ? data.summary.trim() : '';

      let resolvedBranch = meta?.branch;
      if (!resolvedBranch) {
        resolvedBranch = await fetchRunBranch(repoFullName, run.id, tokenValue, branch);
      }

      if (resolvedBranch) {
        rememberBranch(repoFullName, resolvedBranch);
        updateChat(chatId, (chat) => ({
          ...chat,
          branch: resolvedBranch,
          branchTouched: false,
          updatedAt: new Date().toISOString(),
        }));
      }

      if (!summary) {
        return {
          appended: false,
          message:
            result.error?.message ||
            'The workflow response could not be loaded. Open the GitHub run for details.',
        };
      }

      const links = [];
      if (run.htmlUrl) links.push({ label: 'View the GitHub run', href: run.htmlUrl });
      if (meta?.prUrl) links.push({ label: 'View the GitHub Pull Request', href: meta.prUrl });

      const message = {
        id: makeId(),
        role: 'assistant',
        content: summary,
        createdAt: new Date().toISOString(),
        links,
        prError: meta?.prError || null,
        run: null,
      };

      updateChat(chatId, (chat) => ({
        ...chat,
        updatedAt: new Date().toISOString(),
        messages: [...chat.messages, message],
      }));

      return { appended: true };
    },
    [fetchRunSummary, fetchRunBranch, updateChat],
  );

  const pollRun = useCallback(
    async (chatId, messageId, repoFullName, runBase, tokenValue, dispatch) => {
      const startedAt = Date.now();
      let latest = null;
      let lastError = null;

      while (Date.now() - startedAt < MAX_WAIT_MS) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

        const payload = withToken({
          repo: repoFullName,
          since: dispatch.dispatchedAt,
          branch: dispatch.ref,
        }, tokenValue);
        if (latest) payload.runId = latest.id;

        try {
          const data = await postJson('/api/run-status', payload);
          if (data && data.ok === false) {
            throw new Error(data.error || 'Run status request failed.');
          }
          const run = data && data.run ? data.run : null;

          if (run) {
            latest = run;
            if (run.status === 'completed') {
              const success = run.conclusion === 'success';
              const finalRun = {
                ...runBase,
                phase: success ? 'success' : 'failure',
                run,
                error: null,
              };
              // Persist the workflow branch and append the summary before the
              // run reports success, so the next message cannot dispatch with a
              // stale/empty branch.
              const summary = await appendRunSummary(chatId, repoFullName, run, tokenValue);
              if (summary.appended) {
                replaceMessage(chatId, messageId, { run: finalRun });
              } else {
                replaceMessage(chatId, messageId, {
                  run: { ...finalRun, summaryError: summary.message },
                });
              }
              return;
            }
            replaceMessage(chatId, messageId, {
              run: { ...runBase, phase: 'running', run, error: null },
            });
          }
        } catch (error) {
          lastError = errorDetails(error);
          if (error.status === 401 || error.status === 403) {
            replaceMessage(chatId, messageId, {
              run: { ...runBase, phase: 'error', error: lastError },
            });
            return;
          }
          replaceMessage(chatId, messageId, {
            run: { ...runBase, phase: 'running', run: latest, error: lastError },
          });
        }
      }

      replaceMessage(chatId, messageId, {
        run: {
          ...runBase,
          phase: 'timeout',
          run: latest,
          error: lastError || { message: 'No run completed within the time limit.' },
        },
      });
    },
    [replaceMessage, appendRunSummary],
  );

  const dispatchTask = useCallback(
    async (chatId, messageId, prompt, model, branch, repoFullName, tokenValue, geminiKeyValue) => {
      const runBase = {
        repo: repoFullName,
        model: model || DEFAULT_MODEL,
        branch: branch || null,
      };

      const patch = (run) => replaceMessage(chatId, messageId, { run: { ...runBase, ...run } });

      patch({ phase: 'setting up', run: null, error: null });

      try {
        if (!setupDoneRef.current.has(repoFullName)) {
          const setup = await postJson('/api/setup', withToken({
            repo: repoFullName,
            geminiKey: geminiKeyValue,
          }, tokenValue));
          if (!setup || setup.ok === false) {
            throw new Error((setup && setup.error) || 'Repository setup failed.');
          }
          setupDoneRef.current.add(repoFullName);
        }

        patch({ phase: 'dispatching', run: null, error: null });

        const data = await postJson('/api/run', withToken({
          repo: repoFullName,
          prompt,
          model: model || '',
          branch: branch || '',
        }, tokenValue));
        if (!data || data.ok === false) {
          throw new Error((data && data.error) || 'Dispatch failed.');
        }
        runBase.branch = data.branch || null;

        const dispatch = {
          dispatchedAt: data.dispatchedAt,
          ref: data.ref,
        };

        patch({ phase: 'running', run: null, error: null });
        await pollRun(chatId, messageId, repoFullName, runBase, tokenValue, dispatch);
      } catch (error) {
        patch({ phase: 'error', run: null, error: errorDetails(error) });
      }
    },
    [replaceMessage, pollRun],
  );

  const reloadOptions = useCallback(
    async (chatId, messageId) => {
      const list = await loadRepos();
      const chat = chatsRef.current.find((item) => item.id === chatId);
      const message = chat && chat.messages.find((item) => item.id === messageId);
      const pending = message && message.options ? message.options.pending : null;

      replaceMessage(chatId, messageId, {
        options: {
          repos: list,
          loading: false,
          pending: pending || null,
          error:
            list.length === 0
              ? 'No repositories were returned. Check the token and try again.'
              : null,
        },
      });
    },
    [loadRepos, replaceMessage],
  );

  const handleSend = useCallback(async () => {
    const prompt = draft.trim();
    if (!prompt || !activeChat) return;

    const chat = activeChat;
    const now = new Date().toISOString();
    const rememberedBranch = chat.repo ? getBranchForRepo(chat.repo)?.branch || '' : '';
    const branch = chat.branch || (!chat.branchTouched ? rememberedBranch : '');
    if (chat.repo && branch !== chat.branch) {
      updateChat(chat.id, (current) => ({
        ...current,
        branch,
        branchTouched: false,
        updatedAt: new Date().toISOString(),
      }));
    }
    const userMessage = { id: makeId(), role: 'user', content: prompt, createdAt: now };
    const assistantMessage = {
      id: makeId(),
      role: 'assistant',
      content: '',
      createdAt: now,
      run: {
        phase: 'queued',
        repo: chat.repo || null,
        model: chat.model || DEFAULT_MODEL,
        branch: branch || null,
      },
    };

    setDraft('');
    setFocusNonce((value) => value + 1);
    updateChat(chat.id, (current) => ({
      ...current,
      title: current.title === 'New chat' ? titleFromPrompt(prompt) : current.title,
      updatedAt: now,
      messages: [...current.messages, userMessage, assistantMessage],
    }));

    if (!account && !token.trim()) {
      replaceMessage(chat.id, assistantMessage.id, {
        content:
          'This task needs GitHub access. Sign in with GitHub or add a token in Settings to run agents against your repositories.',
        action: { type: 'open-settings' },
        run: null,
      });
      return;
    }

    if (!geminiKey.trim()) {
      replaceMessage(chat.id, assistantMessage.id, {
        content:
          'This task needs a Gemini API key. Add it in Settings to run agents against your repositories.',
        action: { type: 'open-settings' },
        run: null,
      });
      return;
    }

    if (!chat.repo) {
      const list = await loadRepos();
      if (list.length === 0) {
        const subject = account ? 'This account' : 'This token';
        const detail =
          reposState.status === 'error'
            ? ` Could not load repositories: ${reposState.error.message} Check GitHub access and try again.`
            : account
              ? ' This account can access no repositories. Install the Jules Web GitHub App on a repository, then reload.'
              : ' This token can access no repositories. Check its repository access, then reload.';
        replaceMessage(chat.id, assistantMessage.id, {
          content: `${subject} cannot select a repository.${detail}`,
          action: { type: 'reload-repos' },
          run: null,
        });
        return;
      }

      replaceMessage(chat.id, assistantMessage.id, {
        content: 'Which repository should I run this in?',
        options: {
          repos: list,
          pending: { prompt, model: chat.model, branch },
          loading: false,
          error: null,
        },
        run: null,
      });
      return;
    }

    if (reposState.status === 'ready' && !repos.some((item) => item.fullName === chat.repo)) {
      const list = await loadRepos();
      if (!list.some((item) => item.fullName === chat.repo)) {
        replaceMessage(chat.id, assistantMessage.id, {
          content: account
            ? 'That repository is no longer available for this account. Choose a repository to continue. Choosing another repository starts a new chat.'
            : 'That repository is no longer available for this token. Choose a repository to continue. Choosing another repository starts a new chat.',
          options: {
            repos: list,
            pending: { prompt, model: chat.model, branch },
            loading: false,
            error: list.length === 0 ? 'No repositories were returned.' : null,
          },
          run: null,
        });
        return;
      }
    }

    await dispatchTask(
      chat.id,
      assistantMessage.id,
      prompt,
      chat.model,
      branch,
      chat.repo,
      effectiveToken,
      geminiKey.trim(),
    );
  }, [
    activeChat,
    draft,
    token,
    account,
    geminiKey,
    repos,
    reposState,
    loadRepos,
    dispatchTask,
    replaceMessage,
    updateChat,
  ]);

  const handlePickRepo = useCallback(
    async (chatId, messageId, repo) => {
      const chat = chatsRef.current.find((item) => item.id === chatId);
      const message = chat && chat.messages.find((item) => item.id === messageId);
      const pending = message && message.options ? message.options.pending : null;
      if (!pending) return;

      const branch = getBranchForRepo(repo.fullName)?.branch || '';

      if (chat.repo && chat.repo !== repo.fullName) {
        const nextChat = createChatInRepo(repo.fullName, {
          model: pending.model,
          prompt: pending.prompt,
          branch,
        });
        setChats((previous) => [nextChat, ...previous].slice(0, MAX_CHATS));
        setActiveChatId(nextChat.id);
        saveActiveChatId(nextChat.id);
        if (window.matchMedia('(max-width: 900px)').matches) setSidebarOpen(false);

        await dispatchTask(
          nextChat.id,
          nextChat.messages[1].id,
          pending.prompt,
          pending.model,
          branch,
          repo.fullName,
          effectiveToken,
          geminiKey.trim(),
        );
        return;
      }

      updateChat(chatId, (current) => ({
        ...current,
        repo: repo.fullName,
        branch,
        branchTouched: false,
        updatedAt: new Date().toISOString(),
        messages: current.messages.map((item) =>
          item.id === messageId
            ? {
                ...item,
                content: `Running in ${repo.fullName}.`,
                options: null,
                run: {
                  phase: 'setting up',
                  repo: repo.fullName,
                  model: pending.model,
                  branch: branch || null,
                },
              }
            : item,
        ),
      }));

      await dispatchTask(
        chatId,
        messageId,
        pending.prompt,
        pending.model,
        branch,
repo.fullName,
        effectiveToken,
        geminiKey.trim(),
      );
    },
    [dispatchTask, token, account, effectiveToken, geminiKey, updateChat],
  );

  const handleUpdateChat = useCallback(
    (patch) => {
      if (!activeChat) return;
      updateChat(activeChat.id, (chat) => {
        const next = { ...chat, ...patch };
        if (Object.prototype.hasOwnProperty.call(patch, 'branch')) {
          if (patch.branchTouched === true) next.branchTouched = true;
          else if (patch.branchTouched === false) next.branchTouched = false;
          else next.branchTouched = patch.branch !== chat.branch;
        }
        return { ...next, updatedAt: new Date().toISOString() };
      });
    },
    [activeChat, updateChat],
  );

  const handleSelectRepo = useCallback(
    (fullName) => {
      if (!activeChat || !fullName) return;
      const branch = getBranchForRepo(fullName)?.branch || '';

      if (activeChat.repo && activeChat.repo !== fullName) {
        const nextChat = createChatInRepo(fullName, { model: activeChat.model, branch });
        setChats((previous) => [nextChat, ...previous].slice(0, MAX_CHATS));
        setActiveChatId(nextChat.id);
        saveActiveChatId(nextChat.id);
        if (window.matchMedia('(max-width: 900px)').matches) setSidebarOpen(false);
        return;
      }

      updateChat(activeChat.id, (chat) => ({
        ...chat,
        repo: fullName,
        branch,
        branchTouched: false,
        updatedAt: new Date().toISOString(),
      }));
    },
    [activeChat, updateChat],
  );

  const handleNewChat = useCallback(() => {
    const chat = createChat();
    setChats((previous) => [chat, ...previous].slice(0, MAX_CHATS));
    setActiveChatId(chat.id);
    saveActiveChatId(chat.id);
    if (window.matchMedia('(max-width: 900px)').matches) setSidebarOpen(false);
    setDraft('');
    setFocusNonce((value) => value + 1);
  }, []);

  const handleSelectChat = useCallback((id) => {
    setActiveChatId(id);
    saveActiveChatId(id);
    const isDesktop = window.matchMedia('(min-width: 900px)').matches;
    if (!isDesktop) setSidebarOpen(false);
    if (isDesktop) {
      setFocusNonce((value) => value + 1);
    }
  }, []);

  const handleDeleteChat = useCallback(
    (chatId) => {
      const remaining = chats.filter((chat) => chat.id !== chatId);
      if (remaining.length === 0) {
        const chat = createChat();
        setChats([chat]);
        setActiveChatId(chat.id);
        saveActiveChatId(chat.id);
        return;
      }
      setChats(remaining);
      if (activeChatId === chatId) {
        const next = remaining[0];
        setActiveChatId(next.id);
        saveActiveChatId(next.id);
      }
    },
    [chats, activeChatId],
  );

  const openSettings = useCallback(() => {
    if (window.matchMedia('(max-width: 900px)').matches) setSidebarOpen(false);
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsNotice('');
  }, []);

  const handleSaveSettings = useCallback(
    ({ token: nextToken, geminiKey: nextKey, remember: nextRemember }) => {
      const trimmedKey = nextKey.trim();
      const tokenProvided = typeof nextToken === 'string';
      const trimmedToken = tokenProvided ? nextToken.trim() : token;
      const tokenChanged = tokenProvided && trimmedToken !== token;

      setGeminiKey(trimmedKey);
      setRemember(nextRemember);
      if (tokenProvided) setToken(trimmedToken);

      if (nextRemember) {
        const saved = saveCredentials({ token: trimmedToken, geminiKey: trimmedKey });
        if (saved) setStorageError('');
        else {
          setStorageError(
            'This browser blocked local storage, so the credentials were not saved.',
          );
        }
      } else {
        clearCredentials();
        setStorageError('');
      }

      if (tokenChanged) {
        requestIdRef.current += 1;
        setRepos([]);
        setReposState({ status: 'idle', error: null });
        setupDoneRef.current.clear();
      }

      setSettingsNotice('Settings saved.');
    },
    [token],
  );

  const handleSignOut = useCallback(() => {
    signOut().then(() => {
      setAccount(null);
      setToken('');
      if (remember) saveCredentials({ token: '', geminiKey });
      else clearCredentials();
      setRemember(false);
      setStorageError('');
      requestIdRef.current += 1;
      setRepos([]);
      setReposState({ status: 'idle', error: null });
      setupDoneRef.current.clear();
      setSettingsNotice('Signed out.');
    });
  }, [remember, geminiKey]);

  const handleForgetCredentials = useCallback(() => {
    if (account) return;
    clearCredentials();
    setToken('');
    setGeminiKey('');
    setRemember(false);
    setStorageError('');
    requestIdRef.current += 1;
    setRepos([]);
    setReposState({ status: 'idle', error: null });
    setupDoneRef.current.clear();
    setSettingsNotice('Credentials forgotten.');
  }, []);

  const handleClearChats = useCallback(() => {
    const chat = createChat();
    setChats([chat]);
    setActiveChatId(chat.id);
    saveActiveChatId(chat.id);
    setSettingsNotice('Chat history cleared.');
  }, []);

  const handleThemeChange = useCallback((next) => setTheme(next), [setTheme]);

  return (
    <div className={`app-shell ${sidebarOpen ? '' : 'sidebar-closed'}`}>
      <Sidebar
        chats={chats}
        activeChatId={activeChat?.id || null}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
        onDeleteChat={handleDeleteChat}
        onOpenSettings={openSettings}
        sidebarOpen={sidebarOpen}
        onCloseSidebar={() => setSidebarOpen(false)}
        chatStorageError={chatStorageError}
      />

      <div className="app-main">
        {authError ? (
          <div className="auth-banner" role="status">
            <span>{authError}</span>
            <button type="button" className="button button-secondary" onClick={() => redirectToLogin()}>
              Try again
            </button>
          </div>
        ) : null}
        <ChatView
          chat={activeChat}
          token={token}
          account={account}
          geminiKey={geminiKey}
          repos={repos}
          reposState={reposState}
          draft={draft}
          onDraftChange={setDraft}
          onSend={handleSend}
          onSelectRepo={handleSelectRepo}
          onUpdateChat={handleUpdateChat}
          onPickRepo={handlePickRepo}
          onReloadOptions={reloadOptions}
          onReloadRepos={reloadRepos}
          onOpenSettings={openSettings}
          onToggleSidebar={() => setSidebarOpen((value) => !value)}
          sidebarOpen={sidebarOpen}
          focusNonce={focusNonce}
        />
      </div>

      {settingsOpen ? (
        <SettingsModal
          token={account ? '' : token}
          account={account}
          geminiKey={geminiKey}
          remember={remember}
          theme={theme}
          chatCount={chats.length}
          storageError={storageError}
          notice={settingsNotice}
          onClose={closeSettings}
          onSave={handleSaveSettings}
          onForget={handleForgetCredentials}
          onSignIn={() => redirectToLogin()}
          onSignOut={handleSignOut}
          onThemeChange={handleThemeChange}
          onClearChats={handleClearChats}
        />
      ) : null}
    </div>
  );
}