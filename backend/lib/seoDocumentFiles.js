// Server-side rules for SEO Documents uploads. Mirrors the Documents UI
// (src/pages/seo/SeoDocumentPage.jsx): PDF, DOCX, DOC, XLSX, XLS, CSV, up to
// 50 MB, and the same document types. The browser's checks are a convenience
// only — everything is re-validated here, and the stored MIME type always
// comes from this table, never from the client.
//
// 50 MB matches the live site (raised from 20 MB). This is the single source
// of truth: the multer limit (seoDocumentRoutes.js) and every error message
// derive from it. Any reverse proxy in front of the API (cPanel/Apache/nginx)
// must also allow request bodies of at least ~51 MB.

const DOCUMENT_MAX_MB = 50;
const DOCUMENT_MAX_BYTES = DOCUMENT_MAX_MB * 1024 * 1024;

const DOCUMENT_TYPES = [
  "Technical SEO Audit",
  "Keyword Report",
  "Content Audit",
  "Backlink Report",
  "Monthly SEO Report",
  "SEO Strategy",
  "Other",
];

const DOCUMENT_STATUSES = ["draft", "pending", "approved", "published", "archived"];

const FILE_TYPES = {
  pdf: { mime: "application/pdf", label: "PDF" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "DOCX" },
  doc: { mime: "application/msword", label: "DOC" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", label: "XLSX" },
  xls: { mime: "application/vnd.ms-excel", label: "XLS" },
  csv: { mime: "text/csv", label: "CSV" },
};

const NAME_MAX = 200;
const DESCRIPTION_MAX = 2000;
const FILE_NAME_MAX = 200;

const PDF_MAGIC = Buffer.from("%PDF-", "latin1");
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function extensionOf(fileName) {
  const base = String(fileName || "");
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
}

// Display/download name only — the storage key never uses it. Strips any
// path, control characters and characters that are unsafe in headers or on
// common file systems; keeps a readable name with its extension.
function sanitizeFileName(raw) {
  let name = String(raw || "").normalize("NFC");
  name = name.split(/[\\/]/).pop() || "";
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\u0000-\u001f\u007f"<>:|?*]/g, "").replace(/\s+/g, " ").trim();
  name = name.replace(/^\.+/, ""); // no hidden / "..", "." names
  if (!name) name = "document";
  if (name.length > FILE_NAME_MAX) {
    const ext = extensionOf(name);
    const keep = FILE_NAME_MAX - (ext ? ext.length + 1 : 0);
    name = `${name.slice(0, Math.max(1, keep))}${ext ? `.${ext}` : ""}`;
  }
  return name;
}

// OOXML files are ZIPs; their central directory lists part names in plain
// text, so a docx contains "word/" and an xlsx contains "xl/".
function zipContains(buffer, marker) {
  return buffer.includes(Buffer.from(marker, "latin1"));
}

// CSV has no signature, so "valid" means: text, not binary, not markup.
// Encoding is deliberately NOT enforced — Excel on Windows saves
// "CSV (Comma delimited)" as Windows-1252, which is not valid UTF-8.
function looksLikeCsv(buffer) {
  if (buffer.length === 0) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 64 * 1024));
  if (sample.includes(0)) return false; // binary (or UTF-16, which isn't CSV)
  // Too many control bytes (other than tab / CR / LF / form feed) → binary.
  let control = 0;
  for (const b of sample) if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c) control += 1;
  if (control > sample.length * 0.01) return false;
  // Reject content that a browser could treat as markup.
  const hasBom = sample.length >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf;
  const head = sample.subarray(hasBom ? 3 : 0, 512).toString("latin1").trimStart().toLowerCase();
  if (/^<(!doctype|html|script|svg|\?xml|body|iframe)/.test(head)) return false;
  return true;
}

// multer 1.x decodes multipart file names as latin1, so a UTF-8 name such as
// "रिपोर्ट.pdf" arrives as mojibake ("à¤°..."). Re-decode only when the string
// is pure latin1 AND decodes to valid UTF-8 — ASCII and genuine latin1 names
// (e.g. "Café.pdf" sent as latin1) are returned unchanged.
function decodeMultipartFileName(name) {
  const value = String(name || "");
  if (!value || /^[\x00-\x7f]*$/.test(value) || /[^\x00-\xff]/.test(value)) return value;
  const decoded = Buffer.from(value, "latin1").toString("utf8");
  return decoded.includes("�") ? value : decoded;
}

// Returns { ext, mime, fileName } or throws { status, code, message }.
function validateDocumentFile(file) {
  const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
  if (!file || !file.buffer) throw fail(400, "FILE_REQUIRED", "Please choose a file to upload.");

  const fileName = sanitizeFileName(decodeMultipartFileName(file.originalname));
  const ext = extensionOf(fileName);
  const type = FILE_TYPES[ext];
  if (!type) {
    throw fail(415, "UNSUPPORTED_FILE_TYPE",
      "Unsupported file type — only PDF, DOCX, DOC, XLSX, XLS, and CSV files can be uploaded.");
  }
  if (file.size === 0 || file.buffer.length === 0) throw fail(400, "EMPTY_FILE", "The selected file is empty.");
  if (file.size > DOCUMENT_MAX_BYTES || file.buffer.length > DOCUMENT_MAX_BYTES) {
    throw fail(413, "FILE_TOO_LARGE", `Document uploads are limited to ${DOCUMENT_MAX_MB} MB.`);
  }

  const buf = file.buffer;
  let contentOk;
  switch (ext) {
    case "pdf": contentOk = buf.subarray(0, 1024).includes(PDF_MAGIC); break;
    case "docx": contentOk = buf.subarray(0, 4).equals(ZIP_MAGIC) && zipContains(buf, "word/"); break;
    case "xlsx": contentOk = buf.subarray(0, 4).equals(ZIP_MAGIC) && zipContains(buf, "xl/"); break;
    case "doc":
    case "xls": contentOk = buf.subarray(0, 8).equals(OLE_MAGIC); break;
    case "csv": contentOk = looksLikeCsv(buf); break;
    default: contentOk = false;
  }
  if (!contentOk) {
    throw fail(415, "FILE_CONTENT_MISMATCH",
      `The file content doesn't match a valid ${type.label} file. Please upload the original document.`);
  }
  return { ext, mime: type.mime, fileName };
}

// RFC 6266 / 5987 Content-Disposition with an ASCII fallback + UTF-8 name.
function contentDisposition(disposition, fileName) {
  const safe = sanitizeFileName(fileName);
  const ascii = safe.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_");
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

module.exports = {
  decodeMultipartFileName,
  DOCUMENT_MAX_MB,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  DOCUMENT_STATUSES,
  FILE_TYPES,
  NAME_MAX,
  DESCRIPTION_MAX,
  extensionOf,
  sanitizeFileName,
  validateDocumentFile,
  contentDisposition,
};
