const router  = require("express").Router();
const prisma  = require("../db/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { notify } = require("../lib/notify");
const { canAccessPromotion } = require("../lib/scope");
const multer  = require("multer");
const path    = require("path");
const fs      = require("fs");
const { v4: uuidv4 } = require("uuid");
const { s3, PutObjectCommand, DeleteObjectCommand } = require("../lib/aws-s3");
const { compressFile } = require("../lib/mediaCompress");

const UPLOAD_DIR = path.join(__dirname, "../uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });


// Per-file-type size limits (production-level). Keep these in sync with the
// frontend copies in Modal.jsx (client-side pre-check) and
// VersionModalFields.jsx (hint text shown to the user).
const IMAGE_MAX_MB = 10;
const VIDEO_MAX_MB = 30;
const PDF_MAX_MB = 100;   // PDFs can legitimately be large (many pages / high-res scans)
const OTHER_MAX_MB = 20;  // generic/other file types, no dedicated preview

// Multer needs one ceiling to allow the request through at all — set it to
// the largest per-type limit (PDF). Each file is then re-checked against its
// own type-specific limit below, after multer has parsed it.
const MULTER_CEILING_MB = Math.max(IMAGE_MAX_MB, VIDEO_MAX_MB, PDF_MAX_MB, OTHER_MAX_MB);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MULTER_CEILING_MB * 1024 * 1024 },
});

// Wraps multer's upload.array() so a "file too large" (or any other multer)
// error comes back as a clean JSON message instead of an unhandled
// exception / raw error page.
function uploadFiles(req, res, next) {
  upload.array("files", 10)(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: `File is too large. Maximum allowed size is ${MULTER_CEILING_MB} MB per file.`,
      });
    }
    console.error("[upload]", err);
    return res.status(400).json({ error: err.message || "Upload failed. Please try again." });
  });
}

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp", ".heic", ".heif", ".tiff", ".tif"];
const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".ogg", ".ogv", ".avi", ".mkv", ".m4v", ".3gp"];
const HTML_EXTS = [".html", ".htm"];
// Only these image formats are accepted for creatives — Instagram's publish
// API only accepts JPEG (see lib/instagramPublish.js), so this is enforced
// server-side too as the final backstop behind the client-side check.
const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg"];

function classifyFileType(originalname) {
  const ext = path.extname(originalname).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (VIDEO_EXTS.includes(ext)) return "video";
  if (IMAGE_EXTS.includes(ext)) return "image";
  if (HTML_EXTS.includes(ext)) return "html"; // directly-uploaded HTML file — same preview as pasted HTML
  return "file"; // any other file type — no restriction, generic preview
}

const TYPE_LIMITS_MB = {
  image: IMAGE_MAX_MB,
  video: VIDEO_MAX_MB,
  pdf: PDF_MAX_MB,
  html: OTHER_MAX_MB,
  file: OTHER_MAX_MB,
};
const TYPE_LABELS = {
  image: "Image",
  video: "Video",
  pdf: "PDF",
  html: "HTML",
  file: "File",
};

// Multer's own fileSize limit only enforces one ceiling for the whole
// request, so once files are parsed we re-check each one against its own
// type-specific limit and reject the request if any file is over.
// Returns a friendly error string, or null if every file is within limits.
function findOversizedFile(files) {
  for (const file of files) {
    const fileType = classifyFileType(file.originalname);
    const maxMb = TYPE_LIMITS_MB[fileType] ?? OTHER_MAX_MB;
    const maxBytes = maxMb * 1024 * 1024;
    if (file.size > maxBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      return `"${file.originalname}" is ${sizeMb} MB — ${TYPE_LABELS[fileType] || "File"} uploads are limited to ${maxMb} MB.`;
    }
  }
  return null;
}

// Rejects any file that looks like an image (by extension) but isn't
// JPEG/JPG. Kept in sync with the client-side check in Modal.jsx /
// SlideFileUploadFields.jsx — this is the final backstop.
function findInvalidImageFile(files) {
  for (const file of files) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (IMAGE_EXTS.includes(ext) && !ALLOWED_IMAGE_EXTS.includes(ext)) {
      return `"${file.originalname}" is a ${ext.slice(1).toUpperCase()} image. Please select a JPG or JPEG image instead — Instagram requires JPEG for publishing, so other image formats aren't accepted here.`;
    }
  }
  return null;
}

// Uploads a file to S3 — images, videos, PDFs, and anything else all go to
// S3 now (previously PDFs were kept on local disk; production deployments
// need every asset in durable, shared storage, not the app server's disk).
async function saveFile(file) {
  // Compress before it ever touches S3 — same visual/audio quality, smaller
  // bytes on disk. Falls back to the original buffer if compression isn't
  // available or doesn't help (see lib/mediaCompress.js).
  const { buffer, ext, mimetype, compressed } = await compressFile(file);
  const filename = `${uuidv4()}${ext}`;

  const folder = ext === ".pdf"
    ? "pdfs"
    : VIDEO_EXTS.includes(ext)
      ? "videos"
      : IMAGE_EXTS.includes(ext)
        ? "images"
        : "files";

  if (compressed) {
    const savedPct = (100 - (buffer.length / file.buffer.length) * 100).toFixed(0);
    console.log(`[upload] compressed "${file.originalname}": ${(file.buffer.length / 1024 / 1024).toFixed(2)}MB -> ${(buffer.length / 1024 / 1024).toFixed(2)}MB (-${savedPct}%)`);
  }

  await s3.send(new PutObjectCommand({
    Bucket: process.env.S3_BUCKET_NAME,
    Key: `${folder}/${filename}`,
    Body: buffer,
    ContentType: mimetype,
  }));
  return `https://${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${folder}/${filename}`;
}

function mapPost(v) {
  return {
    id: v.id,
    promotionId: v.promotionId,
    version: v.version,
    label: v.label,
    fileName: v.fileName,
    fileType: v.fileType,
    uploadedBy: v.uploadedBy,
    uploadedAt: v.uploadedAt,
    url: v.url,
    htmlCode: v.htmlCode || "",
    notes: v.notes || "",
    caption: v.caption || "", // legacy, mirrors captionLinkedin
    captionFacebook: v.captionFacebook || "",
    captionInstagram: v.captionInstagram || "",
    captionTwitter: v.captionTwitter || "",
    captionLinkedin: v.captionLinkedin || v.caption || "", // fallback for versions created before the platform split
  };
}

// Normalizes a captions field coming from a multipart form — it can arrive
// as a single string (one file uploaded), an array (multiple file rows), or
// be missing entirely.
function normalizeCaptions(raw) {
  if (raw == null) return [];
  return Array.isArray(raw) ? raw : [raw];
}

// GET /api/versions?promotionId=xxx
router.get("/", requireAuth, async (req, res) => {
  const { promotionId } = req.query;
  if (!promotionId) return res.status(400).json({ error: "promotionId required" });
  const id = Number(promotionId);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "promotionId must be a number" });

  try {
    // Versions (creative files + URLs) are only visible to users who can see
    // the promotion — previously any logged-in user could list them by id.
    if (!(await canAccessPromotion(prisma, req.user, id))) return res.status(403).json({ error: "Access denied" });
    const versions = await prisma.version.findMany({
      where:   { promotionId: id },
      orderBy: { version: "asc" },
    });
    res.json(versions.map(mapPost));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/versions/upload/html
router.post("/upload/html", requireAuth, requireAdmin, async (req, res) => {
  const { promotionId, label, notes, htmlCode, caption } = req.body;
  if (!promotionId || !htmlCode?.trim()) {
    return res.status(400).json({ error: "promotionId and htmlCode required" });
  }
  try {
    const pid = parseInt(promotionId);
    const agg = await prisma.version.aggregate({
      where: { promotionId: pid },
      _max: { version: true },
    });
    const versionNum = (agg._max.version ?? 0) + 1;
    const newVersion = await prisma.version.create({
      data: {
        promotionId: pid,
        version: versionNum,
        label: label || `Option ${versionNum}`,
        fileName: "HTML Version",
        fileType: "html",
        htmlCode,
        uploadedBy: ["admin","super_admin"].includes(req.user.role) ? "Admin" : "Client",
        url: "",
        notes: notes || "",
        caption: caption || "",
      },
    });
    await prisma.promotion.update({
      where: { id: pid },
      data: {
        currentVersionId: newVersion.id,
        status: "Pending_Approval",
      },
    });
    res.status(201).json([mapPost(newVersion)]);

    // Notify this project's clients that a new HTML version was added.
    try {
      const promotion = await prisma.promotion.findUnique({
        where: { id: pid },
        include: { campaign: { include: { project: true } } },
      });
      const project = promotion?.campaign?.project;
      if (project?.clientUsers?.length) {
        notify({
          recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
          type: "version_uploaded",
          title: "New creative uploaded",
          message: `${req.user.name} uploaded a new HTML version for promotion "${promotion.title}".`,
          promotionId: pid,
          projectId: project.id,
          link: `/promotions/${pid}`,
        });
      }
    } catch (notifyErr) {
      console.error("[notify] version_uploaded (html) failed:", notifyErr.message);
    }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Server error" });
  }
});

// POST /api/versions/upload  (file)
router.post("/upload", requireAuth, requireAdmin, uploadFiles, async (req, res) => {
  const { promotionId, label, notes } = req.body;
  const capsFacebook = normalizeCaptions(req.body.slideCaptionsFacebook);
  const capsInstagram = normalizeCaptions(req.body.slideCaptionsInstagram);
  const capsTwitter = normalizeCaptions(req.body.slideCaptionsTwitter);
  const capsLinkedinRaw = normalizeCaptions(req.body.slideCaptionsLinkedin);
  // Old callers that still send a single "slideCaptions" field — treat it as the LinkedIn caption
  const capsLinkedin = capsLinkedinRaw.length ? capsLinkedinRaw : normalizeCaptions(req.body.slideCaptions);

  if (!promotionId || !req.files?.length) {
    return res.status(400).json({ error: "promotionId and at least one file required" });
  }

  const sizeError = findOversizedFile(req.files);
  if (sizeError) {
    console.warn("[upload] rejected oversized file:", sizeError);
    return res.status(413).json({ error: sizeError });
  }

  const imageTypeError = findInvalidImageFile(req.files);
  if (imageTypeError) {
    console.warn("[upload] rejected non-JPEG image:", imageTypeError);
    return res.status(400).json({ error: imageTypeError });
  }

  try {
    const pid = parseInt(promotionId);

    // Social Media Campaign promotions accept images, videos, and PDFs (PDFs
    // render as a slideshow, same as email creatives) — only generic/other
    // files ("file" type, no dedicated preview) are still blocked.
    const promoForCheck = await prisma.promotion.findUnique({
      where: { id: pid },
      include: { type: true },
    });
    const isSocial = (promoForCheck?.type?.name || "").toLowerCase().includes("social");
    if (isSocial) {
      const invalid = req.files.find((f) => !["image", "video", "pdf"].includes(classifyFileType(f.originalname)));
      if (invalid) {
        return res.status(400).json({ error: "Only images, videos, and PDFs can be uploaded for social media campaigns." });
      }
    }

    const agg = await prisma.version.aggregate({
      where: { promotionId: pid },
      _max: { version: true },
    });

    let versionNum = agg._max.version ?? 0;
    const uploadedBy = ["admin","super_admin"].includes(req.user.role) ? "Admin" : "Client";

    // Upload every file to S3 in parallel (this was previously one-at-a-time,
    // which multiplied wait time by the number of files and could trip client
    // timeouts). DB rows are still created afterwards, in original file order,
    // so version numbers stay deterministic.
    const uploadedUrls = await Promise.all(req.files.map((file) => saveFile(file)));

    const created = [];
    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      versionNum += 1;

      const fileType = classifyFileType(file.originalname);
      const versionLabel = req.files.length > 1
        ? `${(label || "Creative option").trim()} ${i + 1}`
        : (label || "Creative option").trim();

      const version = await prisma.version.create({
        data: {
          promotionId: pid,
          version: versionNum,
          label: versionLabel,
          fileName: file.originalname,
          fileType,
          uploadedBy,
          url: uploadedUrls[i],
          notes: notes?.trim() || "",
          caption: (capsLinkedin[i] ?? "").trim(), // legacy mirror
          captionFacebook: (capsFacebook[i] ?? "").trim(),
          captionInstagram: (capsInstagram[i] ?? "").trim(),
          captionTwitter: (capsTwitter[i] ?? "").trim(),
          captionLinkedin: (capsLinkedin[i] ?? "").trim(),
        },
      });

      created.push(mapPost(version));
    }

    await prisma.promotion.update({
      where: { id: pid },
      data: {
        currentVersionId: created[0].id,
        status: "Pending_Approval",
      },
    });

    res.status(201).json(created);

    // Notify this project's clients that new creative(s) were uploaded.
    try {
      const promotion = await prisma.promotion.findUnique({
        where: { id: pid },
        include: { campaign: { include: { project: true } } },
      });
      const project = promotion?.campaign?.project;
      if (project?.clientUsers?.length) {
        notify({
          recipients: project.clientUsers.map((email) => ({ email, role: "client" })),
          type: "version_uploaded",
          title: "New creative uploaded",
          message: `${req.user.name} uploaded ${created.length > 1 ? "new creative options" : "a new creative"} for promotion "${promotion.title}".`,
          promotionId: pid,
          projectId: project.id,
          link: `/promotions/${pid}`,
        });
      }
    } catch (notifyErr) {
      console.error("[notify] version_uploaded failed:", notifyErr.message);
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Multer middleware for the optional single-file replace on PUT /:id.
// A plain JSON edit (label/notes/captions only, no file) never hits multer's
// multipart parsing — Content-Type won't be multipart/form-data, so this is
// a no-op and req.body stays exactly as express.json() populated it.
const uploadReplace = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MULTER_CEILING_MB * 1024 * 1024 },
});
function uploadReplaceFile(req, res, next) {
  uploadReplace.single("replaceFile")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: `File is too large. Maximum allowed size is ${MULTER_CEILING_MB} MB.` });
    }
    console.error("[upload] replace file error:", err);
    return res.status(400).json({ error: err.message || "Upload failed. Please try again." });
  });
}

// Deletes the old file from S3 (matching the same lookup used in DELETE
// /:id below) — best-effort, a failure here shouldn't block the replace.
async function deleteOldFile(url) {
  if (!url || !url.startsWith("http")) return;
  const key = url.split(".amazonaws.com/")[1];
  if (!key) return;
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET_NAME, Key: key }));
  } catch (s3Err) {
    console.error("[versions] failed to delete replaced file from S3:", s3Err.message);
  }
}

// PUT /api/versions/:id  (edit label/notes/captions/htmlCode — and, optionally,
// swap the underlying image/video/PDF itself via a "replaceFile" upload, so a
// creative can be corrected in place instead of recreating the whole promotion)
router.put("/:id", requireAuth, requireAdmin, uploadReplaceFile, async (req, res) => {
  try {
    const { htmlCode, label, notes, caption, captionFacebook, captionInstagram, captionTwitter, captionLinkedin } = req.body;
    const vid = parseInt(req.params.id);

    const version = await prisma.version.findUnique({ where: { id: vid } });
    if (!version) return res.status(404).json({ error: "Post not found" });

    // Every file type (image/video/pdf/html) can have its label, notes, and
    // slide content edited in place. Only HTML versions also accept a new
    // htmlCode — for other types the file itself must be replaced via a
    // re-upload, so htmlCode is simply ignored for them.
    const data = {
      label: label !== undefined ? (label || version.label) : version.label,
      notes: notes !== undefined ? notes : version.notes,
    };

    // Per-platform content — each is optional so a label/notes-only edit doesn't wipe the others
    if (captionFacebook !== undefined) data.captionFacebook = captionFacebook;
    if (captionInstagram !== undefined) data.captionInstagram = captionInstagram;
    if (captionTwitter !== undefined) data.captionTwitter = captionTwitter;
    if (captionLinkedin !== undefined) {
      data.captionLinkedin = captionLinkedin;
      data.caption = captionLinkedin; // keep legacy field mirrored (public share page still reads this)
    } else if (caption !== undefined) {
      data.caption = caption; // legacy pasted-HTML edit path, no platform split
    }

    if (version.fileType === "html" && htmlCode !== undefined) {
      data.htmlCode = htmlCode;
    }

    // Swap the underlying file itself, if one was sent.
    if (req.file) {
      if (version.fileType === "html") {
        return res.status(400).json({ error: "HTML versions don't support file replacement — edit the HTML content instead." });
      }
      const sizeError = findOversizedFile([req.file]);
      if (sizeError) return res.status(413).json({ error: sizeError });
      const imageTypeError = findInvalidImageFile([req.file]);
      if (imageTypeError) return res.status(400).json({ error: imageTypeError });

      const newFileType = classifyFileType(req.file.originalname);
      if (!["image", "video", "pdf"].includes(newFileType)) {
        return res.status(400).json({ error: "Only images, videos, and PDFs can be used to replace a creative." });
      }

      const newUrl = await saveFile(req.file);
      await deleteOldFile(version.url); // best-effort cleanup of the file being replaced

      data.fileName = req.file.originalname;
      data.fileType = newFileType;
      data.url = newUrl;
    }

    const updated = await prisma.version.update({
      where: { id: vid },
      data,
    });

    res.json(mapPost(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/versions/:id
router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const vid = parseInt(req.params.id);
    const version = await prisma.version.findUnique({ where: { id: vid } });
    if (!version) return res.status(404).json({ error: "Post not found" });

    if (version.url) {
      if (version.url.startsWith("http")) {
        // Stored on S3 — url looks like https://<bucket>.s3.<region>.amazonaws.com/images/<file>
        const key = version.url.split(".amazonaws.com/")[1];
        try {
          await s3.send(new DeleteObjectCommand({
            Bucket: process.env.S3_BUCKET_NAME,
            Key: key,
          }));
        } catch (s3Err) {
          console.error("[s3] delete failed:", s3Err.message);
        }
      } else {
        const filePath = path.join(__dirname, "..", version.url);
        if (fs.existsSync(filePath) && fs.lstatSync(filePath).isFile()) {
          fs.unlinkSync(filePath);
        }
      }
    }

    await prisma.version.delete({ where: { id: vid } });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Post not found" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;