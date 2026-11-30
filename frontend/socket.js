import { io } from "socket.io-client";
import { getToken } from "./api/core/http";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || "http://localhost:4000";

let socket = null;

export function connectSocket() {
    if (socket?.connected) return socket;
    socket = io(SOCKET_URL, {
        path: import.meta.env.VITE_SOCKET_PATH || "/review-desk/socket.io",
        auth: { token: getToken() }
    });
    return socket;
}

export function disconnectSocket() {
    socket?.disconnect();
    socket = null;
}