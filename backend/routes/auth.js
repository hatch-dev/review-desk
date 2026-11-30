const router  = require("express").Router();
const jwt     = require("jsonwebtoken");
const bcrypt  = require("bcryptjs");
const prisma  = require("../db/prisma");
const { requireAuth } = require("../middleware/auth");

const SECRET = process.env.JWT_SECRET || "dev_secret";

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
  // Never log req.body or the user row here — they contain the plaintext
  // password and the password hash.
  const email = req.body.email?.trim().toLowerCase();
  const password = req.body.password;

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password required" });
  }

  const user = await prisma.user.findFirst({
    where: { email: email },
  });

  if (!user) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  let isValidPassword = false;

  if (user.password && user.password.startsWith("$2")) {
    isValidPassword = await bcrypt.compare(password, user.password);
  } else {
    // Legacy rows that were stored before hashing was introduced.
    isValidPassword = password === user.password;
  }

  if (!isValidPassword) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const payload = {
    id: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    notificationsEnabled: user.notificationsEnabled,
    accessLevel: user.accessLevel || null,
  };

  const token = jwt.sign(payload, SECRET, { expiresIn: "7d" });

  return res.json({ token, session: payload });

} catch (err) {
  console.error("LOGIN ERROR for user table:", err);
  return res.status(500).json({
    error: err.message || "Server error",
  });
}
});

// GET /api/auth/me
router.get("/me", async (req, res) => {
  const header = req.headers.authorization || "";
  const token  = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Not authenticated" });

  try {
    const payload = jwt.verify(token, SECRET);
    const user = await prisma.user.findUnique({ where: { id: payload.id } });
    if (!user) return res.status(401).json({ error: "Invalid token" });

    res.json({
      session: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        notificationsEnabled: user.notificationsEnabled,
        accessLevel: user.accessLevel || null,
      },
    });
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
});

// PATCH /api/auth/notifications
// Lets the logged-in user (super_admin, admin, or client) toggle their own
// email + in-app notification preference on/off.
router.patch("/notifications", requireAuth, async (req, res) => {
  try {
    const { enabled } = req.body;
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled (boolean) is required" });
    }

    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: { notificationsEnabled: enabled },
    });

    res.json({ notificationsEnabled: user.notificationsEnabled });
  } catch (err) {
    console.error("Toggle notifications error:", err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
