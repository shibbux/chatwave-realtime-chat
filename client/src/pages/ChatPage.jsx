import { useEffect } from "react";
import { getSocket } from "../socket";
import Sidebar from "../components/Sidebar";
import ChatWindow from "../components/ChatWindow";

const ChatPage = () => {
  // Announce presence so the server can broadcast the online-user list.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    if (socket.connected) socket.emit("setup");
    else socket.once("connect", () => socket.emit("setup"));
  }, []);

  return (
    <div className="chat-layout">
      <Sidebar />
      <ChatWindow />
    </div>
  );
};

export default ChatPage;
