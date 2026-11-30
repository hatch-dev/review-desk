import { useApp } from "../../context/AppContext";
import Icon from "../Icon";
import { RowActionsMenu } from "../DataTable";
import { IoPlayCircleOutline, IoChatbubblesOutline } from "react-icons/io5";
import { formatDate } from "../../utils/helpers";

export function PrototypeStatusBadge({ status }) {
  const { prototypeStatusConfig } = useApp();
  const config = prototypeStatusConfig[status] || prototypeStatusConfig.Draft;
  return <span className={`badge ${config.className}`}>{config.label}</span>;
}

export function PrototypeTypeBadge({ type }) {
  const { prototypeTypeOptions } = useApp();
  const label = prototypeTypeOptions.find((o) => o.value === type)?.label || type;
  return <span className="badge type">{label}</span>;
}

// Where a prototype's content actually lives, so "Open"/"Live Preview" always
// lands in the right place no matter which type (HTML / URL / Image) it was
// created as. Always opens a fresh blank tab, same as clicking a real link.
export function openPrototype(p) {
  if (p.type === "URL" && p.externalUrl) {
    window.open(p.externalUrl, "_blank", "noopener,noreferrer");
  } else if (p.type === "PDF" && p.fileUrl) {
    // PDFs are opened directly — browsers render these natively in a new tab.
    window.open(p.fileUrl, "_blank", "noopener,noreferrer");
  } else if (p.type === "IMAGE" && p.fileUrl) {
    // Opening the raw image URL directly hands rendering to the browser's
    // native image viewer, which letterboxes it on a dark background instead
    // of showing it like a real page. Wrap it in a minimal HTML page instead
    // so it fills the tab full-width, same as any other prototype.
    const win = window.open("", "_blank");
    if (win) {
      win.document.write(`<!DOCTYPE html>
<html>
  <head>
    <title>${(p.name || "Prototype").replace(/</g, "&lt;")}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      html, body { margin: 0; padding: 0; }
      img { display: block; width: 100%; height: auto; }
    </style>
  </head>
  <body>
    <img src="${p.fileUrl}" alt="${(p.name || "Prototype").replace(/"/g, "&quot;")}" />
  </body>
</html>`);
      win.document.close();
    }
  } else {
    // HTML prototypes render their pasted markup — open in a blank tab as a document.
    const win = window.open("", "_blank");
    if (win) {
      win.document.write(p.htmlCode || "<p>No content yet.</p>");
      win.document.close();
    }
  }
}

// Small, non-interactive preview of the prototype's real content, shown at
// the top of each card. Falls back gracefully depending on what the
// prototype actually has (uploaded thumbnail > type-specific content > icon).
function PrototypeThumb({ p }) {
  if (p.thumbnailUrl) {
    return <img src={p.thumbnailUrl} alt={p.name} loading="lazy" />;
  }
  if (p.type === "IMAGE" && p.fileUrl) {
    return <img src={p.fileUrl} alt={p.name} loading="lazy" />;
  }
  if (p.type === "PDF" && p.fileUrl) {
    return (
      <div className="thumb-frame">
        <iframe src={p.fileUrl} title={p.name} tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  if (p.type === "URL" && p.externalUrl) {
    return (
      <div className="thumb-frame">
        <iframe src={p.externalUrl} title={p.name} tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  if (p.type === "HTML" && p.htmlCode) {
    return (
      <div className="thumb-frame">
        <iframe srcDoc={p.htmlCode} title={p.name} tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  return (
    <div className="thumb-placeholder">
      <Icon name="prototype" />
    </div>
  );
}

export function PrototypeCard({ p, clientName, isAdmin, onEdit, onDelete, onReview }) {
  return (
    <div className="proto-card">
      <div className="proto-card-thumb" onClick={() => openPrototype(p)}>
        <PrototypeThumb p={p} />

        <div className="proto-card-badges">
          <PrototypeTypeBadge type={p.type} />
        </div>

        <div className="proto-card-thumb-overlay">
          <button
            type="button"
            className="btn proto-live-btn"
            onClick={(e) => {
              e.stopPropagation();
              openPrototype(p);
            }}
          >
            <IoPlayCircleOutline size={16} /> Live Preview
          </button>
        </div>
      </div>

      <div className="proto-card-body">
        <div className="proto-card-title-row">
          <span className="proto-card-title" title={p.name}>{p.name}</span>
          <span className="proto-card-title-actions">
            <PrototypeStatusBadge status={p.status} />
            {isAdmin && (
              <RowActionsMenu onEdit={onEdit} onDelete={onDelete} />
            )}
          </span>
        </div>

        {(clientName || p.clientName) && <div className="proto-card-project">{clientName || p.clientName}</div>}
        {p.description && <div className="proto-card-desc">{p.description}</div>}

        <div className="proto-card-footer">
          <span className="proto-card-date">{formatDate(p.createdAt)}</span>
        </div>

        <div className="proto-card-btn-row">
          <button type="button" className="btn proto-live-btn-full" onClick={() => openPrototype(p)}>
            <IoPlayCircleOutline size={16} /> Live Preview
          </button>
          <button type="button" className="btn secondary proto-review-btn-full" onClick={onReview}>
            <IoChatbubblesOutline size={16} /> Review
          </button>
        </div>
      </div>
    </div>
  );
}