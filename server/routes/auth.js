const express = require("express");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { generateToken } = require("../middleware/auth");

const router = express.Router();

/**
 * Brute-force protection for credential endpoints: at most 30 register /
 * login attempts per IP per 15 minutes. Hitting the limit returns 429
 * with a JSON message (verified in test/run-check.js).
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many authentication attempts. Please try again in a few minutes." },
});
router.use(authLimiter);

const publicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  avatar: user.avatar,
});

// POST /api/auth/register
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, avatar } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: "Please provide name, email and password" });
    }
    const exists = await User.findOne({ email: email.toLowerCase() });
    if (exists) {
      return res.status(400).json({ message: "User already exists with this email" });
    }
    const user = await User.create({
      name,
      email,
      password,
      ...(avatar ? { avatar } : {}),
    });
    res.status(201).json({ ...publicUser(user), token: generateToken(user._id) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: (email || "").toLowerCase() });
    if (user && (await user.matchPassword(password || ""))) {
      return res.json({ ...publicUser(user), token: generateToken(user._id) });
    }
    res.status(401).json({ message: "Invalid email or password" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
