import { io } from "socket.io-client";
import { API_URL } from "./api";

let socket = null;

/** Create (or return) the singleton socket, authenticated with the user's JWT. */
export const connectSocket = (token) => {
  if (socket) {
    if (socket.auth?.token !== token) {
      socket.auth = { token };
      socket.disconnect().connect();
    }
    return socket;
  }
  socket = io(API_URL, { auth: { token } });
  return socket;
};

export const getSocket = () => socket;

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};
