const Chat = require("../models/Chat");
const { createMessage, markMessagesRead } = require("../routes/messages");

/**
 * Socket.io event handlers.
 *
 * Client -> Server:
 *   "setup"          ()                    join personal room, marks user online
 *   "join chat"      (chatId)              join a chat room + mark its messages read
 *   "mark read"      (chatId)              mark a chat's messages read (chat open)
 *   "typing"         (chatId)              broadcast typing indicator to the room
 *   "stop typing"    (chatId)              clear typing indicator
 *   "new message"    ({ chatId, content }) persist + broadcast a message
 *
 * Server -> Client:
 *   "connected"        ()                  setup acknowledged
 *   "message received" (message)           a new message in a joined room
 *   "typing" / "stop typing"               typing indicator updates
 *   "online users"     (userId[])          currently connected user ids
 */
const registerSocketHandlers = (io) => {
  io.on("connection", (socket) => {
    const userId = String(socket.user._id);

    socket.on("setup", () => {
      socket.join(userId); // personal room, used for per-user events
      socket.emit("connected");
      const online = Array.from(io.sockets.sockets.values()).map((s) =>
        String(s.user._id)
      );
      io.emit("online users", [...new Set(online)]);
    });

    socket.on("join chat", async (chatId) => {
      try {
        const chat = await Chat.findById(chatId);
        if (chat && chat.users.some((u) => String(u) === userId)) {
          socket.join(String(chatId));
          // Opening a chat means the user sees its messages: mark them read.
          await markMessagesRead(chatId, socket.user._id);
        }
      } catch (err) {
        /* ignore malformed chat ids */
      }
    });

    socket.on("mark read", async (chatId) => {
      try {
        const chat = await Chat.findById(chatId);
        if (chat && chat.users.some((u) => String(u) === userId)) {
          await markMessagesRead(chatId, socket.user._id);
        }
      } catch (err) {
        /* ignore malformed chat ids */
      }
    });

    socket.on("typing", (chatId) => {
      socket.in(String(chatId)).emit("typing", { chatId, user: socket.user });
    });

    socket.on("stop typing", (chatId) => {
      socket.in(String(chatId)).emit("stop typing", { chatId, user: socket.user });
    });

    socket.on("new message", async (payload, ack) => {
      try {
        const { chatId, content } = payload || {};
        if (!chatId || !content || !String(content).trim()) {
          if (typeof ack === "function") ack({ error: "chatId and content are required" });
          return;
        }
        const message = await createMessage({
          senderId: socket.user._id,
          chatId,
          content: String(content).trim(),
        });
        // Deliver to everyone in the chat room except the sender.
        socket.in(String(chatId)).emit("message received", message);
        if (typeof ack === "function") ack({ message });
      } catch (err) {
        if (typeof ack === "function") ack({ error: err.message });
      }
    });

    socket.on("disconnect", () => {
      const remaining = Array.from(io.sockets.sockets.values())
        .filter((s) => s.id !== socket.id)
        .map((s) => String(s.user._id));
      io.emit("online users", [...new Set(remaining)]);
    });
  });
};

module.exports = registerSocketHandlers;
