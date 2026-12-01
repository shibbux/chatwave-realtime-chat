const express = require("express");
const Message = require("../models/Message");
const Chat = require("../models/Chat");
const { protect } = require("../middleware/auth");
const { isValidId } = require("../utils/validate");

const router = express.Router();

const isMember = (chat, userId) =>
  chat && chat.users.some((u) => String(u) === String(userId));

/**
 * Persist a message and update the chat's latestMessage.
 * Shared by the REST route and the socket handler so both paths
 * behave identically. Returns the fully populated message.
 */
const createMessage = async ({ senderId, chatId, content }) => {
  if (!isValidId(chatId)) {
    const err = new Error("chatId must be a valid chat id");
    err.status = 400;
    throw err;
  }
  const chat = await Chat.findById(chatId);
  if (!chat) {
    const err = new Error("Chat not found");
    err.status = 404;
    throw err;
  }
  if (!isMember(chat, senderId)) {
    const err = new Error("You are not a member of this chat");
    err.status = 403;
    throw err;
  }
  let message = await Message.create({
    sender: senderId,
    content,
    chat: chatId,
    readBy: [senderId],
  });
  message = await message.populate("sender", "name email avatar");
  message = await message.populate("chat");
  await Chat.findByIdAndUpdate(chatId, { latestMessage: message._id });
  return message;
};

// POST /api/messages — { chatId, content }
router.post("/", protect, async (req, res) => {
  try {
    const { chatId, content } = req.body || {};
    if (!chatId || typeof content !== "string" || !content.trim()) {
      return res.status(400).json({ message: "chatId and content are required" });
    }
    const message = await createMessage({
      senderId: req.user._id,
      chatId,
      content: content.trim(),
    });
    res.status(201).json(message);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ message: err.message });
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * Mark every message in a chat as read by the given user (adds the user
 * to each message's `readBy`). Shared by the REST history route and the
 * socket "join chat" / "mark read" handlers. Returns the update result.
 */
const markMessagesRead = async (chatId, userId) =>
  Message.updateMany(
    { chat: chatId, readBy: { $ne: userId } },
    { $addToSet: { readBy: userId } }
  );

// GET /api/messages/:chatId — all messages in a chat, oldest first.
// Fetching the history also marks the chat as read for the requester,
// which is what drives the per-chat unreadCount back to 0.
router.get("/:chatId", protect, async (req, res) => {
  try {
    if (!isValidId(req.params.chatId)) {
      return res.status(400).json({ message: "chatId must be a valid chat id" });
    }
    const chat = await Chat.findById(req.params.chatId);
    if (!chat) return res.status(404).json({ message: "Chat not found" });
    if (!isMember(chat, req.user._id)) {
      return res.status(403).json({ message: "You are not a member of this chat" });
    }
    await markMessagesRead(req.params.chatId, req.user._id);
    const messages = await Message.find({ chat: req.params.chatId })
      .populate("sender", "name email avatar")
      .sort({ createdAt: 1 });
    res.json(messages);
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;
module.exports.createMessage = createMessage;
module.exports.markMessagesRead = markMessagesRead;
