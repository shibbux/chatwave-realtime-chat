const express = require("express");
const User = require("../models/User");
const { protect } = require("../middleware/auth");
const { escapeRegex } = require("../utils/validate");

const router = express.Router();

// GET /api/users?search=alice — search users by name or email (excludes self)
router.get("/", protect, async (req, res) => {
  try {
    const { search } = req.query;
    if (search !== undefined && typeof search !== "string") {
      return res.status(400).json({ message: "search must be a string" });
    }
    // Escape the keyword: it is embedded in a $regex, and raw input like
    // "(" or "[a-" is an invalid regex that used to crash this route (500).
    const keyword = search
      ? {
          $or: [
            { name: { $regex: escapeRegex(search), $options: "i" } },
            { email: { $regex: escapeRegex(search), $options: "i" } },
          ],
        }
      : {};
    const users = await User.find(keyword)
      .find({ _id: { $ne: req.user._id } })
      .select("-password")
      .limit(20);
    res.json(users);
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;
