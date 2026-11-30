const multer = require("multer");
const { v4: uuidv4 } = require("uuid");
const { s3, PutObjectCommand, DeleteObjectCommand } = require("./aws-s3");
const { compressFile } = require("./mediaCompress");

// ── Shared logo upload/save/delete helpers ──────────────────────────────────
// Originally lived only in routes/misc.js for client logos. Extracted here so
// routes/projects.js can reuse the exact same S3 upload behaviour for a
// project's own (optional) logo, instead of duplicating it.
const LOGO_MAX_MB = 5;

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LOGO_MAX_MB * 1024 * 1024 },
});

// Factory so callers can accept the file under whatever field name their
// form uses. Every current caller uses "logo" (the default).
function uploadLogo(fieldName = "logo") {
  return function (req, res, next) {
    logoUpload.single(fieldName)(req, res, (err) => {
      if (!err) return next();
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ error: `Logo is too large. Maximum allowed size is ${LOGO_MAX_MB} MB.` });
      }
      console.error("[logo upload]", err);
      return res.status(400).json({ error: err.message || "Logo upload failed. Please try again." });
    });
  };
}

// `folder` picks which S3 "folder" (key prefix) the file lands in — defaults
// to "logos" (client logos, unchanged). Project logos pass "project-logos"
// so they sit in their own prefix, kept separate on purpose (see
// routes/projects.js) rather than mixed in with client logos.
async function saveLogo(file, folder = "logos") {
  const { buffer, ext, mimetype } = await compressFile(file);
  const filename = `${uuidv4()}${ext}`;
  await s3.send(new PutObjectCommand({
    Bucket: process.env.S3_BUCKET_NAME,
    Key: `${folder}/${filename}`,
    Body: buffer,
    ContentType: mimetype,
  }));
  return `https://${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${folder}/${filename}`;
}

async function deleteLogo(url) {
  if (!url || !url.includes(".amazonaws.com/")) return;
  try {
    const key = url.split(".amazonaws.com/")[1];
    await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET_NAME, Key: key }));
  } catch (err) {
    console.error("[deleteLogo]", err.message);
  }
}

module.exports = { LOGO_MAX_MB, uploadLogo, saveLogo, deleteLogo };
