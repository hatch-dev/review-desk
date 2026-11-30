// Encrypts/decrypts Google OAuth tokens (Search Console) before they touch the
// database. Same AES-256-GCM format as lib/linkedinCrypto.js and the other
// provider helpers, but with its own key so a leaked/rotated key for one
// provider never affects another.
//
// Needs GOOGLE_TOKEN_ENC_KEY in the environment — 32 raw bytes, base64-encoded
// (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
//
// The key is read lazily (on each call) instead of at require-time so a
// missing key surfaces as a clear configuration error on the Search Console
// endpoints only, and never prevents the rest of the API from booting.
const crypto = require("crypto");

function getKey() {
  const raw = process.env.GOOGLE_TOKEN_ENC_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

function isConfigured() {
  return getKey() !== null;
}

function encrypt(plainText) {
  const key = getKey();
  if (!key) throw new Error("GOOGLE_TOKEN_ENC_KEY is not set or is not 32 bytes (base64)");
  if (!plainText) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // iv : authTag : ciphertext, each base64, colon-joined for easy storage in a String column.
  return [iv.toString("base64"), authTag.toString("base64"), encrypted.toString("base64")].join(":");
}

function decrypt(stored) {
  const key = getKey();
  if (!key) throw new Error("GOOGLE_TOKEN_ENC_KEY is not set or is not 32 bytes (base64)");
  if (!stored) return null;
  const [ivB64, authTagB64, dataB64] = stored.split(":");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(authTagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

module.exports = { encrypt, decrypt, isConfigured };
