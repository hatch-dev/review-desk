import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../context/AppContext";
import { prototypeCommentsAPI, prototypeVersionsAPI } from "../services/api";
import { openPrototype } from "../components/prototype/PrototypeCard";
import { formatRelativeTime } from "../utils/helpers";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import {
  IoArrowBack,
  IoClose,
  IoOpenOutline,
  IoSearch,
  IoChatbubbleOutline,
  IoChatbubblesOutline,
  IoTrashOutline,
  IoPencilOutline,
} from "react-icons/io5";

// small preview of a version's content, shown at the top of its card
function VersionThumb({ content }) {
  if (content.type === "IMAGE" && content.fileUrl) {
    return <img src={content.fileUrl} alt="" loading="lazy" />;
  }
  if (content.type === "PDF" && content.fileUrl) {
    return (
      <div className="thumb-frame">
        <iframe src={content.fileUrl} title="" tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  if (content.type === "URL" && content.externalUrl) {
    return (
      <div className="thumb-frame">
        <iframe src={content.externalUrl} title="" tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  if (content.type === "HTML" && content.htmlCode) {
    return (
      <div className="thumb-frame">
        <iframe srcDoc={content.htmlCode} title="" tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  return (
    <div className="thumb-placeholder">
      <Icon name="prototype" />
    </div>
  );
}

// A small hand-drawn "pointer" icon — kept as inline SVG rather than pulling
// in another icon package just for one glyph.
function PointerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
      <path
        fill="currentColor"
        d="M6 2.5 19 12l-6.2 1.1L15.5 19l-2.6 1.2-2.7-5.8L6 18.3V2.5Z"
      />
    </svg>
  );
}

// "Layers" icon for the version-history toggle — also kept inline for the
// same reason (one-off glyph, no need to pull in another icon package).
function LayersIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d="M12 3 3 8l9 5 9-5-9-5Z" />
      <path d="M3 12l9 5 9-5" />
      <path d="M3 16l9 5 9-5" />
    </svg>
  );
}

// Deterministic pastel-ish colour per author name, so the same person always
// gets the same avatar colour across pins, popovers, and the sidebar.
function avatarColor(name) {
  const str = String(name || "?");
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  return `hsl(${hue}, 68%, 45%)`;
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

function typeAbbrev(type) {
  return type === "HTML" ? "H" : type === "URL" ? "U" : type === "IMAGE" ? "I" : "?";
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function Avatar({ name, size = "md" }) {
  return (
    <span className={`review-avatar review-avatar-${size}`} style={{ background: avatarColor(name) }}>
      {initials(name)}
    </span>
  );
}


// live prototype, or (when browsing history)
function ReviewCanvasContent({ content, name, withBanner, mediaRef, onMediaLoad }) {
  const cls = `review-canvas-media${withBanner ? " with-banner" : ""}`;
  if (content.type === "IMAGE" && content.fileUrl) {
    return <img ref={mediaRef} className={cls} src={content.fileUrl} alt={name} onLoad={onMediaLoad} />;
  }
  if (content.type === "URL" && content.externalUrl) {
    return <iframe ref={mediaRef} className={cls} src={content.externalUrl} title={name} onLoad={onMediaLoad} />;
  }
  if (content.type === "HTML" && content.htmlCode) {
    return <iframe ref={mediaRef} className={cls} srcDoc={content.htmlCode} title={name} onLoad={onMediaLoad} />;
  }
  return <div className="empty">Nothing to preview yet.</div>;
}

export default function PrototypeReview({ prototype, onClose }) {
  const { state } = useApp();
  const currentUserName = state.session?.name || "You";
  const currentUserId = state.session?.id;
  const isAdmin = ["admin", "super_admin"].includes(state.session?.role);

  // The live prototype — kept as local state (rather than reading the prop
  // directly) so a "Restore" updates the canvas immediately without needing
  // the parent Prototypes list to re-render first.
  const [livePrototype, setLivePrototype] = useState(prototype);

  // ── Comments ──
  const [comments, setComments] = useState([]); // top-level pins, each with .replies[]
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState("");

  const [tool, setTool] = useState("pointer"); // "pointer" | "comment"
  const [pendingPin, setPendingPin] = useState(null); // { x, y } while composing a brand-new pin
  const [newCommentText, setNewCommentText] = useState("");
  const [posting, setPosting] = useState(false);

  const [hoverId, setHoverId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState("");
  const [replyDrafts, setReplyDrafts] = useState({});
  const [openReplies, setOpenReplies] = useState({});

  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");

  // ── Versions ──
  const [versions, setVersions] = useState([]); // historical snapshots only — current lives on livePrototype
  const [versionsLoading, setVersionsLoading] = useState(true);
  const [activeVersionId, setActiveVersionId] = useState(null); // null = viewing the live/current content

  // ── Sidebars ──
  const [showVersions, setShowVersions] = useState(true);
  const [showComments, setShowComments] = useState(true);

  // ── Add Version modal ──
  const [modal, setModal] = useState(null);
  function refreshAfterVersionAdd() {
    setModal(null);
    const updated = state.prototypes.find((p) => p.id === livePrototype.id);
    if (updated) setLivePrototype(updated);
    setVersionsLoading(true);
    prototypeVersionsAPI
      .list(livePrototype.id)
      .then(setVersions)
      .catch(() => {})
      .finally(() => setVersionsLoading(false));
  }

  const canvasRef = useRef(null);
  const threadRefs = useRef({});

  // Root node of the full-screen review overlay. `window.Swal.fire()`
  // normally appends its popup straight onto <body>, completely outside
  // this component's tree — so if anything else in the app re-renders
  // while the confirm is being awaited, the popup can end up floating on
  // top of whatever page is *currently* in the DOM instead of this one
  // (e.g. the Prototypes list behind it). Passing `target: overlayRef.current`
  // below scopes the popup to mount *inside* the review overlay itself, so
  // it always shows on this page, not wherever <body> happens to render.
  const overlayRef = useRef(null);

  // Same confirmation UX as utils/alerts.js#confirmDelete, but pinned to
  // this overlay via `target` so it can never appear detached on top of a
  // different page.
  async function confirmDeleteInReview(text = "This action cannot be undone.", title = "Are you sure?") {
    if (!window.Swal || !overlayRef.current) return window.confirm(text);
    const result = await window.Swal.fire({
      icon: "warning",
      title,
      text,
      target: overlayRef.current,
      showCancelButton: true,
      confirmButtonText: "Yes, delete it",
      cancelButtonText: "Cancel",
      confirmButtonColor: "#d33",
      cancelButtonColor: "#1155CC",
      reverseButtons: true,
    });
    return result.isConfirmed;
  }

  // The prototype content renders inside an <img>/<iframe>. By default an
  // iframe is a fixed-size box that scrolls *its own* content internally —
  // which is why pins (positioned as a plain % of the outer static box)
  // used to drift out of sync with the text as soon as that internal
  // scrollbar moved. Instead of trying to track two independent scroll
  // positions in JS (fragile — timing/measurement drift is exactly what
  // caused the pin to overshoot last time), we resize the iframe itself to
  // match its content's real height. That removes the internal scrollbar
  // altogether: the iframe becomes as tall as its content, .review-canvas
  // grows to match, and the *outer* .review-canvas-wrap becomes the only
  // thing that scrolls. Once that's true, plain "top: y%" positioning
  // (below) is correct again, because the pin scrolls natively along with
  // everything around it — no custom pixel math needed.
  const mediaRef = useRef(null);
  // Tracks the last height we actually applied, so resizeMediaToContent can
  // tell a real content-height change apart from a feedback loop (see
  // below). Reset to 0 whenever a new piece of content mounts.
  const lastHeightRef = useRef(0);

  function resizeMediaToContent() {
    const el = mediaRef.current;
    if (!el || el.tagName !== "IFRAME") return;
    try {
      const doc = el.contentDocument;
      if (!doc || !doc.documentElement) return;
      const h = Math.max(
        doc.documentElement.scrollHeight,
        doc.body ? doc.body.scrollHeight : 0
      );
      if (h <= 0) return;
      const prev = lastHeightRef.current;
      // Guard against a self-feedback loop: prototypes that size a section
      // with viewport units (e.g. a hero using `min-height: 100vh`) grow
      // their own scrollHeight every time *we* grow the iframe, because
      // `vh` inside the iframe is relative to the iframe's own rendered
      // height. Left unchecked, each resize triggers the ResizeObserver
      // below, which resizes again, which triggers it again — the iframe
      // spirals to hundreds of thousands of pixels tall within seconds and
      // the canvas ends up showing a single flat-coloured section instead
      // of the page. Real content growth (a lazy image, an opened
      // accordion) is comparatively small, so only follow increases within
      // a sane bound and ignore anything that looks like runaway growth.
      if (prev && h > prev * 1.15) return;
      if (Math.abs(h - prev) < 2) return;
      lastHeightRef.current = h;
      el.style.height = `${h}px`;
    } catch {
      // cross-origin (externally-hosted URL) — can't read into it, so it
      // keeps its own internal scrollbar. Nothing we can do without the
      // external page's cooperation.
    }
  }

  function handleMediaLoad() {
    resizeMediaToContent();
    const el = mediaRef.current;
    if (!el || el.tagName !== "IFRAME") return;
    try {
      const doc = el.contentDocument;
      if (!doc) return;
      // Content can keep changing height after load (webfonts, lazy
      // images, accordions) — keep the iframe in sync as that happens.
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(resizeMediaToContent);
        ro.observe(doc.documentElement);
        el.__pinResizeObserver?.disconnect();
        el.__pinResizeObserver = ro;
      }
    } catch {
      // cross-origin — nothing to observe
    }
  }

  useEffect(() => {
    let cancelled = false;
    setCommentsLoading(true);
    prototypeCommentsAPI
      .list(livePrototype.id)
      .then((data) => { if (!cancelled) setComments(data); })
      .catch((e) => { if (!cancelled) setCommentsError(e.message); })
      .finally(() => { if (!cancelled) setCommentsLoading(false); });
    return () => { cancelled = true; };
  }, [livePrototype.id]);

  useEffect(() => {
    let cancelled = false;
    setVersionsLoading(true);
    prototypeVersionsAPI
      .list(livePrototype.id)
      .then((data) => { if (!cancelled) setVersions(data); })
      .catch(() => { /* history is a nice-to-have — a failed load just shows an empty list */ })
      .finally(() => { if (!cancelled) setVersionsLoading(false); });
    return () => { cancelled = true; };
  }, [livePrototype.id]);

  // Lock page scroll while the full-screen review overlay is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const activeVersion = useMemo(
    () => (activeVersionId ? versions.find((v) => v.id === activeVersionId) || null : null),
    [activeVersionId, versions]
  );
  const displayedContent = activeVersion || livePrototype;
  const viewingHistory = activeVersion !== null;

  // New content is about to mount (a version switch, or the live content
  // updating) — reset the iframe's inline height so it doesn't briefly show
  // the previous content's (wrong) height before the new one loads and
  // resizes it.
  useEffect(() => {
    if (mediaRef.current) mediaRef.current.style.height = "";
    lastHeightRef.current = 0;
  }, [displayedContent]);

  // Only the comments that belong to whatever content is on screen right now —
  // "current" comments have versionId null, historical ones are pinned to the
  // version they were posted on (backfilled server-side when that content got
  // snapshotted). This is what keeps a comment left on Version 1 from showing
  // up on Version 2 or on the live/current content.
  const versionComments = useMemo(
    () => comments.filter((c) => (activeVersionId ? c.versionId === activeVersionId : c.versionId == null)),
    [comments, activeVersionId]
  );

  const filteredThreads = useMemo(() => {
    const value = search.trim().toLowerCase();
    if (!value) return versionComments;
    return versionComments.filter((c) => {
      const hitOwn = c.author.toLowerCase().includes(value) || c.body.toLowerCase().includes(value);
      const hitReply = c.replies?.some(
        (r) => r.author.toLowerCase().includes(value) || r.body.toLowerCase().includes(value)
      );
      return hitOwn || hitReply;
    });
  }, [versionComments, search]);

  function goToCurrent() {
    setActiveVersionId(null);
  }

  function goToVersion(v) {
    setActiveVersionId(v.id);
    setTool("pointer");
    cancelPending();
  }

  async function handleDeleteVersion(v) {
    if (!(await confirmDeleteInReview(`Delete Version ${v.version}? Any comments left on it will be deleted too.`))) return;
    try {
      await prototypeVersionsAPI.remove(livePrototype.id, v.id);
      setVersions((prev) => prev.filter((x) => x.id !== v.id));
      setComments((prev) => prev.filter((c) => c.versionId !== v.id));
      if (activeVersionId === v.id) goToCurrent();
    } catch (err) {
      alert(err.message);
    }
  }

  function handleCanvasClick(e) {
    if (tool !== "comment" || pendingPin || viewingHistory || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    // rect.height is now the *full* content height (the iframe auto-grows
    // to fit its content — see resizeMediaToContent), so this percentage
    // is relative to the whole document, not just whatever's visible.
    const x = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
    const y = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
    setPendingPin({ x, y });
    setNewCommentText("");
  }

  function cancelPending() {
    setPendingPin(null);
    setNewCommentText("");
  }

  async function submitPending() {
    if (!newCommentText.trim() || posting) return;
    setPosting(true);
    try {
      const created = await prototypeCommentsAPI.create(livePrototype.id, {
        body: newCommentText.trim(),
        x: pendingPin.x,
        y: pendingPin.y,
      });
      setComments((prev) => [...prev, { ...created, replies: [] }]);
      setSelectedId(created.id);
      cancelPending();
    } catch (err) {
      alert(err.message);
    } finally {
      setPosting(false);
    }
  }

  async function submitReply(parentId) {
    const body = (replyDrafts[parentId] || "").trim();
    if (!body) return;
    try {
      const created = await prototypeCommentsAPI.create(livePrototype.id, { body, parentId });
      setComments((prev) =>
        prev.map((c) => (c.id === parentId ? { ...c, replies: [...(c.replies || []), created] } : c))
      );
      setReplyDrafts((d) => ({ ...d, [parentId]: "" }));
      setOpenReplies((o) => ({ ...o, [parentId]: true }));
    } catch (err) {
      alert(err.message);
    }
  }

  function startEdit(c) {
    setEditingId(c.id);
    setEditText(c.body);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditText("");
  }

  async function saveEdit(id, parentId) {
    if (!editText.trim()) return;
    try {
      const updated = await prototypeCommentsAPI.update(id, { body: editText.trim() });
      setComments((prev) =>
        prev.map((t) => {
          if (!parentId && t.id === id) return { ...t, ...updated };
          if (parentId && t.id === parentId) {
            return { ...t, replies: t.replies.map((r) => (r.id === id ? { ...r, ...updated } : r)) };
          }
          return t;
        })
      );
      cancelEdit();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteComment(comment, parentId) {
    const isReply = !!parentId;
    if (!(await confirmDeleteInReview(isReply ? "Delete this reply?" : "Delete this comment and all its replies?"))) return;
    try {
      await prototypeCommentsAPI.remove(comment.id);
      setComments((prev) =>
        isReply
          ? prev.map((c) => (c.id === parentId ? { ...c, replies: c.replies.filter((r) => r.id !== comment.id) } : c))
          : prev.filter((c) => c.id !== comment.id)
      );
      if (selectedId === comment.id) setSelectedId(null);
    } catch (err) {
      alert(err.message);
    }
  }

  function focusThread(id) {
    setSelectedId(id);
    threadRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // Mirrors the server-side rule in routes/prototypes.js: a comment authored
  // by a super_admin can only be edited/deleted by that same super_admin —
  // not by any other admin, and not by another super_admin either.
  const canModify = (c) => {
    if (c.authorId === currentUserId) return true;
    if (!isAdmin) return false;
    return c.authorRole !== "super_admin";
  };

  return (
    <div className="review-overlay" ref={overlayRef}>
      <div className="review-topbar">
        <div className="review-topbar-left">
          <button type="button" className="icon-btn" onClick={onClose} title="Back">
            <IoArrowBack />
          </button>
          <span className="review-topbar-title">{livePrototype.name}</span>
        </div>
        <div className="review-topbar-right">
          <button
            type="button"
            className={`icon-btn${showVersions ? " active" : ""}`}
            title="Version history"
            onClick={() => setShowVersions((v) => !v)}
          >
            <LayersIcon />
          </button>
          <button
            type="button"
            className={`icon-btn${showComments ? " active" : ""}`}
            title="Comments"
            onClick={() => setShowComments((v) => !v)}
          >
            <IoChatbubblesOutline size={17} />
          </button>
          <button type="button" className="btn secondary" onClick={() => openPrototype(livePrototype)}>
            <IoOpenOutline size={15} /> Open in New Tab
          </button>
          <button type="button" className="icon-btn" onClick={onClose} title="Close">
            <IoClose size={20} />
          </button>
        </div>
      </div>

      <div className="review-body">
        {showVersions && (
          <aside className="review-versions-sidebar">
            <div className="review-versions-head">
              <span>Versions</span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {isAdmin && (
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ padding: "4px 10px", fontSize: 13 }}
                    onClick={() => setModal({ type: "prototypeVersion", context: { prototypeId: livePrototype.id } })}
                  >
                    <Icon name="plus" /> Add Version
                  </button>
                )}
                <button type="button" className="icon-btn" onClick={() => setShowVersions(false)} title="Close">
                  <IoClose size={16} />
                </button>
              </div>
            </div>

            <div className="review-versions-list">
              <div
                className={`review-version-card is-current${!viewingHistory ? " active" : ""}`}
                onClick={goToCurrent}
              >
                <div className="review-version-card-thumb">
                  <VersionThumb content={livePrototype} />
                  <div className="review-version-card-badges">
                    <span className="badge type">{typeAbbrev(livePrototype.type)}</span>
                  </div>
                </div>
                <div className="review-version-info">
                  <div className="review-version-title-row">
                    <span className="review-version-title">Current</span>
                    <span className="review-version-current-badge">Live</span>
                  </div>
                  <div className="review-version-meta">
                    Updated {formatRelativeTime(livePrototype.updatedAt)} ago
                  </div>
                </div>
              </div>

              {versionsLoading ? (
                <div className="empty">Loading versions…</div>
              ) : versions.length ? (
                versions.map((v) => (
                  <div
                    key={v.id}
                    className={`review-version-card${activeVersionId === v.id ? " active" : ""}`}
                    onClick={() => goToVersion(v)}
                  >
                    <div className="review-version-card-thumb">
                      <VersionThumb content={v} />
                      <div className="review-version-card-badges">
                        <span className="badge type">v{v.version}</span>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          className="icon-btn review-version-delete"
                          title="Delete this version"
                          onClick={(e) => { e.stopPropagation(); handleDeleteVersion(v); }}
                        >
                          <IoTrashOutline size={15} />
                        </button>
                      )}
                    </div>
                    <div className="review-version-info">
                      <div className="review-version-title-row">
                        <span className="review-version-title">Version {v.version}</span>
                      </div>
                      {v.label && <div className="review-version-label">{v.label}</div>}
                      <div className="review-version-meta">
                        {v.createdByName || "Someone"} · {formatRelativeTime(v.createdAt)} ago
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="review-versions-empty">
                  No older versions yet. Once this prototype's content is updated, the previous
                  version will show up here so you can compare old vs new.
                </div>
              )}
            </div>
          </aside>
        )}

        <div className="review-canvas-wrap">
          <div className="review-canvas" ref={canvasRef}>
            {viewingHistory && (
              <div className="review-version-banner">
                <span>
                  Viewing Version {activeVersion.version}
                  {activeVersion.label ? ` — ${activeVersion.label}` : ""} ·{" "}
                  {formatRelativeTime(activeVersion.createdAt)} ago
                </span>
                <div className="review-version-banner-actions">
                  <button type="button" onClick={goToCurrent}>Back to current</button>
                </div>
              </div>
            )}

            <ReviewCanvasContent
              content={displayedContent}
              name={livePrototype.name}
              withBanner={viewingHistory}
              mediaRef={mediaRef}
              onMediaLoad={handleMediaLoad}
            />

            <div
              className={`review-canvas-overlay${tool === "comment" && !viewingHistory ? " comment-mode" : ""}`}
              onClick={handleCanvasClick}
            >
              {versionComments.map((c) => (
                <div
                  key={c.id}
                  className={`review-pin${selectedId === c.id ? " selected" : ""}`}
                  style={{ left: `${c.x}%`, top: `${c.y}%` }}
                  onMouseEnter={() => setHoverId(c.id)}
                  onMouseLeave={() => setHoverId(null)}
                  onClick={(e) => { e.stopPropagation(); focusThread(c.id); }}
                >
                  <Avatar name={c.author} />
                  {c.replies?.[0] && (
                    <span className="review-pin-avatar-2">
                      <Avatar name={c.replies[0].author} size="sm" />
                    </span>
                  )}

                  {hoverId === c.id && (
                    <div className={`review-pin-popover${c.y > 55 ? " above" : ""}`}>
                      <div className="review-pin-popover-head">
                        <Avatar name={c.author} size="sm" />
                        <div>
                          <div className="review-pin-popover-author">{c.author}</div>
                          <div className="review-pin-popover-time">{formatRelativeTime(c.createdAt)} ago</div>
                        </div>
                      </div>
                      <div className="review-pin-popover-body">{c.body}</div>
                      {c.replies?.length > 0 && (
                        <div className="review-pin-popover-replies">
                          {c.replies.length} {c.replies.length === 1 ? "reply" : "replies"}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {pendingPin && (
                <div
                  className="review-pin-composer"
                  style={{ left: `${pendingPin.x}%`, top: `${pendingPin.y}%` }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Avatar name={currentUserName} />
                  <div className={`review-composer-box${pendingPin.y > 55 ? " above" : ""}`}>
                    <textarea
                      autoFocus
                      placeholder="Add a comment..."
                      value={newCommentText}
                      onChange={(e) => setNewCommentText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitPending(); }
                        if (e.key === "Escape") cancelPending();
                      }}
                    />
                    <div className="review-composer-actions">
                      <button type="button" className="btn secondary" onClick={cancelPending}>Cancel</button>
                      <button type="button" className="btn" disabled={!newCommentText.trim() || posting} onClick={submitPending}>
                        {posting ? "Posting…" : "Post"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="review-toolbar">
            <button
              type="button"
              className={tool === "pointer" ? "active" : ""}
              title="Move"
              onClick={() => { setTool("pointer"); cancelPending(); }}
            >
              <PointerIcon />
            </button>
            <button
              type="button"
              className={tool === "comment" ? "active" : ""}
              title={viewingHistory ? "Switch to the current version to add comments" : "Comment"}
              disabled={viewingHistory}
              onClick={() => setTool("comment")}
            >
              <IoChatbubbleOutline size={17} />
            </button>
          </div>

          {tool === "comment" && !pendingPin && !viewingHistory && (
            <div className="review-hint">Click anywhere on the design to leave a comment</div>
          )}
        </div>

        {showComments && (
          <aside className="review-sidebar">
            <div className="review-sidebar-head">
              <span>Comments</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="review-comment-count">{versionComments.length}</span>
                <button type="button" className="icon-btn" onClick={() => setShowComments(false)} title="Close">
                  <IoClose size={16} />
                </button>
              </div>
            </div>

            <div className="search-box review-sidebar-search">
              <i><IoSearch /></i>
              <input
                type="text"
                placeholder="Search comments..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="review-sidebar-list">
              {commentsLoading ? (
                <div className="empty">Loading comments…</div>
              ) : commentsError ? (
                <div className="empty" style={{ color: "var(--danger)" }}>{commentsError}</div>
              ) : filteredThreads.length ? (
                filteredThreads.map((c) => (
                  <div
                    key={c.id}
                    ref={(el) => (threadRefs.current[c.id] = el)}
                    className={`review-thread${selectedId === c.id ? " active" : ""}`}
                    onMouseEnter={() => setHoverId(c.id)}
                    onMouseLeave={() => setHoverId(null)}
                    onClick={() => focusThread(c.id)}
                  >
                    <div className="review-thread-head">
                      <Avatar name={c.author} />
                      <div className="review-thread-head-text">
                        <div className="review-thread-author">{c.author}</div>
                        <div className="review-thread-time">{formatRelativeTime(c.createdAt)} ago</div>
                      </div>
                      {canModify(c) && editingId !== c.id && (
                        <div className="review-thread-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Edit"
                            onClick={(e) => { e.stopPropagation(); startEdit(c); }}
                          >
                            <IoPencilOutline size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Delete"
                            onClick={(e) => { e.stopPropagation(); handleDeleteComment(c); }}
                          >
                            <IoTrashOutline size={15} />
                          </button>
                        </div>
                      )}
                    </div>

                    {editingId === c.id ? (
                      <div className="review-edit-box" onClick={(e) => e.stopPropagation()}>
                        <textarea autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} />
                        <div className="review-edit-box-actions">
                          <button type="button" className="cancel" onClick={cancelEdit}>Cancel</button>
                          <button type="button" className="save" onClick={() => saveEdit(c.id, null)}>Save</button>
                        </div>
                      </div>
                    ) : (
                      <div className="review-thread-body">
                        {c.body}
                        {c.edited && <span className="review-edited-tag"> (edited)</span>}
                      </div>
                    )}

                    {c.replies?.length > 0 && (
                      <button
                        type="button"
                        className="review-replies-toggle"
                        onClick={(e) => { e.stopPropagation(); setOpenReplies((o) => ({ ...o, [c.id]: !o[c.id] })); }}
                      >
                        {openReplies[c.id] ? "Hide" : "Show"} {c.replies.length} {c.replies.length === 1 ? "reply" : "replies"}
                      </button>
                    )}

                    {openReplies[c.id] && c.replies?.length > 0 && (
                      <div className="review-replies">
                        {c.replies.map((r) => (
                          <div className="review-reply" key={r.id}>
                            <Avatar name={r.author} size="sm" />
                            <div className="review-reply-text">
                              <div className="review-reply-head">
                                <b>{r.author}</b>
                                <span className="review-thread-time">{formatRelativeTime(r.createdAt)} ago</span>
                                {canModify(r) && editingId !== r.id && (
                                  <div className="review-thread-actions">
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      title="Edit"
                                      onClick={(e) => { e.stopPropagation(); startEdit(r); }}
                                    >
                                      <IoPencilOutline size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      title="Delete"
                                      onClick={(e) => { e.stopPropagation(); handleDeleteComment(r, c.id); }}
                                    >
                                      <IoTrashOutline size={13} />
                                    </button>
                                  </div>
                                )}
                              </div>
                              {editingId === r.id ? (
                                <div className="review-edit-box" onClick={(e) => e.stopPropagation()}>
                                  <textarea autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} />
                                  <div className="review-edit-box-actions">
                                    <button type="button" className="cancel" onClick={cancelEdit}>Cancel</button>
                                    <button type="button" className="save" onClick={() => saveEdit(r.id, c.id)}>Save</button>
                                  </div>
                                </div>
                              ) : (
                                <div className="review-reply-body">
                                  {r.body}
                                  {r.edited && <span className="review-edited-tag"> (edited)</span>}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      className="review-reply-form"
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={(e) => { e.preventDefault(); submitReply(c.id); }}
                    >
                      <input
                        type="text"
                        placeholder="Reply..."
                        value={replyDrafts[c.id] || ""}
                        onChange={(e) => setReplyDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                      />
                      <button type="submit" disabled={!replyDrafts[c.id]?.trim()}>Reply</button>
                    </form>
                  </div>
                ))
              ) : (
                <div className="empty">
                  {search
                    ? "No comments match your search."
                    : "No comments yet. Switch to the comment tool and click anywhere on the design to leave one."}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {modal && (
        <Modal type={modal.type} context={modal.context || {}} onClose={refreshAfterVersionAdd} />
      )}
    </div>
  );
}