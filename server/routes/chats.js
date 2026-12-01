const express = require("express");
const Chat = require("../models/Chat");
const Message = require("../models/Message");
const User = require("../models/User");
const { protect } = require("../middleware/auth");

const router = express.Router();

const populateChat = (query) =>
  query
    .populate("users", "-password")
    .populate("groupAdmin", "-password")
    .populate({
      path: "latestMessage",
      populate: { path: "sender", select: "name email avatar" },
    });

// POST /api/chats — access or create a 1-to-1 chat with { userId }
router.post("/", protect, async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ message: "userId is required" });
    if (String(userId) === String(req.user._id)) {
      return res.status(400).json({ message: "You cannot chat with yourself" });
    }
    const other = await User.findById(userId);
    if (!other) return res.status(404).json({ message: "User not found" });

    let chat = await populateChat(
      Chat.findOne({
        isGroupChat: false,
        $and: [
          { users: { $elemMatch: { $eq: req.user._id } } },
          { users: { $elemMatch: { $eq: userId } } },
        ],
      })
    );
    if (chat) return res.json(chat);

    const created = await Chat.create({
      chatName: "sender",
      isGroupChat: false,
      users: [req.user._id, userId],
    });
    chat = await populateChat(Chat.findById(created._id));
    res.status(201).json(chat);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/chats — all chats for the logged-in user, most recent first.
// Each chat carries an `unreadCount`: messages in that chat sent by
// someone else that the requester has not read yet (not in `readBy`).
router.get("/", protect, async (req, res) => {
  try {
    const chats = await populateChat(
      Chat.find({ users: { $elemMatch: { $eq: req.user._id } } })
    ).sort({ updatedAt: -1 });

    const chatIds = chats.map((c) => c._id);
    const counts = chatIds.length
      ? await Message.aggregate([
          {
            $match: {
              chat: { $in: chatIds },
              sender: { $ne: req.user._id },
              readBy: { $ne: req.user._id },
            },
          },
          { $group: { _id: "$chat", count: { $sum: 1 } } },
        ])
      : [];
    const countByChat = new Map(counts.map((c) => [String(c._id), c.count]));

    res.json(
      chats.map((chat) => {
        const obj = chat.toObject();
        obj.unreadCount = countByChat.get(String(chat._id)) || 0;
        return obj;
      })
    );
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/chats/group — create a group chat { name, userIds: [] }
router.post("/group", protect, async (req, res) => {
  try {
    const { name, userIds } = req.body;
    if (!name || !Array.isArray(userIds) || userIds.length < 2) {
      return res
        .status(400)
        .json({ message: "A group needs a name and at least 2 other members" });
    }
    const members = [...new Set(userIds.map(String))].filter(
      (id) => id !== String(req.user._id)
    );
    const created = await Chat.create({
      chatName: name,
      isGroupChat: true,
      users: [...members, req.user._id],
      groupAdmin: req.user._id,
    });
    const chat = await populateChat(Chat.findById(created._id));
    res.status(201).json(chat);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

const requireGroupAdmin = async (req, res) => {
  const chat = await Chat.findById(req.params.chatId);
  if (!chat) {
    res.status(404).json({ message: "Chat not found" });
    return null;
  }
  if (!chat.isGroupChat) {
    res.status(400).json({ message: "Not a group chat" });
    return null;
  }
  if (String(chat.groupAdmin) !== String(req.user._id)) {
    res.status(403).json({ message: "Only the group admin can do that" });
    return null;
  }
  return chat;
};

// PUT /api/chats/group/rename — { chatId, chatName }
router.put("/group/rename", protect, async (req, res) => {
  try {
    req.params.chatId = req.body.chatId;
    const chat = await requireGroupAdmin(req, res);
    if (!chat) return;
    if (!req.body.chatName) {
      return res.status(400).json({ message: "chatName is required" });
    }
    chat.chatName = req.body.chatName;
    await chat.save();
    res.json(await populateChat(Chat.findById(chat._id)));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PUT /api/chats/group/add — { chatId, userId }
router.put("/group/add", protect, async (req, res) => {
  try {
    req.params.chatId = req.body.chatId;
    const chat = await requireGroupAdmin(req, res);
    if (!chat) return;
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ message: "userId is required" });
    if (!chat.users.some((u) => String(u) === String(userId))) {
      chat.users.push(userId);
      await chat.save();
    }
    res.json(await populateChat(Chat.findById(chat._id)));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PUT /api/chats/group/remove — { chatId, userId }
router.put("/group/remove", protect, async (req, res) => {
  try {
    req.params.chatId = req.body.chatId;
    const chat = await requireGroupAdmin(req, res);
    if (!chat) return;
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ message: "userId is required" });
    if (String(userId) === String(chat.groupAdmin)) {
      return res.status(400).json({ message: "The group admin cannot be removed" });
    }
    chat.users = chat.users.filter((u) => String(u) !== String(userId));
    await chat.save();
    res.json(await populateChat(Chat.findById(chat._id)));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
