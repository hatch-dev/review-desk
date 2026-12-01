import Icon from "../Icon";
import { useRef, useState } from "react";
import { imageUrl } from "../../services/api";
import { looksLikeHtml } from "../../utils/helpers";

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp", ".heic", ".heif", ".tiff", ".tif"];
const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".ogg", ".ogv", ".avi", ".mkv", ".m4v", ".3gp"];
const HTML_EXTS = [".html", ".htm"];
// Only these image formats are accepted for creatives — Instagram's publish
// API only accepts JPEG, so this is enforced at selection time everywhere a
// creative image is picked (kept in sync with server/routes/versions.js).
const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg"];

// Returns a friendly error string if the file looks like an image but isn't
// JPEG, else null.
function validateFileType(file) {
  if (!file) return null;
  const ext = "." + (file.name.split(".").pop() || "").toLowerCase();
  if (IMAGE_EXTS.includes(ext) && !ALLOWED_IMAGE_EXTS.includes(ext)) {
    return `"${file.name}" is a ${ext.slice(1).toUpperCase()} image — only JPG or JPEG images are accepted (Instagram requires JPEG for publishing). Please convert it and try again.`;
  }
  return null;
}

// Order requested for the form: Facebook, Instagram, X (Twitter), LinkedIn
const PLATFORMS = [
  { key: "facebook", label: "Facebook", hidden: "slideCaptionsFacebook", limit: 63206 },
  { key: "instagram", label: "Instagram", hidden: "slideCaptionsInstagram", limit: 2200 },
  { key: "twitter", label: "X (Twitter)", hidden: "slideCaptionsTwitter", limit: 280 },
  { key: "linkedin", label: "LinkedIn", hidden: "slideCaptionsLinkedin", limit: 3000 },
];
const EMPTY_CAPTIONS = { facebook: "", instagram: "", twitter: "", linkedin: "" };

// Guesses the file type from its name so the caption fields can label
// themselves per media type ("...for this video" / "...for this PDF").
function detectFileKind(fileName) {
  if (!fileName) return null;
  const ext = "." + (fileName.split(".").pop() || "").toLowerCase();
  if (ext === ".pdf") return "PDF";
  if (VIDEO_EXTS.includes(ext)) return "Video";
  if (IMAGE_EXTS.includes(ext)) return "Image";
  if (HTML_EXTS.includes(ext)) return "HTML";
  return "File";
}

// Strips HTML tags for a plain-text preview (used by the "Text" tab so raw
// markup typed in the HTML tab never leaks through as literal text).
function stripHtml(html) {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}

// Legacy Content field supporting Text/HTML toggle, retained only for editing pasted raw HTML versions, not social captions.

function ContentEditor({ caption, onCaptionChange, kind, startInHtmlMode }) {
  const [mode, setMode] = useState(() => (startInHtmlMode || looksLikeHtml(caption) ? "html" : "text"));

// Converts HTML to plain text only when switching modes, preserving spaces during typing and preventing repeated stripping.

  const switchToText = () => {
    if (mode !== "text") {
      onCaptionChange(stripHtml(caption));
      setMode("text");
    }
  };

  return (
    <label className="field slide-content-field">
      <div className="content-editor-head">
        <span>
          Content{kind ? ` for Post` : ""}{" "}
          <span className="muted" style={{ fontWeight: 400 }}>
            (shown with this {kind ? kind.toLowerCase() : "file"} — can be edited or deleted later)
          </span>
        </span>
        <div className="text-html-toggle">
          <button type="button" className={mode === "text" ? "active" : ""} onClick={switchToText}>
            Text
          </button>
          <button type="button" className={mode === "html" ? "active" : ""} onClick={() => setMode("html")}>
            {"</>"} HTML
          </button>
        </div>
      </div>

      {/* hidden input so form serialization always picks up the current value under one name */}
      <input type="hidden" name="slideCaptions" value={caption || ""} />

      {mode === "text" ? (
        <textarea
          placeholder={`Write the content for this ${kind ? kind.toLowerCase() : "file"}...`}
          value={caption || ""}
          onChange={(e) => onCaptionChange(e.target.value)}
          style={{ minHeight: 60, whiteSpace: "pre-wrap" }}
        />
      ) : (
        <div className="html-editor-box">
          <div className="html-editor-label">HTML Editor — output will render as HTML</div>
          <textarea
            placeholder={`<p>Write the content for this ${kind ? kind.toLowerCase() : "file"}...</p>`}
            value={caption || ""}
            onChange={(e) => onCaptionChange(e.target.value)}
            className="html-editor-textarea"
          />
          {caption?.trim() && (
            <div className="html-editor-preview">
              <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>Preview:</div>
              <div style={{ whiteSpace: "pre-wrap" }} dangerouslySetInnerHTML={{ __html: caption }} />
            </div>
          )}
        </div>
      )}
    </label>
  );
}

// One platform's caption field — same Text/HTML toggle pattern as before,
// plus a live character count against that platform's post limit.
function PlatformCaptionField({ platform, value, onChange, kind }) {
  const [mode, setMode] = useState(() => (looksLikeHtml(value) ? "html" : "text"));

  const switchToText = () => {
    if (mode !== "text") {
      onChange(stripHtml(value));
      setMode("text");
    }
  };

  const count = (value || "").length;
  const overLimit = count > platform.limit;
  const fileNoun = kind ? kind.toLowerCase() : "file";

  return (
    <label className="field slide-content-field">
      <div className="content-editor-head">
        <span>{platform.label} caption</span>
        <div className="text-html-toggle">
          <button type="button" className={mode === "text" ? "active" : ""} onClick={switchToText}>Text</button>
          <button type="button" className={mode === "html" ? "active" : ""} onClick={() => setMode("html")}>{"</>"} HTML</button>
        </div>
      </div>

      {/* hidden input, one per platform, aligned by row order with `files` */}
      <input type="hidden" name={platform.hidden} value={value || ""} />

      {mode === "text" ? (
        <textarea
          placeholder={`Write the ${platform.label} caption for this ${fileNoun}...`}
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          style={{ minHeight: 50, whiteSpace: "pre-wrap" }}
        />
      ) : (
        <div className="html-editor-box">
          <div className="html-editor-label">HTML Editor — output will render as HTML</div>
          <textarea
            placeholder={`<p>Write the ${platform.label} caption for this ${fileNoun}...</p>`}
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            className="html-editor-textarea"
          />
          {value?.trim() && (
            <div className="html-editor-preview">
              <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>Preview:</div>
              <div style={{ whiteSpace: "pre-wrap" }} dangerouslySetInnerHTML={{ __html: value }} />
            </div>
          )}
        </div>
      )}
      <div className={`caption-char-count${overLimit ? " over-limit" : ""}`}>{count} / {platform.limit} characters</div>
    </label>
  );
}

// The 4-platform group shown per file row.
function CaptionFieldsGroup({ captions, onChange, kind }) {
  return (
    <div className="platform-captions-group">
      <div className="platform-captions-heading">
        Captions{" "}
        <span className="muted" style={{ fontWeight: 400 }}>
          (shown with this {kind ? kind.toLowerCase() : "file"} — can be edited or deleted later)
        </span>
      </div>
      {PLATFORMS.map((p) => (
        <PlatformCaptionField
          key={p.key}
          platform={p}
          value={captions?.[p.key] || ""}
          onChange={(v) => onChange(p.key, v)}
          kind={kind}
        />
      ))}
    </div>
  );
}

function FileRow({ required, onRemove, showRemove, accept, label, kind, onKindChange, captions, onCaptionChange, hideCaptions = false }) {
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  const handleChange = (e) => {
    const file = e.target.files?.[0] || null;
    const invalidMsg = validateFileType(file);
    if (invalidMsg) {
      setError(invalidMsg);
      e.target.value = ""; // clear the invalid selection so it can't be submitted
      onKindChange(null);
      return;
    }
    setError("");
    onKindChange(detectFileKind(file?.name));
  };

  return (
    <div className="file-row-with-caption">
      <div className="file-row">
        <input
          ref={inputRef}
          name="files"
          type="file"
          accept={accept}
          required={required}
          title={label}
          onChange={handleChange}
        />
        <button className="icon-btn remove-file-row" type="button" title="Remove file" onClick={onRemove} disabled={!showRemove}>
          ×
        </button>
      </div>
      {error && (
        <div className="muted" style={{ color: "var(--danger, #dc2626)", fontSize: 12, marginTop: 4 }}>
          {error}
        </div>
      )}
      {hideCaptions ? (
        // E-mail creatives have no social captions; keep the per-platform caption
        // arrays aligned with `files` by sending empty values (as on live).
        PLATFORMS.map((p) => <input key={p.key} type="hidden" name={p.hidden} value="" />)
      ) : (
        <CaptionFieldsGroup captions={captions} onChange={onCaptionChange} kind={kind} />
      )}
    </div>
  );
}

// Shown when editing an existing version — displays the current file, plus
// a "Replace file" toggle that reveals a file picker (image/video/PDF) so
// the underlying creative can be swapped without recreating the whole
// promotion. Selecting a file sets the hidden-form field "replaceFile";
// leaving it untouched keeps the existing file exactly as-is.
function ExistingFileNotice({ fileName, fileType, url }) {
  const [replacing, setReplacing] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const kindLabel = { image: "Image", video: "Video", pdf: "PDF", html: "HTML" }[fileType] || "File";

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    const invalidMsg = validateFileType(file);
    if (invalidMsg) {
      setError(invalidMsg);
      setNewFileName("");
      e.target.value = "";
      return;
    }
    setError("");
    setNewFileName(file?.name || "");
  };

  const cancelReplace = () => {
    setReplacing(false);
    setNewFileName("");
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="existing-file-notice">
      <span className="existing-file-kind">{kindLabel}</span>
      <span className="existing-file-name">{fileName}</span>
      {url && (
        <a href={imageUrl(url)} target="_blank" rel="noreferrer">View current file</a>
      )}

      {fileType !== "html" && (
        <div style={{ marginTop: 8 }}>
          {!replacing ? (
            <button className="btn secondary small" type="button" onClick={() => setReplacing(true)}>
              Replace file
            </button>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input
                  ref={inputRef}
                  name="replaceFile"
                  type="file"
                  accept="image/jpeg,video/*,application/pdf"
                  onChange={handleFileChange}
                />
                <button className="icon-btn remove-file-row" type="button" title="Cancel replace" onClick={cancelReplace}>
                  ×
                </button>
              </div>
              <small className="muted">
                Choose a new image (JPG/JPEG only), video, or PDF to replace the current file. Leave this empty to keep the current file.
              </small>
              {newFileName && !error && (
                <small style={{ color: "#16a34a" }}>Will replace with: {newFileName}</small>
              )}
              {error && (
                <small style={{ color: "var(--danger, #dc2626)" }}>{error}</small>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Stores per-platform captions for each uploaded file, aligned with the files array across supported social platforms.

export default function SlideFileUploadFields({ required, isSocial, fieldLabel, editVersion = null, hideCaptions = false }) {
  // Social campaigns accept images, videos, and PDFs (PDFs render as a slideshow, same as email).
  // Images are restricted to JPEG in the picker itself — Instagram's publish API only accepts JPEG.

  const defaultAccept = isSocial ? "image/jpeg,video/*,application/pdf" : undefined;
  const kindFromEdit = editVersion
    ? { image: "Image", video: "Video", pdf: "PDF" }[editVersion.fileType] || null
    : null;

// Stores raw pasted HTML in htmlCode while uploaded HTML files use URLs and retain standard captions without overwriting content.

  const isPastedHtml = editVersion?.fileType === "html" && !editVersion?.url;

  // Seed each platform from its own saved field; LinkedIn falls back to the
  // old single "caption" so content saved before this change isn't lost.
  const initialCaptions = editVersion
    ? {
      facebook: editVersion.captionFacebook || "",
      instagram: editVersion.captionInstagram || "",
      twitter: editVersion.captionTwitter || "",
      linkedin: editVersion.captionLinkedin || editVersion.caption || "",
    }
    : EMPTY_CAPTIONS;

  const [rows, setRows] = useState([
    {
      id: 0,
      accept: defaultAccept,
      label: "",
      kind: kindFromEdit,
      captions: initialCaptions,
      pastedHtmlCaption: editVersion && isPastedHtml ? (editVersion.htmlCode || "") : "",
    },
  ]);
  const counter = useRef(1);

  const addRow = (accept, label) => {
    setRows((prev) => [...prev, { id: counter.current++, accept, label, kind: null, captions: { ...EMPTY_CAPTIONS } }]);
  };

  const updateRow = (id, patch) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const updateRowCaption = (id, platform, value) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, captions: { ...r.captions, [platform]: value } } : r)));
  };

  // Editing an existing version: just the current file (read-only) + its
  // content — no add/remove rows, no re-upload, single row only.
  if (editVersion) {
    return (
      <div className="field">
        <span>{editVersion.fileType === "html" ? "HTML Version" : "Uploaded File"}</span>
        <ExistingFileNotice fileName={editVersion.fileName} fileType={editVersion.fileType} url={editVersion.url} />
        {isPastedHtml ? (
          <ContentEditor
            caption={rows[0].pastedHtmlCaption}
            onCaptionChange={(caption) => updateRow(0, { pastedHtmlCaption: caption })}
            kind={kindFromEdit}
            startInHtmlMode
          />
        ) : (
          <CaptionFieldsGroup
            captions={rows[0].captions}
            onChange={(platform, value) => updateRowCaption(0, platform, value)}
            kind={kindFromEdit}
          />
        )}
      </div>
    );
  }

  return (
    <div className="field">
      <span>
        {fieldLabel || (isSocial ? "Images / Videos / PDFs" : "Creative Files")}{" "}
        <span className="muted" style={{ fontWeight: 400 }}>
          (images up to 10 MB, videos up to 30 MB, PDFs up to 100 MB)
        </span>
      </span>
      <div data-file-rows="true">
        {rows.map((row) => (
          <FileRow
            key={row.id}
            required={required && rows.length === 1}
            showRemove={rows.length > 1}
            accept={row.accept ?? defaultAccept}
            label={row.label}
            kind={row.kind}
            captions={row.captions}
            hideCaptions={hideCaptions}
            onKindChange={(kind) => updateRow(row.id, { kind })}
            onCaptionChange={(platform, value) => updateRowCaption(row.id, platform, value)}
            onRemove={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
          />
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn secondary small" type="button" onClick={() => addRow(defaultAccept, "")}>
          <Icon name="plus" /> Add more files
        </button>
        <button className="btn secondary small" type="button" onClick={() => addRow(".pdf,application/pdf", "PDF file")}>
          <Icon name="plus" /> Add PDF
        </button>
      </div>
    </div>
  );
}