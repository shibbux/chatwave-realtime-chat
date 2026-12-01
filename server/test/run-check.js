/**
 * ChatWave full RUN verification.
 *
 * Unlike the smoke test (happy-path flow), this boots the REAL server
 * (Express + Socket.io) on an in-memory MongoDB and then exercises
 * EVERYTHING, including negative cases:
 *
 *   REST: health, 404 handler, auth (register/login/duplicate/wrong
 *   password/no-token), users search, chats (1-1 + group admin rules),
 *   messages (member vs non-member), unread counts across multiple
 *   messages, and the auth rate limiter (429).
 *
 *   Sockets: handshake without/with a bad token (rejected), setup,
 *   online users, join chat, typing / stop typing, new message with
 *   live delivery, non-member send rejection, and "mark read".
 *
 *   Client: production build, then `vite preview` is started and the
 *   served page is fetched (200 + app root + title).
 *
 * Run with: node test/run-check.js
 * Exits non-zero if any check fails.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || "run-check-secret";

const path = require("path");
const { execSync, spawn } = require("child_process");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { io: ioClient } = require("socket.io-client");

const connectDB = require("../config/db");
const { createServer } = require("../server");

const CLIENT_DIR = path.join(__dirname, "..", "..", "client");
const PREVIEW_PORT = 4173;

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
const section = (title) => console.log(`\n== ${title} ==`);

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

const waitForWhere = (socket, event, predicate, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for matching "${event}"`)),
      timeoutMs
    );
    const handler = (data) => {
      if (predicate(data)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(data);
      }
    };
    socket.on(event, handler);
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
      auth: token ? { token } : {},
      transports: ["websocket"],
      forceNew: true,
    });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", (err) => reject(err));
    setTimeout(() => reject(new Error("Socket connect timeout")), 5000);
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log("ChatWave RUN check — full verification");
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
  const findChat = (listRes, chatId) =>
    Array.isArray(listRes.data)
      ? listRes.data.find((c) => c._id === chatId)
      : null;

  const sockets = [];
  let previewProc = null;
  try {
    // ------------------------------------------------------------------
    section("Health + 404 handler");
    const health = await api("/api/health");
    check("GET /api/health -> 200 {status:'ok'}",
      health.status === 200 && health.data.status === "ok");

    const notFound = await api("/api/definitely-not-a-route");
    check("GET unknown /api route -> 404 JSON message",
      notFound.status === 404 && typeof notFound.data.message === "string");

    // ------------------------------------------------------------------
    section("Auth — happy path + negatives");
    const regA = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Alice Runner", email: "alice@run.dev", password: "secret123" },
    });
    check("register A -> 201 + token", regA.status === 201 && !!regA.data.token);
    const userA = regA.data;

    const regDup = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Alice Clone", email: "alice@run.dev", password: "secret123" },
    });
    check("register duplicate email -> 400", regDup.status === 400);

    const regB = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Bob Runner", email: "bob@run.dev", password: "secret123" },
    });
    check("register B -> 201 + token", regB.status === 201 && !!regB.data.token);
    const userB = regB.data;

    const regC = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Carol Runner", email: "carol@run.dev", password: "secret123" },
    });
    check("register C -> 201 + token", regC.status === 201 && !!regC.data.token);
    const userC = regC.data;

    const badLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: "alice@run.dev", password: "wrong-password" },
    });
    check("login wrong password -> 401", badLogin.status === 401);

    const loginA = await api("/api/auth/login", {
      method: "POST",
      body: { email: "alice@run.dev", password: "secret123" },
    });
    const loginB = await api("/api/auth/login", {
      method: "POST",
      body: { email: "bob@run.dev", password: "secret123" },
    });
    check("login A and B -> 200 + tokens",
      loginA.status === 200 && !!loginA.data.token &&
      loginB.status === 200 && !!loginB.data.token);

    const noToken = await api("/api/chats");
    check("GET /api/chats without token -> 401", noToken.status === 401);

    const badToken = await api("/api/chats", { token: "not-a-real-token" });
    check("GET /api/chats with garbage token -> 401", badToken.status === 401);

    // ------------------------------------------------------------------
    section("Socket handshake auth — negatives");
    let noTokenRejected = false;
    try {
      const s = await connectSocket(base, null);
      s.disconnect();
    } catch {
      noTokenRejected = true;
    }
    check("socket connect WITHOUT token is rejected", noTokenRejected);

    let badTokenRejected = false;
    try {
      const s = await connectSocket(base, "not-a-real-token");
      s.disconnect();
    } catch {
      badTokenRejected = true;
    }
    check("socket connect with garbage token is rejected", badTokenRejected);

    // ------------------------------------------------------------------
    section("Sockets — setup + online presence");
    const socketA = await connectSocket(base, userA.token);
    const socketB = await connectSocket(base, userB.token);
    const socketC = await connectSocket(base, userC.token);
    sockets.push(socketA, socketB, socketC);
    check("sockets A, B, C connect with JWT",
      socketA.connected && socketB.connected && socketC.connected);

    socketA.emit("setup");
    await waitFor(socketA, "connected");
    const onlinePromise = waitForWhere(
      socketA,
      "online users",
      (ids) =>
        Array.isArray(ids) &&
        ids.includes(String(userA._id)) &&
        ids.includes(String(userB._id))
    );
    socketB.emit("setup");
    await waitFor(socketB, "connected");
    socketC.emit("setup");
    await waitFor(socketC, "connected");
    const online = await onlinePromise;
    check("'online users' broadcast lists A and B",
      online.includes(String(userA._id)) && online.includes(String(userB._id)));

    // ------------------------------------------------------------------
    section("User search + 1-1 chat creation");
    const search = await api("/api/users?search=Bob", { token: userA.token });
    check("user search finds B",
      search.status === 200 &&
        search.data.some((u) => u._id === userB._id));

    const chatRes = await api("/api/chats", {
      method: "POST",
      token: userA.token,
      body: { userId: userB._id },
    });
    check("create 1-1 chat A-B -> chat with both users",
      (chatRes.status === 200 || chatRes.status === 201) &&
        chatRes.data.users.length === 2);
    const chat = chatRes.data;

    const chatAgain = await api("/api/chats", {
      method: "POST",
      token: userB.token,
      body: { userId: userA._id },
    });
    check("access-or-create returns the SAME chat for B",
      String(chatAgain.data._id) === String(chat._id));

    // ------------------------------------------------------------------
    section("Non-member access — negatives");
    const cRead = await api(`/api/messages/${chat._id}`, { token: userC.token });
    check("non-member C GET messages -> 403", cRead.status === 403);

    const cSend = await api("/api/messages", {
      method: "POST",
      token: userC.token,
      body: { chatId: chat._id, content: "I should not be able to send this" },
    });
    check("non-member C POST message (REST) -> 403", cSend.status === 403);

    socketC.emit("join chat", chat._id);
    await sleep(250);
    const cAck = await emitWithAck(socketC, "new message", {
      chatId: chat._id,
      content: "socket intrusion attempt",
    });
    check("non-member C socket 'new message' -> ack error",
      !!cAck && typeof cAck.error === "string");

    // ------------------------------------------------------------------
    section("Real-time messaging + unread counts");
    socketA.emit("join chat", chat._id);
    socketB.emit("join chat", chat._id);
    await sleep(300);

    const recv1 = waitFor(socketB, "message received");
    const ack1 = await emitWithAck(socketA, "new message", {
      chatId: chat._id,
      content: "Run check message one",
    });
    check("A socket send #1 acked with persisted message",
      !!ack1 && !!ack1.message && ack1.message.content === "Run check message one");
    const got1 = await recv1;
    check("B receives message #1 live",
      !!got1 && got1.content === "Run check message one");

    const recv2 = waitFor(socketB, "message received");
    const ack2 = await emitWithAck(socketA, "new message", {
      chatId: chat._id,
      content: "Run check message two",
    });
    check("A socket send #2 acked", !!ack2 && !!ack2.message);
    const got2 = await recv2;
    check("B receives message #2 live",
      !!got2 && got2.content === "Run check message two");

    const bList1 = await api("/api/chats", { token: userB.token });
    const bChat1 = findChat(bList1, chat._id);
    check("B unreadCount == 2 after two unread messages",
      !!bChat1 && bChat1.unreadCount === 2,
      `got ${bChat1 && bChat1.unreadCount}`);

    const aList1 = await api("/api/chats", { token: userA.token });
    const aChat1 = findChat(aList1, chat._id);
    check("A unreadCount == 0 (own messages never count)",
      !!aChat1 && aChat1.unreadCount === 0,
      `got ${aChat1 && aChat1.unreadCount}`);

    // Typing indicators, both directions of the pair of events.
    const typingPromise = waitFor(socketB, "typing");
    socketA.emit("typing", chat._id);
    const typing = await typingPromise;
    check("typing indicator delivered to B",
      !!typing && String(typing.chatId) === String(chat._id));
    const stopPromise = waitFor(socketB, "stop typing");
    socketA.emit("stop typing", chat._id);
    const stopped = await stopPromise;
    check("'stop typing' delivered to B",
      !!stopped && String(stopped.chatId) === String(chat._id));

    // B opens the chat: history fetch marks everything read.
    const bHistory = await api(`/api/messages/${chat._id}`, { token: userB.token });
    check("B fetch history -> 200, exactly the 2 messages (C's intrusion absent)",
      bHistory.status === 200 && bHistory.data.length === 2,
      `got ${bHistory.data && bHistory.data.length}`);
    check("history messages have B in readBy after fetch",
      bHistory.data.every((m) =>
        (m.readBy || []).some((id) => String(id) === String(userB._id))
      ));

    const bList2 = await api("/api/chats", { token: userB.token });
    const bChat2 = findChat(bList2, chat._id);
    check("B unreadCount drops to 0 after opening the chat",
      !!bChat2 && bChat2.unreadCount === 0,
      `got ${bChat2 && bChat2.unreadCount}`);

    // REST send from B; A sees it as latest + unread, then clears via socket.
    const restMsg = await api("/api/messages", {
      method: "POST",
      token: userB.token,
      body: { chatId: chat._id, content: "REST hello from Bob" },
    });
    check("B REST send -> 201", restMsg.status === 201 && !!restMsg.data._id);

    const aList2 = await api("/api/chats", { token: userA.token });
    const aChat2 = findChat(aList2, chat._id);
    check("A chat list latestMessage is Bob's REST message",
      !!aChat2 && !!aChat2.latestMessage &&
        aChat2.latestMessage.content === "REST hello from Bob");
    check("A unreadCount == 1 (Bob's REST message)",
      !!aChat2 && aChat2.unreadCount === 1,
      `got ${aChat2 && aChat2.unreadCount}`);

    socketA.emit("mark read", chat._id);
    await sleep(400);
    const aList3 = await api("/api/chats", { token: userA.token });
    const aChat3 = findChat(aList3, chat._id);
    check("A unreadCount == 0 after socket 'mark read'",
      !!aChat3 && aChat3.unreadCount === 0,
      `got ${aChat3 && aChat3.unreadCount}`);

    // ------------------------------------------------------------------
    section("Group chat — admin rules + negatives");
    const group = await api("/api/chats/group", {
      method: "POST",
      token: userA.token,
      body: { name: "Run Check Group", userIds: [userB._id, userC._id] },
    });
    check("group created: 3 members, A is admin",
      group.status === 201 &&
        group.data.isGroupChat === true &&
        group.data.users.length === 3 &&
        String(group.data.groupAdmin._id) === String(userA._id));
    const groupId = group.data._id;

    const tooSmall = await api("/api/chats/group", {
      method: "POST",
      token: userA.token,
      body: { name: "Tiny", userIds: [userB._id] },
    });
    check("group with <2 other members -> 400", tooSmall.status === 400);

    const renameByNonAdmin = await api("/api/chats/group/rename", {
      method: "PUT",
      token: userB.token,
      body: { chatId: groupId, chatName: "Hijacked" },
    });
    check("group rename by NON-admin -> 403", renameByNonAdmin.status === 403);

    const removeByNonAdmin = await api("/api/chats/group/remove", {
      method: "PUT",
      token: userB.token,
      body: { chatId: groupId, userId: userC._id },
    });
    check("group remove member by NON-admin -> 403", removeByNonAdmin.status === 403);

    const addByNonAdmin = await api("/api/chats/group/add", {
      method: "PUT",
      token: userB.token,
      body: { chatId: groupId, userId: userC._id },
    });
    check("group add member by NON-admin -> 403", addByNonAdmin.status === 403);

    const renamed = await api("/api/chats/group/rename", {
      method: "PUT",
      token: userA.token,
      body: { chatId: groupId, chatName: "Renamed By Admin" },
    });
    check("group rename by admin -> 200 + new name",
      renamed.status === 200 && renamed.data.chatName === "Renamed By Admin");

    const removed = await api("/api/chats/group/remove", {
      method: "PUT",
      token: userA.token,
      body: { chatId: groupId, userId: userC._id },
    });
    check("group remove member by admin -> 200, 2 members left",
      removed.status === 200 && removed.data.users.length === 2);

    const removeAdmin = await api("/api/chats/group/remove", {
      method: "PUT",
      token: userA.token,
      body: { chatId: groupId, userId: userA._id },
    });
    check("removing the group ADMIN -> 400", removeAdmin.status === 400);

    const addedBack = await api("/api/chats/group/add", {
      method: "PUT",
      token: userA.token,
      body: { chatId: groupId, userId: userC._id },
    });
    check("group add member by admin -> 200, 3 members again",
      addedBack.status === 200 && addedBack.data.users.length === 3);

    const groupMsg = await api("/api/messages", {
      method: "POST",
      token: userB.token,
      body: { chatId: groupId, content: "Hello group!" },
    });
    check("group message via REST -> 201", groupMsg.status === 201);

    const cList = await api("/api/chats", { token: userC.token });
    const cGroup = findChat(cList, groupId);
    check("C unreadCount == 1 for the group chat",
      !!cGroup && cGroup.unreadCount === 1,
      `got ${cGroup && cGroup.unreadCount}`);

    // ------------------------------------------------------------------
    section("Auth rate limiter");
    let saw429 = false;
    for (let i = 0; i < 40 && !saw429; i += 1) {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: { email: "alice@run.dev", password: "wrong-password" },
      });
      if (res.status === 429) saw429 = true;
    }
    check("repeated auth attempts eventually -> 429 (rate limit active)", saw429);

    // ------------------------------------------------------------------
    section("Client — production build + vite preview");
    let buildOk = true;
    try {
      execSync("npm run build", { cwd: CLIENT_DIR, stdio: "pipe" });
    } catch (err) {
      buildOk = false;
      console.log(String(err.stdout || err.message));
    }
    check("client `npm run build` succeeds", buildOk);

    if (buildOk) {
      previewProc = spawn(
        "npx",
        [
          "vite",
          "preview",
          "--host",
          "127.0.0.1",
          "--port",
          String(PREVIEW_PORT),
          "--strictPort",
        ],
        { cwd: CLIENT_DIR, stdio: "pipe", detached: true }
      );
      let html = "";
      let status = 0;
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(`http://127.0.0.1:${PREVIEW_PORT}/`);
          status = res.status;
          html = await res.text();
          break;
        } catch {
          await sleep(500);
        }
      }
      check("vite preview serves / -> HTTP 200", status === 200, `got ${status}`);
      check("preview HTML contains the app root div",
        html.includes('id="root"'));
      check("preview HTML contains the ChatWave <title>",
        /<title>[^<]*ChatWave[^<]*<\/title>/.test(html));
      check("preview HTML contains the meta description",
        html.includes('name="description"'));
    }
  } catch (err) {
    failed += 1;
    console.log(`  FAIL  unexpected error: ${err.message}`);
  } finally {
    if (previewProc) {
      // Kill the whole process group so no vite child is left on the port.
      try {
        process.kill(-previewProc.pid, "SIGTERM");
      } catch {
        previewProc.kill("SIGTERM");
      }
    }
    sockets.forEach((s) => s.disconnect());
    io.close();
    await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }

  console.log("\n-------------------");
  console.log(`RUN check: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("RUN check crashed:", err);
  process.exit(1);
});
