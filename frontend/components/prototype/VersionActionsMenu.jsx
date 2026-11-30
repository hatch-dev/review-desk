import { useEffect, useRef, useState } from "react";
import Icon from "../Icon";

// The "⋮" menu on a version card — Add revision / Rename / Share / Delete
export default function VersionActionsMenu({ onAddRevision, onRename, onShare, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const handleEscape = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const items = [
    onAddRevision && { key: "add", label: "Add revision", icon: "plus", onClick: onAddRevision },
    onRename && { key: "rename", label: "Rename", icon: "edit", onClick: onRename },
    onShare && { key: "share", label: "Share", icon: "share", onClick: onShare },
    onDelete && { key: "delete", label: "Delete", icon: null, danger: true, onClick: onDelete },
  ].filter(Boolean);

  if (!items.length) return null;

  return (
    <div className="version-actions-menu" ref={ref}>
      <button
        type="button"
        className="version-actions-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Version actions"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
      >
        <Icon name="kebab" />
      </button>

      {open && (
        <div className="version-actions-dropdown" role="menu" onClick={(e) => e.stopPropagation()}>
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={`version-actions-item${item.danger ? " danger" : ""}`}
              onClick={() => { setOpen(false); item.onClick(); }}
            >
              {item.icon && <Icon name={item.icon} />}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
