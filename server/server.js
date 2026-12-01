require("dotenv").config();
const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");

const connectDB = require("./config/db");
const authRoutes = require("./routes/auth");
const userRoutes = require("./routes/users");
const chatRoutes = require("./routes/chats");
const messageRoutes = require("./routes/messages");
const { socketAuth } = require("./middleware/auth");
const registerSocketHandlers = require("./socket/socketHandlers");

const createApp = () => {
  const app = express();
  app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173" }));
  app.use(express.json());

  app.get("/api/health", (req, res) => res.json({ status: "ok" }));
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/chats", chatRoutes);
  app.use("/api/messages", messageRoutes);

  app.use((req, res) => res.status(404).json({ message: "Route not found" }));

  // Global error handler: always JSON, never an HTML page or stack trace.
  // Malformed JSON bodies (body-parser SyntaxError) are a client error -> 400.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed" || (err instanceof SyntaxError && "body" in err)) {
      return res.status(400).json({ message: "Request body is not valid JSON" });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ message: "Request body is too large" });
    }
    console.error("Unhandled error:", err.message);
    return res.status(err.status || 500).json({ message: "Server error" });
  });
  return app;
};

/**
 * Build the HTTP server with Socket.io attached.
 * Exported (without listening) so tests can boot it on an ephemeral port.
 */
const createServer = () => {
  const app = createApp();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_URL || "http://localhost:5173" },
    pingTimeout: 60000,
  });
  io.use(socketAuth);
  registerSocketHandlers(io);
  return { app, httpServer, io };
};

if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  connectDB()
    .then(() => {
      const { httpServer } = createServer();
      httpServer.listen(PORT, () => console.log(`ChatWave server running on port ${PORT}`));
    })
    .catch((err) => {
      console.error(`\n❌ ChatWave server failed to start.\n   ${err.message}\n`);
      process.exit(1);
    });
}

module.exports = { createApp, createServer };
