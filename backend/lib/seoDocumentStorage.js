// Private file storage for SEO Documents.
//
// Reuses the app's existing S3 client (lib/aws-s3.js) and bucket
// (S3_BUCKET_NAME), like logos, prototypes and version files. The difference:
// documents are client deliverables, so they are NEVER exposed through a
// public S3 URL. The object key is random, is stored only in the database,
// and is never sent to the browser. Every view/download is streamed through
// GET /api/seo/documents/:id/file after the client/project checks.
//
// Key layout: seo-documents/<clientId>/<seoProjectId>/<uuid>.<ext>
// The ids in the key come from the database project row, never from request
// input, and the file name part is a server-generated UUID, so user input can
// never influence the path (no traversal).
const { v4: uuidv4 } = require("uuid");

const KEY_PREFIX = "seo-documents";

function missingConfig() {
  const missing = [];
  if (!process.env.S3_BUCKET_NAME) missing.push("S3_BUCKET_NAME");
  if (!process.env.AWS_REGION) missing.push("AWS_REGION");
  return missing;
}

function buildStorageKey(clientId, seoProjectId, ext) {
  if (!Number.isInteger(clientId) || !Number.isInteger(seoProjectId)) throw new Error("Invalid storage key ids");
  if (!/^[a-z0-9]{1,5}$/.test(ext)) throw new Error("Invalid storage key extension");
  return `${KEY_PREFIX}/${clientId}/${seoProjectId}/${uuidv4()}.${ext}`;
}

function isOwnKey(key) {
  return typeof key === "string" && key.startsWith(`${KEY_PREFIX}/`) && !key.includes("..");
}

// ── S3 driver (default) ─────────────────────────────────────────────────
function s3Driver() {
  // Required lazily so importing this module never needs AWS credentials.
  const { s3, PutObjectCommand, DeleteObjectCommand } = require("./aws-s3");
  const { GetObjectCommand } = require("@aws-sdk/client-s3");
  const bucket = () => process.env.S3_BUCKET_NAME;
  return {
    async put(key, buffer, contentType) {
      await s3.send(new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: buffer,
        ContentType: contentType,
        // No ACL: the object stays private (bucket default).
      }));
    },
    async get(key) {
      try {
        const out = await s3.send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
        return { stream: out.Body, contentLength: out.ContentLength ?? null };
      } catch (err) {
        if (err && (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404)) return null;
        throw err;
      }
    },
    async remove(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    },
  };
}

let driver = null;
function getDriver() {
  if (!driver) driver = s3Driver();
  return driver;
}

// Tests swap in an in-memory driver; pass null to restore S3.
function setDriver(custom) {
  driver = custom || null;
}

async function putDocument(key, buffer, contentType) {
  if (!isOwnKey(key)) throw new Error("Refusing to write outside the documents prefix");
  return getDriver().put(key, buffer, contentType);
}

// Resolves to { stream, contentLength } or null when the object is missing.
async function getDocument(key) {
  if (!isOwnKey(key)) return null;
  return getDriver().get(key);
}

async function deleteDocument(key) {
  if (!isOwnKey(key)) return;
  return getDriver().remove(key);
}

module.exports = {
  KEY_PREFIX,
  missingConfig,
  buildStorageKey,
  putDocument,
  getDocument,
  deleteDocument,
  setDriver,
};
