// Encrypts/decrypts Facebook OAuth tokens before they touch the database.
// Needs FACEBOOK_TOKEN_ENC_KEY in the environment — 32 raw bytes, base64-encoded
// (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
// Deliberately its own key/file rather than reusing linkedinCrypto.js or
// instagramCrypto.js — keeping each platform's tokens under a separate key
// means rotating or leaking one integration's key never touches the others.
const crypto = require("crypto");

const KEY = process.env.FACEBOOK_TOKEN_ENC_KEY
  ? Buffer.from(process.env.FACEBOOK_TOKEN_ENC_KEY, "base64")
  : null;

function encrypt(plainText) {
  if (!KEY) throw new Error("FACEBOOK_TOKEN_ENC_KEY is not set");
  if (!plainText) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // iv : authTag : ciphertext, each base64, colon-joined for easy storage in a String column.
  return [iv.toString("base64"), authTag.toString("base64"), encrypted.toString("base64")].join(":");
}

function decrypt(stored) {
  if (!KEY) throw new Error("FACEBOOK_TOKEN_ENC_KEY is not set");
  if (!stored) return null;
  const [ivB64, authTagB64, dataB64] = stored.split(":");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(authTagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

module.exports = { encrypt, decrypt };
