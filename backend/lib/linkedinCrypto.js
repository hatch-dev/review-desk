// Encrypts/decrypts LinkedIn OAuth tokens before they touch the database.
// Needs LINKEDIN_TOKEN_ENC_KEY in the environment — 32 raw bytes, base64-encoded
// (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
const crypto = require("crypto");

const KEY = process.env.LINKEDIN_TOKEN_ENC_KEY
  ? Buffer.from(process.env.LINKEDIN_TOKEN_ENC_KEY, "base64")
  : null;

function encrypt(plainText) {
  if (!KEY) throw new Error("LINKEDIN_TOKEN_ENC_KEY is not set");
  if (!plainText) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // iv : authTag : ciphertext, each base64, colon-joined for easy storage in a String column.
  return [iv.toString("base64"), authTag.toString("base64"), encrypted.toString("base64")].join(":");
}

function decrypt(stored) {
  if (!KEY) throw new Error("LINKEDIN_TOKEN_ENC_KEY is not set");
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
