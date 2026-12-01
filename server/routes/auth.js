const express = require("express");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { generateToken } = require("../middleware/auth");
const { isNonEmptyString } = require("../utils/validate");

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Map known client-caused Mongoose errors to 400; anything else stays 500. */
const authError = (res, err) => {
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({ message: err.message });
  }
  if (err.code === 11000) {
    return res.status(400).json({ message: "User already exists with this email" });
  }
  return res.status(500).json({ message: "Server error" });
};

// POST /api/auth/register
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, avatar } = req.body || {};
    if (!isNonEmptyString(name) || !isNonEmptyString(email) || typeof password !== "string" || !password) {
      return res.status(400).json({ message: "Please provide name, email and password" });
    }
    if (!EMAIL_RE.test(email.trim())) {
      return res.status(400).json({ message: "Please provide a valid email address" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }
    if (avatar !== undefined && typeof avatar !== "string") {
      return res.status(400).json({ message: "avatar must be a string URL" });
    }
    const exists = await User.findOne({ email: email.trim().toLowerCase() });
    if (exists) {
      return res.status(400).json({ message: "User already exists with this email" });
    }
    const user = await User.create({
      name: name.trim(),
      email: email.trim(),
      password,
      ...(avatar ? { avatar } : {}),
    });
    res.status(201).json({ ...publicUser(user), token: generateToken(user._id) });
  } catch (err) {
    authError(res, err);
  }
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    const user = await User.findOne({ email: email.toLowerCase() });
    if (user && (await user.matchPassword(password))) {
      return res.json({ ...publicUser(user), token: generateToken(user._id) });
    }
    res.status(401).json({ message: "Invalid email or password" });
  } catch (err) {
    authError(res, err);
  }
});

module.exports = router;
