const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { getJwtSecret } = require("../config/env");

const generateToken = (id) =>
  jwt.sign({ id }, getJwtSecret(), { expiresIn: "30d" });

/** Express middleware: verifies `Authorization: Bearer <token>`. */
const protect = async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Not authorized, no token" });
  }
  try {
    const decoded = jwt.verify(header.split(" ")[1], getJwtSecret());
    req.user = await User.findById(decoded.id).select("-password");
    if (!req.user) {
      return res.status(401).json({ message: "Not authorized, user not found" });
    }
    next();
  } catch (err) {
    return res.status(401).json({ message: "Not authorized, token failed" });
  }
};

/**
 * Socket.io middleware: verifies the JWT sent in the handshake
 * (`socket.handshake.auth.token`) and attaches the user to the socket.
 */
const socketAuth = async (socket, next) => {
  try {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) return next(new Error("Authentication error: no token"));
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id).select("-password");
    if (!user) return next(new Error("Authentication error: user not found"));
    socket.user = user;
    next();
  } catch (err) {
    next(new Error("Authentication error: invalid token"));
  }
};

module.exports = { protect, socketAuth, generateToken };
