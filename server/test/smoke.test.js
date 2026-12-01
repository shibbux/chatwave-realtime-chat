/**
 * ChatWave end-to-end smoke test.
 *
 * Boots an in-memory MongoDB (mongodb-memory-server) and the real
 * Express + Socket.io server on an ephemeral port, then exercises the
 * full flow over HTTP and real socket connections:
 *
 *   register -> login -> search -> 1-1 chat -> socket message delivery
 *   -> message history -> group chat -> auth guard (401)
 *
 * Run with: npm test
 * Exits non-zero if any check fails.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "smoke-test-secret";

const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { io: ioClient } = require("socket.io-client");

const connectDB = require("../config/db");
const { createServer } = require("../server");

let passed = 0;
let failed = 0;
const check = (name, condition, extra = "") => {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name} ${extra}`);
  }
};

const waitFor = (socket, event, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for "${event}"`)),
      timeoutMs
    );
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });

const emitWithAck = (socket, event, payload, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for ack on "${event}"`)),
      timeoutMs
    );
    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });

const connectSocket = (url, token) =>
  new Promise((resolve, reject) => {
    const socket = ioClient(url, {
      auth: { token },
      transports: ["websocket"],
      forceNew: true,
    });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", (err) => reject(err));
    setTimeout(() => reject(new Error("Socket connect timeout")), 5000);
  });

async function main() {
  console.log("ChatWave smoke test\n-------------------");
  const mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri());

  const { httpServer, io } = createServer();
  await new Promise((resolve) => httpServer.listen(0, resolve));
  const base = `http://127.0.0.1:${httpServer.address().port}`;

  const api = async (path, { method = "GET", token, body } = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  let socketA;
  let socketB;
  try {
    // --- Auth: register two users -------------------------------------
    const regA = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Alice Tester", email: "alice@test.dev", password: "secret123" },
    });
    check("register user A returns 201 + token", regA.status === 201 && !!regA.data.token);
    const userA = regA.data;

    const regB = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Bob Tester", email: "bob@test.dev", password: "secret123" },
    });
    check("register user B returns 201 + token", regB.status === 201 && !!regB.data.token);
    const userB = regB.data;

    // --- Auth: login both ----------------------------------------------
    const loginA = await api("/api/auth/login", {
      method: "POST",
      body: { email: "alice@test.dev", password: "secret123" },
    });
    check("login user A returns token", loginA.status === 200 && !!loginA.data.token);

    const loginB = await api("/api/auth/login", {
      method: "POST",
      body: { email: "bob@test.dev", password: "secret123" },
    });
    check("login user B returns token", loginB.status === 200 && !!loginB.data.token);

    const badLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: "alice@test.dev", password: "wrong-password" },
    });
    check("login with wrong password returns 401", badLogin.status === 401);

    // --- Auth guard ------------------------------------------------------
    const unauth = await api("/api/chats");
    check("unauthenticated protected route returns 401", unauth.status === 401);

    // --- User search ------------------------------------------------------
    const search = await api("/api/users?search=Bob", { token: userA.token });
    check(
      "user search finds user B",
      search.status === 200 &&
        Array.isArray(search.data) &&
        search.data.some((u) => u._id === userB._id)
    );

    // --- 1-to-1 chat -------------------------------------------------------
    const chatRes = await api("/api/chats", {
      method: "POST",
      token: userA.token,
      body: { userId: userB._id },
    });
    check(
      "create 1-1 chat returns chat with both users",
      (chatRes.status === 200 || chatRes.status === 201) &&
        chatRes.data.users &&
        chatRes.data.users.length === 2
    );
    const chat = chatRes.data;

    // --- Sockets: connect both users --------------------------------------
    socketA = await connectSocket(base, userA.token);
    socketB = await connectSocket(base, userB.token);
    check("both users connect via socket with JWT", socketA.connected && socketB.connected);

    socketA.emit("setup");
    socketB.emit("setup");
    await waitFor(socketA, "connected");
    await waitFor(socketB, "connected");

    socketA.emit("join chat", chat._id);
    socketB.emit("join chat", chat._id);
    // Give the server a beat to register room membership.
    await new Promise((r) => setTimeout(r, 300));

    // --- Real-time message delivery ----------------------------------------
    const receivedPromise = waitFor(socketB, "message received");
    const ack = await emitWithAck(socketA, "new message", {
      chatId: chat._id,
      content: "Hello Bob, from Alice!",
    });
    check(
      "socket send acknowledged with persisted message",
      !!ack && !!ack.message && ack.message.content === "Hello Bob, from Alice!"
    );

    const received = await receivedPromise;
    check(
      "user B receives message via socket event",
      !!received && received.content === "Hello Bob, from Alice!" &&
        String(received.sender._id) === String(userA._id)
    );

    // --- Typing indicator ---------------------------------------------------
    const typingPromise = waitFor(socketB, "typing");
    socketA.emit("typing", chat._id);
    const typing = await typingPromise;
    check(
      "typing indicator delivered to user B",
      !!typing && String(typing.chatId) === String(chat._id)
    );

    // --- REST message send + history ----------------------------------------
    const restMsg = await api("/api/messages", {
      method: "POST",
      token: userB.token,
      body: { chatId: chat._id, content: "Hi Alice, REST reply!" },
    });
    check("REST send message returns 201", restMsg.status === 201 && !!restMsg.data._id);

    const history = await api(`/api/messages/${chat._id}`, { token: userA.token });
    check(
      "fetch messages returns both messages in order",
      history.status === 200 &&
        history.data.length === 2 &&
        history.data[0].content === "Hello Bob, from Alice!" &&
        history.data[1].content === "Hi Alice, REST reply!"
    );

    // --- Chat list latest-message preview -----------------------------------
    const chatList = await api("/api/chats", { token: userA.token });
    const listed = Array.isArray(chatList.data)
      ? chatList.data.find((c) => c._id === chat._id)
      : null;
    check(
      "chat list shows latest message preview",
      !!listed && !!listed.latestMessage &&
        listed.latestMessage.content === "Hi Alice, REST reply!"
    );

    // --- Unread counts ---------------------------------------------------------
    const bListBefore = await api("/api/chats", { token: userB.token });
    const bChatBefore = Array.isArray(bListBefore.data)
      ? bListBefore.data.find((c) => c._id === chat._id)
      : null;
    check(
      "unreadCount for B is 1 before B opens the chat (Alice's message)",
      !!bChatBefore && bChatBefore.unreadCount === 1,
      `got ${bChatBefore && bChatBefore.unreadCount}`
    );

    const bHistory = await api(`/api/messages/${chat._id}`, { token: userB.token });
    check(
      "fetching history marks messages read by B (readBy includes B)",
      bHistory.status === 200 &&
        bHistory.data.length === 2 &&
        bHistory.data.every((m) =>
          (m.readBy || []).some((id) => String(id) === String(userB._id))
        )
    );

    const bListAfter = await api("/api/chats", { token: userB.token });
    const bChatAfter = Array.isArray(bListAfter.data)
      ? bListAfter.data.find((c) => c._id === chat._id)
      : null;
    check(
      "unreadCount for B drops to 0 after opening the chat",
      !!bChatAfter && bChatAfter.unreadCount === 0,
      `got ${bChatAfter && bChatAfter.unreadCount}`
    );

    // --- Group chat -----------------------------------------------------------
    const regC = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Carol Tester", email: "carol@test.dev", password: "secret123" },
    });
    const group = await api("/api/chats/group", {
      method: "POST",
      token: userA.token,
      body: { name: "Test Group", userIds: [userB._id, regC.data._id] },
    });
    check(
      "group chat created with 3 members and admin",
      group.status === 201 &&
        group.data.isGroupChat === true &&
        group.data.users.length === 3 &&
        String(group.data.groupAdmin._id) === String(userA._id)
    );

    const renamed = await api("/api/chats/group/rename", {
      method: "PUT",
      token: userA.token,
      body: { chatId: group.data._id, chatName: "Renamed Group" },
    });
    check(
      "group rename by admin works",
      renamed.status === 200 && renamed.data.chatName === "Renamed Group"
    );

    const removed = await api("/api/chats/group/remove", {
      method: "PUT",
      token: userA.token,
      body: { chatId: group.data._id, userId: regC.data._id },
    });
    check(
      "group remove member by admin works",
      removed.status === 200 && removed.data.users.length === 2
    );
  } catch (err) {
    failed += 1;
    console.log(`  FAIL  unexpected error: ${err.message}`);
  } finally {
    if (socketA) socketA.disconnect();
    if (socketB) socketB.disconnect();
    io.close();
    await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }

  console.log("-------------------");
  console.log(`Smoke test: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Smoke test crashed:", err);
  process.exit(1);
});
