const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

export const getStoredUser = () => {
  try {
    return JSON.parse(localStorage.getItem("chatwave-user"));
  } catch {
    return null;
  }
};

export const storeUser = (user) => {
  if (user) localStorage.setItem("chatwave-user", JSON.stringify(user));
  else localStorage.removeItem("chatwave-user");
};

const request = async (path, { method = "GET", body, token } = {}) => {
  const authToken = token || getStoredUser()?.token;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
};

export const api = {
  register: (payload) => request("/api/auth/register", { method: "POST", body: payload }),
  login: (payload) => request("/api/auth/login", { method: "POST", body: payload }),
  searchUsers: (search) => request(`/api/users?search=${encodeURIComponent(search)}`),
  fetchChats: () => request("/api/chats"),
  accessChat: (userId) => request("/api/chats", { method: "POST", body: { userId } }),
  createGroup: (payload) => request("/api/chats/group", { method: "POST", body: payload }),
  renameGroup: (payload) => request("/api/chats/group/rename", { method: "PUT", body: payload }),
  addToGroup: (payload) => request("/api/chats/group/add", { method: "PUT", body: payload }),
  removeFromGroup: (payload) =>
    request("/api/chats/group/remove", { method: "PUT", body: payload }),
  fetchMessages: (chatId) => request(`/api/messages/${chatId}`),
  sendMessage: (payload) => request("/api/messages", { method: "POST", body: payload }),
};

export { API_URL };
