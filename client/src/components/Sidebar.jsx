import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../context/ChatContext";
import { getSocket } from "../socket";
import GroupChatModal from "./GroupChatModal";

export const getChatTitle = (chat, currentUser) => {
  if (!chat) return "";
  if (chat.isGroupChat) return chat.chatName;
  const other = chat.users.find((u) => u._id !== currentUser?._id);
  return other ? other.name : "Chat";
};

const getChatAvatar = (chat, currentUser) => {
  if (chat.isGroupChat) return null;
  const other = chat.users.find((u) => u._id !== currentUser?._id);
  return other?.avatar;
};

const Sidebar = () => {
  const { user, logout } = useAuth();
  const { chats, setChats, selectedChat, setSelectedChat, onlineUsers } = useChat();
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [error, setError] = useState("");

  const runSearch = async (value) => {
    setSearch(value);
    if (!value.trim()) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      setResults(await api.searchUsers(value.trim()));
    } catch (err) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  };

  const startChat = async (otherUser) => {
    try {
      const chat = await api.accessChat(otherUser._id);
      setChats((prev) =>
        prev.some((c) => c._id === chat._id) ? prev : [chat, ...prev]
      );
      setSelectedChat(chat);
      getSocket()?.emit("join chat", chat._id);
      setSearch("");
      setResults([]);
    } catch (err) {
      setError(err.message);
    }
  };

  const openChat = (chat) => {
    setSelectedChat(chat);
    // Opening the chat clears its unread badge immediately; the server
    // marks the messages read via the "join chat" handler + history fetch.
    setChats((prev) =>
      prev.map((c) => (c._id === chat._id ? { ...c, unreadCount: 0 } : c))
    );
    getSocket()?.emit("join chat", chat._id);
  };

  const isOnline = (chat) => {
    if (chat.isGroupChat) return false;
    const other = chat.users.find((u) => u._id !== user._id);
    return other ? onlineUsers.includes(other._id) : false;
  };

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <div className="brand">🌊 ChatWave</div>
        <div className="header-actions">
          <button
            className="btn small"
            onClick={() => setShowGroupModal(true)}
            title="Create group chat"
          >
            + Group
          </button>
          <button className="btn small ghost" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      <div className="profile-strip">
        <img src={user.avatar} alt="" className="avatar-sm" />
        <div>
          <div className="profile-name">{user.name}</div>
          <div className="profile-email">{user.email}</div>
        </div>
      </div>

      <div className="search-box">
        <input
          className="input"
          placeholder="Search users to chat…"
          value={search}
          onChange={(e) => runSearch(e.target.value)}
        />
        {searching && <div className="hint">Searching…</div>}
        {results.length > 0 && (
          <div className="search-results floating">
            {results.map((u) => (
              <button key={u._id} className="search-result" onClick={() => startChat(u)}>
                <img src={u.avatar} alt="" className="avatar-sm" />
                <span>{u.name}</span>
                <span className={`dot ${onlineUsers.includes(u._id) ? "online" : ""}`} />
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="error-text padded">{error}</div>}

      <div className="chat-list">
        {chats.length === 0 && (
          <div className="empty-chats">
            <div className="empty-chats-icon">💬</div>
            <p>No chats yet</p>
            <span>
              Search for a user above and say hello — your conversations will
              show up here.
            </span>
          </div>
        )}
        {chats.map((chat) => {
          const active = selectedChat?._id === chat._id;
          const avatar = getChatAvatar(chat, user);
          const unread = chat.unreadCount || 0;
          return (
            <button
              key={chat._id}
              className={`chat-item ${active ? "active" : ""}`}
              onClick={() => openChat(chat)}
            >
              {avatar ? (
                <img src={avatar} alt="" className="avatar" />
              ) : (
                <span className="avatar group-avatar">👥</span>
              )}
              <span className="chat-item-main">
                <span className="chat-item-top">
                  <span className="chat-title">{getChatTitle(chat, user)}</span>
                  {isOnline(chat) && <span className="dot online" />}
                  {unread > 0 && (
                    <span className="unread-badge" title={`${unread} unread`}>
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </span>
                <span className={`chat-preview ${unread > 0 ? "unread" : ""}`}>
                  {chat.latestMessage
                    ? `${chat.latestMessage.sender?._id === user._id ? "You: " : ""}${chat.latestMessage.content}`
                    : "Say hello 👋"}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {showGroupModal && <GroupChatModal onClose={() => setShowGroupModal(false)} />}
    </aside>
  );
};

export default Sidebar;
