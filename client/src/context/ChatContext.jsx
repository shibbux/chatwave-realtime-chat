import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { getSocket } from "../socket";
import { useAuth } from "./AuthContext";

const ChatContext = createContext(null);

export const ChatProvider = ({ children }) => {
  const { user } = useAuth();
  const [chats, setChats] = useState([]);
  const [selectedChat, setSelectedChat] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [fetchAgain, setFetchAgain] = useState(false);
  const selectedChatIdRef = useRef(null);

  useEffect(() => {
    selectedChatIdRef.current = selectedChat?._id || null;
  }, [selectedChat]);

  const fetchChats = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.fetchChats();
      // The chat currently open on screen is being read right now, so its
      // unread badge stays cleared even if a refetch races the server's
      // mark-as-read update.
      setChats(
        data.map((chat) =>
          String(chat._id) === String(selectedChatIdRef.current)
            ? { ...chat, unreadCount: 0 }
            : chat
        )
      );
    } catch (err) {
      console.error("Failed to fetch chats:", err.message);
    }
  }, [user]);

  useEffect(() => {
    fetchChats();
  }, [fetchChats, fetchAgain]);

  // Keep the chat list fresh when messages arrive in any joined room,
  // and track who is online.
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !user) return;

    const onMessage = () => setFetchAgain((v) => !v);
    const onOnline = (ids) => setOnlineUsers(ids);
    socket.on("message received", onMessage);
    socket.on("online users", onOnline);
    return () => {
      socket.off("message received", onMessage);
      socket.off("online users", onOnline);
    };
  }, [user, chats]);

  return (
    <ChatContext.Provider
      value={{
        chats,
        setChats,
        selectedChat,
        setSelectedChat,
        onlineUsers,
        fetchAgain,
        setFetchAgain,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export const useChat = () => useContext(ChatContext);
