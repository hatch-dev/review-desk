import { useState, useRef } from "react";
import { prototypeTypeOptions } from "../../context/AppContext";

// Add Version 
export default function PrototypeVersionModalFields({ prototype }) {
  const [type, setType] = useState(prototype?.type || "HTML");

  // HTML
  const [htmlCode, setHtmlCode] = useState("");
  const handleHtmlFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setHtmlCode(String(reader.result || ""));
    reader.readAsText(file);
  };

  // IMAGE / PDF
  const [filePreviewName, setFilePreviewName] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const fileInputRef = useRef(null);
  const handleContentFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilePreviewName(file.name);
    if (type === "IMAGE") setImagePreview(URL.createObjectURL(file));
  };

  return (
    <div className="form-grid">
      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Prototype</span>
        <div className="readonly-box">{prototype?.name || "—"}</div>
      </label>

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Type</span>
        <select name="type" value={type} onChange={(e) => setType(e.target.value)}>
          {prototypeTypeOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      {type === "HTML" && (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>HTML Code</span>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
            <input type="file" accept=".html,.htm" onChange={handleHtmlFileChange} />
            <small className="muted">Choose an .html file from your device, or paste code below</small>
          </div>
          <textarea
            name="htmlCode"
            placeholder="Paste the new HTML here…"
            style={{ width: "100%", minHeight: "160px", fontFamily: "monospace" }}
            value={htmlCode}
            onChange={(e) => setHtmlCode(e.target.value)}
          />
        </label>
      )}

      {type === "URL" && (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>Live Link / Staging URL</span>
          <input name="externalUrl" type="url" placeholder="https://staging.example.com/prototype" />
        </label>
      )}

      {type === "IMAGE" && (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>Image</span>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
            {imagePreview && (
              <img
                src={imagePreview}
                alt="Preview"
                style={{ width: 50, height: 50, objectFit: "cover", border: "1px solid #e2e8f0", flexShrink: 0 }}
              />
            )}
            <input ref={fileInputRef} name="contentFile" type="file" accept="image/*" onChange={handleContentFileChange} />
          </div>
          <small className="muted">Choose an image from your device (max 10 MB), or paste a URL below</small>
          <input name="fileUrl" type="url" placeholder="https://example.com/mockup.png" style={{ marginTop: 8 }} />
        </label>
      )}

      {type === "PDF" && (
        <label className="field wide" style={{ gridColumn: "1 / -1" }}>
          <span>PDF</span>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
            <input ref={fileInputRef} name="contentFile" type="file" accept="application/pdf" onChange={handleContentFileChange} />
            {filePreviewName && <small className="muted">{filePreviewName}</small>}
          </div>
          <small className="muted">Choose a PDF from your device (max 10 MB), or paste a URL below</small>
          <input name="fileUrl" type="url" placeholder="https://example.com/spec.pdf" style={{ marginTop: 8 }} />
        </label>
      )}

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Version Label <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
        <input name="versionLabel" placeholder="e.g. Fixed header spacing" />
      </label>
    </div>
  );
}
