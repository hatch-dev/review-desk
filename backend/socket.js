const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const SECRET = process.env.JWT_SECRET || "dev_secret";
let io = null;

function initSocket(httpServer) {
  const configuredOrigins = Array.from(new Set([
    "http://localhost:5173",
    "http://localhost:5174",
    ...(process.env.CLIENT_URLS || "").split(","),
    process.env.CLIENT_URL || "",
  ].map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)));

  io = new Server(httpServer, {
    path: "/review-desk/socket.io",
    cors: {
      origin(origin, callback) {
        if (!origin || configuredOrigins.includes(origin)) return callback(null, true);
        return callback(new Error(`Socket CORS blocked for origin: ${origin}`));
      },
      credentials: true,
    },
  });

  // Same JWT verify as your REST routes
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("No token"));
    try {
      socket.user = jwt.verify(token, SECRET); // { id, email, role, name }
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    // room name = email, same key routes/notifications.js uses (recipientEmail)
    socket.join(socket.user.email);
    console.log(`[socket] ${socket.user.email} connected`);
    socket.on("disconnect", () => console.log(`[socket] ${socket.user.email} disconnected`));
  });

  return io;
}

function getIO() {
  if (!io) throw new Error("Socket.io not initialized");
  return io;
}

module.exports = { initSocket, getIO };