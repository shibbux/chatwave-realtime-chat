# 🌊 ChatWave — Real-time Chat Application

![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Socket.io](https://img.shields.io/badge/Socket.io-4.x-010101?logo=socket.io&logoColor=white)
![JWT](https://img.shields.io/badge/Auth-JWT-D63AFF?logo=jsonwebtokens&logoColor=white)

**ChatWave** is a full-stack, real-time chat application built with the **MERN stack + Socket.io**. Register, find other users, and chat one-to-one or in groups — messages, typing indicators, online presence and **unread message counts** are delivered instantly over WebSockets, everything is persisted in MongoDB, and both the REST API and the socket handshake are secured with JWT authentication.

Built as a portfolio project demonstrating real-time systems, authentication, authorization rules, and clean client/server architecture.

---

## 📑 Table of Contents

- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [How Real-time Works](#-how-real-time-works)
- [Screenshots](#-screenshots)
- [Project Structure](#-project-structure)
- [Prerequisites](#-prerequisites)
- [Installation](#-installation)
- [Environment Variables](#-environment-variables)
- [Running the App](#-running-the-app)
- [REST API Reference](#-rest-api-reference)
- [Testing](#-testing)
- [Deployment Notes](#-deployment-notes)
- [Future Improvements](#-future-improvements)
- [Author](#-author)

---

## ✨ Features

### 🔐 Auth
- Register / login with **bcrypt-hashed** passwords and **JWT** sessions (30-day tokens)
- **Rate limiting** on auth endpoints (30 attempts / 15 min per IP → HTTP 429) against brute force
- Protected routes on the API and an authenticated Socket.io handshake — no token, no connection

### 💬 Chats
- **User search** by name or email to start a conversation instantly
- **1-to-1 chats** with access-or-create semantics (never a duplicate chat)
- **Group chats** — create, rename, add/remove members; only the **group admin** can manage, and the admin cannot be removed
- **Unread message counts** per chat in the sidebar, driven by per-message `readBy` tracking — opening a chat marks it read and the badge clears
- Chat list with **latest-message previews**, most recent first
- Membership is enforced server-side on every read/send — non-members get 403 (REST and socket alike)

### ⚡ Real-time
- Live message delivery over Socket.io rooms (one room per chat)
- **Typing indicators** ("typing…" with animated dots, auto-expiring)
- **Online presence** — live list of connected users broadcast on connect/disconnect
- Read receipts in real time: a `mark read` socket event keeps unread badges accurate while a chat is open

### 🖥 UI
- Clean two-pane chat layout (sidebar + conversation), responsive and mobile-friendly
- Unread badges, bold previews for unread chats, online dots, group management modal
- Friendly empty states for "no chats yet" and "no chat selected"

---

## 🛠 Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 5, React Router 6, Socket.io Client |
| Backend | Node.js, Express 4, Socket.io 4 |
| Database | MongoDB with Mongoose 8 |
| Auth | JWT (`jsonwebtoken`), `bcryptjs`, `express-rate-limit` |
| Testing | `mongodb-memory-server` + `socket.io-client` end-to-end suites (no mocks) |

---

## ⚡ How Real-time Works

The server is a single Node process: Express serves the REST API and a Socket.io server is attached to the same HTTP server. Every socket connection must present a valid JWT in the handshake (`socket.handshake.auth.token`); the verified user is attached to the socket before any handler runs.

Each chat maps to a Socket.io **room**. Joining a room is membership-checked against MongoDB, and opening a chat also marks its messages as read. Sending a message — whether over the socket or the REST endpoint — goes through one shared `createMessage` service that persists the message, updates the chat's `latestMessage`, and (on the socket path) broadcasts it to the room.

| Event | Direction | Payload / Purpose |
|---|---|---|
| `setup` | Client → Server | No payload. Joins the user's personal room; server replies `connected` and broadcasts `online users` |
| `join chat` | Client → Server | `chatId` — join a chat room (membership-checked) and mark its messages read |
| `mark read` | Client → Server | `chatId` — mark a chat's messages read while it is open on screen |
| `typing` | Client → Server | `chatId` — broadcast "typing" state to the room |
| `stop typing` | Client → Server | `chatId` — clear the typing state in the room |
| `new message` | Client → Server | `{ chatId, content }` + ack — persist the message and broadcast it; the ack returns the saved message (or an `error`, e.g. for non-members) |
| `connected` | Server → Client | Setup acknowledged |
| `message received` | Server → Client | The full saved `Message` — a new message arrived in a joined room |
| `typing` / `stop typing` | Server → Client | `{ chatId, user }` — typing indicator updates |
| `online users` | Server → Client | `userId[]` — currently connected user ids |

---

## 📸 Screenshots

> _Screenshots coming soon — run the app locally (see [Running the App](#-running-the-app)) to explore the login, chat list with unread badges, group management and live messaging UI._

---

## 📁 Project Structure

```
chatwave-realtime-chat/
├── README.md
├── .gitignore
├── server/
│   ├── server.js              # Express app + HTTP server + Socket.io wiring
│   ├── config/
│   │   └── db.js              # Mongoose connection
│   ├── models/
│   │   ├── User.js            # name, email, hashed password, avatar
│   │   ├── Chat.js            # members, group flag/admin, latestMessage
│   │   └── Message.js         # sender, content, chat, readBy[]
│   ├── middleware/
│   │   └── auth.js            # JWT protect (REST) + socket handshake auth
│   ├── routes/
│   │   ├── auth.js            # register / login (rate-limited)
│   │   ├── users.js           # user search
│   │   ├── chats.js           # 1-1 + group chats, unreadCount in list
│   │   └── messages.js        # send / history (marks read), createMessage service
│   ├── socket/
│   │   └── socketHandlers.js  # setup, join chat, typing, new message, mark read
│   ├── test/
│   │   ├── smoke.test.js      # end-to-end happy-path suite (npm test)
│   │   └── run-check.js       # exhaustive verification incl. negative cases
│   ├── .env.example
│   └── package.json
└── client/
    ├── index.html             # title, meta description, inline SVG favicon
    ├── vite.config.js         # dev proxy for /api and /socket.io
    ├── package.json
    └── src/
        ├── main.jsx
        ├── App.jsx            # routes (Login, Register, ChatPage)
        ├── api.js             # REST client (attaches JWT)
        ├── socket.js          # socket.io-client singleton
        ├── context/
        │   ├── AuthContext.jsx
        │   └── ChatContext.jsx
        ├── pages/
        │   ├── Login.jsx
        │   ├── Register.jsx
        │   └── ChatPage.jsx
        └── components/
            ├── Sidebar.jsx        # chat list, search, unread badges
            ├── ChatWindow.jsx     # history, composer, live events
            ├── MessageBubble.jsx
            ├── GroupChatModal.jsx # create + manage groups
            └── TypingIndicator.jsx
```

---

## ✅ Prerequisites

- **Node.js 18+** and npm
- **MongoDB** — a local `mongod`, a Docker container, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster

---

## 📦 Installation

1. **Clone the repository**

   ```bash
   git clone <your-repo-url>
   cd chatwave-realtime-chat
   ```

2. **Install the server dependencies**

   ```bash
   cd server
   npm install
   ```

3. **Configure the server environment** — copy the example file and fill in your values (see [Environment Variables](#-environment-variables)). This step matters: without a `.env`, the server still starts for local development using the documented fallback values, but you should always set a real `JWT_SECRET` and `MONGO_URI` outside throwaway local work:

   ```bash
   cp .env.example .env
   # then edit .env — at minimum set JWT_SECRET to a long random string
   ```

4. **Install the client dependencies**

   ```bash
   cd ../client
   npm install
   ```

---

## 🔑 Environment Variables

Server configuration lives in `server/.env`:

| Variable | Required | Default | Description |
|---|---|---|---|
| `MONGO_URI` | Recommended | `mongodb://127.0.0.1:27017/chatwave` | MongoDB connection string. If unset, the server warns and falls back to the local default; if the database is unreachable, startup stops with a clear error message |
| `JWT_SECRET` | Recommended | development-only fallback (warned in the log) | Secret used to sign JWTs — always set a long random string outside local development |
| `PORT` | No | `5000` | Port the API + Socket.io server listens on |
| `CLIENT_URL` | No | `http://localhost:5173` | Allowed CORS origin (the client URL) |

Example `.env`:

```env
MONGO_URI=mongodb://127.0.0.1:27017/chatwave
JWT_SECRET=change-me-to-a-long-random-string
PORT=5000
CLIENT_URL=http://localhost:5173
```

The client optionally accepts `VITE_API_URL` (default `http://localhost:5000`); in development you don't need it, because the Vite dev server proxies `/api` and `/socket.io` to the backend.

---

## ▶️ Running the App

**Terminal 1 — server** (API + WebSockets on http://localhost:5000):

```bash
cd server
npm run dev        # or: npm start
```

**Terminal 2 — client** (UI on http://localhost:5173):

```bash
cd client
npm run dev
```

Open **http://localhost:5173** in your browser.

**Production build of the client:**

```bash
cd client
npm run build      # outputs client/dist
npm run preview    # serves the build locally
```

### 🧪 Try it out

1. Open http://localhost:5173 in a browser and **register** a user (e.g. Alice).
2. Open the same URL in a **second browser or an incognito window** and register a second user (e.g. Bob).
3. As Alice, search for "Bob" in the sidebar and click him — a chat opens.
4. Send a message: Bob receives it **instantly**, and if Bob's window isn't focused on the chat, his sidebar shows an **unread badge** that clears when he opens it.
5. Watch the **typing indicator** while the other user types, and the green **online dot** in the sidebar.
6. Use **+ Group** to create a group with both users, then rename it or manage members from the group header (admin only).

---

## 📡 REST API Reference

All endpoints except register/login require the header `Authorization: Bearer <token>`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | — | Health check → `{ status: "ok" }` |
| POST | `/api/auth/register` | — | Register `{ name, email, password }` → user + token (rate-limited) |
| POST | `/api/auth/login` | — | Login `{ email, password }` → user + token (rate-limited) |
| GET | `/api/users?search=<q>` | Bearer | Search users by name/email (excludes yourself) |
| POST | `/api/chats` | Bearer | Access or create a 1-to-1 chat `{ userId }` |
| GET | `/api/chats` | Bearer | List my chats (latest message populated, recent first, each with `unreadCount`) |
| POST | `/api/chats/group` | Bearer | Create group `{ name, userIds[] }` (at least 2 other members) |
| PUT | `/api/chats/group/rename` | Bearer (admin) | Rename group `{ chatId, chatName }` |
| PUT | `/api/chats/group/add` | Bearer (admin) | Add member `{ chatId, userId }` |
| PUT | `/api/chats/group/remove` | Bearer (admin) | Remove member `{ chatId, userId }` (admin cannot be removed) |
| POST | `/api/messages` | Bearer (member) | Send message `{ chatId, content }` → 201 |
| GET | `/api/messages/:chatId` | Bearer (member) | Full history, oldest first — also marks the chat read for you |

Unknown `/api` routes return a JSON `404 { message: "Route not found" }`.

---

## 🧪 Testing

Two automated suites boot the **real** server (Express + Socket.io) against an in-memory MongoDB — no mocks, no external services needed:

```bash
cd server

npm test           # smoke suite: the complete happy-path flow
npm run run-check  # exhaustive verification: every endpoint + socket
                   # event, negative cases, and the built client
```

**Smoke test** (`test/smoke.test.js`) covers: register/login, wrong-password 401, unauthenticated 401, user search, 1-to-1 chat creation, socket connect + live delivery, typing indicator, REST send + ordered history, latest-message preview, **unread counts (1 → read → 0)**, group create/rename/remove.

**Run check** (`test/run-check.js`) covers all of the above plus the negative cases: health + 404 handler, duplicate registration (400), garbage-token 401s, **socket handshake without/with a bad token (rejected)**, access-or-create idempotence, **non-member read/send blocked (403, REST + socket)**, unread accuracy across multiple messages and in groups, socket `mark read`, group admin rules (non-admin rename/add/remove → 403, removing the admin → 400, undersized group → 400), the **auth rate limiter (429)**, and the client: production build + `vite preview` serving the app (200, root div, title, meta description).

**Latest result:**

```
Smoke test:  21 passed, 0 failed
RUN check:   52 passed, 0 failed
Client build: success (vite build)
```

---

## 🚀 Deployment Notes

- **Server:** deploy `server/` to any Node host (Render, Railway, Fly.io, a VPS). Set `MONGO_URI` (e.g. MongoDB Atlas), a strong `JWT_SECRET`, and `CLIENT_URL` to your client origin. Run with `npm start`.
- **Client:** `npm run build` produces a static bundle in `client/dist` — host it on Netlify/Vercel/GitHub Pages and set `VITE_API_URL` to the deployed server URL at build time.
- Socket.io needs a transport-friendly host (WebSocket support); on multi-instance deployments add the Redis adapter for cross-instance rooms.

---

## 🔮 Future Improvements

- Image/file attachments and avatar uploads
- Message reactions, replies and edit/delete
- Push notifications and "delivered" ticks per user
- Pagination / infinite scroll for long histories
- Redis adapter for horizontal Socket.io scaling

---

## 👤 Author

**Shivam Kumar**

- GitHub: [https://github.com/shibbux](https://github.com/shibbux)
