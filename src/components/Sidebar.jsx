import { useEffect, useRef, useState } from 'react';
import { formatRelativeTime } from '../chats.js';
import { useI18n } from '../i18n.jsx';
import { Clock, Gear, Lock, Plus, Sparkle, Trash } from './Icons.jsx';

export default function Sidebar({
  chats,
  activeChatId,
  account,
  profile,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onOpenSettings,
  onOpenProfile,
  sidebarOpen,
  onCloseSidebar,
  chatStorageError,
}) {
  const { language, t } = useI18n();
  const sidebarRef = useRef(null);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onMouseDown = (event) => {
      if (sidebarRef.current && !sidebarRef.current.contains(event.target)) {
        onCloseSidebar();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [sidebarOpen, onCloseSidebar]);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window === 'undefined'
      ? false
      : window.matchMedia('(max-width: 900px)').matches,
  );

  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const onChange = () => setIsMobile(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onCloseSidebar();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen, onCloseSidebar]);

  return (
    <>
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'is-visible' : ''}`}
        onClick={onCloseSidebar}
        aria-hidden="true"
      />
      <aside
        ref={sidebarRef}
        className={`sidebar ${sidebarOpen ? 'is-open' : ''}`}
        aria-label={t('sidebar.history')}
        inert={isMobile && !sidebarOpen ? true : undefined}
      >
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">
            <Sparkle size={21} />
          </span>
          <span className="brand-text">
            <strong>Jules Web</strong>
            <small>{t('sidebar.brandSubtitle')}</small>
          </span>
        </div>

        <button type="button" className="new-chat" onClick={onNewChat}>
          <Plus size={18} />
          {t('sidebar.newChat')}
        </button>

        <div className="chat-list-head">
          <span>{t('sidebar.chats')}</span>
          <span>{chats.length}</span>
        </div>

        <nav className="chat-list" aria-label={t('sidebar.history')}>
          {chats.length === 0 ? (
            <p className="chat-list-empty">{t('sidebar.empty')}</p>
          ) : (
            chats.map((chat) => (
              <div
                key={chat.id}
                className={`chat-item ${chat.id === activeChatId ? 'is-active' : ''}`}
              >
                <button
                  type="button"
                  className="chat-item-main"
                  onClick={() => onSelectChat(chat.id)}
                  aria-current={chat.id === activeChatId ? 'page' : undefined}
                >
                  <span className="chat-item-title" title={chat.title}>
                    {chat.title}
                  </span>
                  <span className="chat-item-time">
                    <Clock size={12} />
                    {formatRelativeTime(chat.updatedAt, language)}
                  </span>
                </button>
                <button
                  type="button"
                  className="chat-item-delete"
                  onClick={(event) => onDeleteChat(chat.id, event)}
                  aria-label={t('sidebar.deleteChat', { title: chat.title })}
                  title={t('sidebar.deleteChatTitle')}
                >
                  <Trash size={14} />
                </button>
              </div>
            ))
          )}
        </nav>

        <div className="sidebar-footer">
          {chatStorageError ? (
            <p className="sidebar-storage-warning">{chatStorageError}</p>
          ) : null}
          {account || profile ? (
            <button type="button" className="profile-button" onClick={onOpenProfile}>
              {profile?.avatarUrl || account?.avatarUrl ? (
                <img
                  className="profile-avatar"
                  src={profile?.avatarUrl || account?.avatarUrl}
                  alt=""
                />
              ) : (
                <span className="profile-avatar profile-avatar-fallback" aria-hidden="true">
                  {(profile?.login || account?.login || '?').slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="profile-button-copy">
                <strong>{profile?.name || account?.login || profile?.login}</strong>
                <small>{profile?.login || account?.login}</small>
              </span>
            </button>
          ) : null}
          <button type="button" className="settings-button" onClick={onOpenSettings}>
            <Gear size={18} />
            {t('sidebar.settings')}
          </button>
        </div>
      </aside>
    </>
  );
}