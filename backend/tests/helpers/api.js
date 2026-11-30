// Shared helpers for API tests. They run against a live, ISOLATED test
// server (scripts/startTestServer.js → test DB, all integrations disabled):
//
//   node scripts/setupTestDb.js --reset
//   node scripts/startTestServer.js          # in another terminal
//   npm run test:api
//
// TEST_API_URL overrides the default http://localhost:4011.
const BASE = (process.env.TEST_API_URL || "http://localhost:4011").replace(/\/$/, "");

// Seeded by prisma/seed.js (test DB only).
const ACCOUNTS = {
  superAdmin: { email: "superadmin@rd.local", password: "superadmin123" },
  admin: { email: "admin@rd.local", password: "password" },
  client: { email: "client@cognesense.com", password: "password" },          // project 1
  otherClient: { email: "marketing@northstar.example", password: "password" }, // project 2 only
};

async function api(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  const text = await res.text();
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, body: json };
}

const tokenCache = {};
async function login(who) {
  if (tokenCache[who]) return tokenCache[who];
  const { status, body } = await api("POST", "/api/auth/login", { body: ACCOUNTS[who] });
  if (status !== 200 || !body?.token) throw new Error(`login failed for ${who}: ${status} ${JSON.stringify(body)}`);
  tokenCache[who] = body.token;
  return body.token;
}

async function assertServerUp() {
  try {
    const r = await fetch(`${BASE}/health`);
    if (r.ok) return;
  } catch {}
  throw new Error(`Test API not reachable at ${BASE} — start it with: node scripts/startTestServer.js`);
}

module.exports = { BASE, ACCOUNTS, api, login, assertServerUp };
