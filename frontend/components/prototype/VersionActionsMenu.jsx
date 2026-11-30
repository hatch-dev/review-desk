import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../Icon";

const MARGIN = 8;

// The "⋮" menu on a version card — Add revision / Rename / Share / Delete.
// The dropdown is portaled to <body> with fixed positioning (clamped to the
// viewport) so the card's overflow:hidden can never clip it.
export default function VersionActionsMenu({ onAddRevision, onRename, onShare, onDelete }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);

  const position = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = dropdownRef.current?.offsetWidth || 168;
    const height = dropdownRef.current?.offsetHeight || 0;
    let left = Math.min(rect.right - width, window.innerWidth - width - MARGIN);
    left = Math.max(left, MARGIN);
    let top = rect.bottom + 6;
    if (height && top + height > window.innerHeight - MARGIN) {
      top = Math.max(MARGIN, rect.top - height - 6);
    }
    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) { setCoords(null); return; }
    position();
    const raf = requestAnimationFrame(position);
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (triggerRef.current?.contains(e.target) || dropdownRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const handleEscape = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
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
    <div className="version-actions-menu">
      <button
        ref={triggerRef}
        type="button"
        className="version-actions-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Version actions"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
      >
        <Icon name="kebab" />
      </button>

      {open && createPortal(
        <div
          ref={dropdownRef}
          className="version-actions-dropdown"
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            top: coords ? coords.top : -9999,
            left: coords ? coords.left : -9999,
            right: "auto",
            zIndex: 1300,
            maxWidth: `calc(100vw - ${2 * MARGIN}px)`,
            maxHeight: `calc(100vh - ${2 * MARGIN}px)`,
            overflowY: "auto",
          }}
        >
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
        </div>,
        document.body
      )}
    </div>
  );
}
