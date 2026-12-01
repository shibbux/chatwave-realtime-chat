import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../context/ChatContext";
import { getSocket } from "../socket";
import GroupChatModal from "./GroupChatModal";
import MessageBubble from "./MessageBubble";
import TypingIndicator from "./TypingIndicator";
import { getChatTitle } from "./Sidebar";

const ChatWindow = () => {
  const { user } = useAuth();
  const { selectedChat, setFetchAgain } = useChat();
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [typingUser, setTypingUser] = useState(null);
  const [showManage, setShowManage] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const typingTimer = useRef(null);
  const isTypingRef = useRef(false);

  const chatId = selectedChat?._id;

  // Load history + join the room whenever the selected chat changes.
  useEffect(() => {
    if (!chatId) return;
    let cancelled = false;
    setMessages([]);
    setTypingUser(null);
    api
      .fetchMessages(chatId)
      .then((data) => {
        if (!cancelled) setMessages(data);
      })
      .catch((err) => setError(err.message));
    getSocket()?.emit("join chat", chatId);
    return () => {
      cancelled = true;
    };
  }, [chatId]);

  // Live events for this chat.
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !chatId) return;

    const onReceived = (message) => {
      if (String(message.chat?._id || message.chat) === String(chatId)) {
        setMessages((prev) =>
          prev.some((m) => m._id === message._id) ? prev : [...prev, message]
        );
        // The user is looking at this chat: mark the new message read so
        // no unread badge appears for it.
        socket.emit("mark read", chatId);
        setFetchAgain((v) => !v);
      }
    };
    const onTyping = ({ chatId: cId, user: typer }) => {
      if (String(cId) === String(chatId) && typer?._id !== user._id) {
        setTypingUser(typer);
      }
    };
    const onStopTyping = ({ chatId: cId }) => {
      if (String(cId) === String(chatId)) setTypingUser(null);
    };

    socket.on("message received", onReceived);
    socket.on("typing", onTyping);
    socket.on("stop typing", onStopTyping);
    return () => {
      socket.off("message received", onReceived);
      socket.off("typing", onTyping);
      socket.off("stop typing", onStopTyping);
    };
  }, [chatId, user._id, setFetchAgain]);

  // Auto-scroll to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typingUser]);

  const handleTyping = (value) => {
    setDraft(value);
    const socket = getSocket();
    if (!socket || !chatId) return;
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit("typing", chatId);
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      isTypingRef.current = false;
      socket.emit("stop typing", chatId);
    }, 1500);
  };

  const send = async (e) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !chatId) return;
    setDraft("");
    const socket = getSocket();
    if (isTypingRef.current) {
      isTypingRef.current = false;
      socket?.emit("stop typing", chatId);
    }
    // Prefer the socket path (persist + broadcast in one round trip);
    // fall back to REST if the socket is unavailable.
    if (socket?.connected) {
      socket.emit("new message", { chatId, content }, (res) => {
        if (res?.message) {
          setMessages((prev) => [...prev, res.message]);
          setFetchAgain((v) => !v);
        } else {
          setError(res?.error || "Failed to send message");
        }
      });
    } else {
      try {
        const message = await api.sendMessage({ chatId, content });
        setMessages((prev) => [...prev, message]);
        setFetchAgain((v) => !v);
      } catch (err) {
        setError(err.message);
      }
    }
  };

  if (!selectedChat) {
    return (
      <section className="chat-window empty">
        <div className="empty-state">
          <div className="empty-logo">🌊</div>
          <h2>Welcome to ChatWave</h2>
          <p>Pick a chat on the left, or search for a user to start a new one.</p>
        </div>
      </section>
    );
  }

  const isAdmin =
    selectedChat.isGroupChat && selectedChat.groupAdmin?._id === user._id;

  return (
    <section className="chat-window">
      <header className="chat-header">
        <div>
          <div className="chat-header-title">{getChatTitle(selectedChat, user)}</div>
          <div className="chat-header-sub">
            {selectedChat.isGroupChat
              ? `${selectedChat.users.length} members`
              : selectedChat.users
                  .filter((u) => u._id !== user._id)
                  .map((u) => u.email)
                  .join("")}
          </div>
        </div>
        {selectedChat.isGroupChat && isAdmin && (
          <button className="btn small ghost" onClick={() => setShowManage(true)}>
            Manage group
          </button>
        )}
      </header>

      <div className="messages" ref={scrollRef}>
        {messages.map((message, i) => (
          <MessageBubble
            key={message._id}
            message={message}
            isOwn={message.sender?._id === user._id}
            showSender={
              selectedChat.isGroupChat &&
              (i === 0 || messages[i - 1].sender?._id !== message.sender?._id)
            }
          />
        ))}
        {typingUser && <TypingIndicator name={typingUser.name} />}
      </div>

      {error && <div className="error-text padded">{error}</div>}

      <form className="composer" onSubmit={send}>
        <input
          className="input"
          placeholder="Type a message…"
          value={draft}
          onChange={(e) => handleTyping(e.target.value)}
        />
        <button className="btn primary" type="submit">
          Send
        </button>
      </form>

      {showManage && (
        <GroupChatModal chat={selectedChat} onClose={() => setShowManage(false)} />
      )}
    </section>
  );
};

export default ChatWindow;
