import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../context/AppContext";
import { prototypeCommentsAPI, prototypeVersionsAPI, prototypeShapesAPI } from "../services/api";
import { formatRelativeTime } from "../utils/helpers";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import {
  IoArrowBack,
  IoClose,
  IoSearch,
  IoChatbubbleOutline,
  IoTrashOutline,
  IoPencilOutline,
  IoChevronDown,
  IoSquareOutline,
  IoArrowUpOutline,
  IoTextOutline,
  IoHandLeftOutline,
  IoRemoveOutline,
  IoAddOutline,
  IoConstructOutline,
  IoCloseCircle,
} from "react-icons/io5";


//pdf loading 
let pdfjsLibPromise = null;
function loadPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import(
      "https://esm.sh/pdfjs-dist@4.0.379/build/pdf.mjs"
    ).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc =
        "https://esm.sh/pdfjs-dist@4.0.379/build/pdf.worker.mjs";
      return lib;
    });
  }
  return pdfjsLibPromise;
}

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

// icon tool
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

// bnmasdfghjklqwerty 
function PanelToggleIcon({ side }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3" fill="none" />
      <rect x={side === "left" ? "1.5" : "9.5"} y="2.5" width="5" height="11" rx="1" fill="currentColor" />
    </svg>
  );
}
//Flatten server fields into canvas-ready data for simpler canvas code..
function mapShapeFromApi(a) {
  return { id: a.id, type: a.type, versionId: a.versionId, authorId: a.authorId, author: a.author, ...a.data };
}

//Consistent author colors across pins, popovers, and sidebar avatars.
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
function ReviewCanvasContent({ content, name, withBanner, mediaRef, onMediaLoad, pdfPages, pdfPageIndex, pdfPagesLoading }) {
  const cls = `review-canvas-media${withBanner ? " with-banner" : ""}`;
  const key = `${content.id || "current"}-${content.type}`;
  if (content.type === "IMAGE" && content.fileUrl) {
    return <img key={key} ref={mediaRef} className={cls} src={content.fileUrl} alt={name} onLoad={onMediaLoad} />;
  }
  if (content.type === "PDF" && content.fileUrl) {
    // Renders current PDF page without iframe or browser toolbar.
    if (pdfPages && pdfPages.length > 0) {
      const src = pdfPages[Math.min(pdfPageIndex, pdfPages.length - 1)];
      return (
        <img
          key={`${key}-${pdfPageIndex}`}
          ref={mediaRef}
          className={cls}
          src={src}
          alt={`${name} — page ${pdfPageIndex + 1}`}
          onLoad={onMediaLoad}
        />
      );
    }
    return (
      <div className="review-pdf-loading">
        <div className="review-pdf-loading-spinner" />
        <span>{pdfPagesLoading ? "Loading document…" : "Couldn't load this document."}</span>
      </div>
    );
  }
  if (content.type === "URL" && content.externalUrl) {
    return <iframe key={key} ref={mediaRef} className={cls} src={content.externalUrl} title={name} onLoad={onMediaLoad} />;
  }
  if (content.type === "HTML" && content.htmlCode) {
    return <iframe key={key} ref={mediaRef} className={cls} srcDoc={content.htmlCode} title={name} onLoad={onMediaLoad} />;
  }
  return <div className="empty">Nothing to preview yet.</div>;
}

export default function PrototypeReview({ prototype, onClose }) {
  const { state } = useApp();
  const currentUserName = state.session?.name || "You";
  const currentUserId = state.session?.id;
  const isAdmin = ["admin", "super_admin"].includes(state.session?.role);

  // Local prototype state enables immediate Restore updates without parent re-render.
  const [livePrototype, setLivePrototype] = useState(prototype);

  // ── Comments ──
  const [comments, setComments] = useState([]); // top-level pins, each with .replies[]
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState("");

  const [tool, setTool] = useState("pointer"); // "pointer" | "comment" | "rectangle" | "arrow" | "pencil" | "text" | "hand"
  const [pendingPin, setPendingPin] = useState(null); // { x, y } while composing a brand-new pin
  const [newCommentText, setNewCommentText] = useState("");
  const [posting, setPosting] = useState(false);

 //Zoom supports Ctrl/Cmd scroll and keyboard shortcuts; hand tool enables canvas panning.
  const [zoom, setZoom] = useState(1); // 1 = 100%
  const ZOOM_MIN = 0.25;
  const ZOOM_MAX = 3;
  const zoomIn = () => setZoom((z) => Math.min(ZOOM_MAX, Math.round((z + 0.1) * 100) / 100));
  const zoomOut = () => setZoom((z) => Math.max(ZOOM_MIN, Math.round((z - 0.1) * 100) / 100));
  const zoomReset = () => setZoom(1);

  // ── Markup tools (rectangle / arrow / pencil / text) — visual annotations
  // drawn on the canvas, kept client-side alongside the pinned comments. ──
  const [markups, setMarkups] = useState([]);
  const [drawingMarkup, setDrawingMarkup] = useState(null); // shape currently being dragged out
  const [editingText, setEditingText] = useState(null); // { id, x, y, value } while typing a text markup
  const panRef = useRef(null); // hand-tool drag state (not reactive, doesn't need a re-render)
  const canvasWrapRef = useRef(null);

  const [hoverId, setHoverId] = useState(null);
  const [hoverMarkupId, setHoverMarkupId] = useState(null); // markup currently moused-over, for its delete (×) handle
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
  const [showVersionsMenu, setShowVersionsMenu] = useState(false);
  const [showComments, setShowComments] = useState(true);
  const [showPreview, setShowPreview] = useState(true); // vwxyzabcd

  // Toolbar visibility toggle resets active tool to pointer when hidden.
  const [showToolbar, setShowToolbar] = useState(true);
  function toggleToolbar() {
    setShowToolbar((v) => {
      if (v) setTool("pointer");
      return !v;
    });
  }

//PDF pages render client-side as images with clickable sidebar thumbnails.
  const [pdfPages, setPdfPages] = useState([]);
  const [pdfPageIndex, setPdfPageIndex] = useState(0);
  const [pdfPagesLoading, setPdfPagesLoading] = useState(true);

  // qrstuvwxyz — picking the comment tool always brings the sidebar back too
  function activateCommentTool() {
    setTool((t) => (t === "comment" ? "pointer" : "comment"));
    setShowComments(true);
  }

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
      .catch(() => { })
      .finally(() => setVersionsLoading(false));
  }

  const canvasRef = useRef(null);
  const threadRefs = useRef({});

 //Scopes confirmation popup inside review overlay to prevent incorrect page positioning.
  const overlayRef = useRef(null);

  // Pins delete confirmation inside overlay, preventing detached popups.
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

  //Sync iframe content height.
  const mediaRef = useRef(null);
  // Tracks applied height to prevent resize feedback loops.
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
    //Prevent resize feedback loops.
      if (prev && h > prev * 1.15) return;
      if (Math.abs(h - prev) < 2) return;
      lastHeightRef.current = h;
      el.style.height = `${h}px`;
    } catch {
      // Handle cross-origin scrolling.
    }
  }

  function handleMediaLoad() {
    resizeMediaToContent();
    const el = mediaRef.current;
    if (!el || el.tagName !== "IFRAME") return;
    try {
      const doc = el.contentDocument;
      if (!doc) return;
      // Keep iframe height synchronized.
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

  // Persist shapes like comments.
  useEffect(() => {
    let cancelled = false;
    prototypeShapesAPI
      .list(livePrototype.id)
      .then((data) => { if (!cancelled) setMarkups(data.map(mapShapeFromApi)); })
      .catch(() => { /* markup history is a nice-to-have, same as versions below */ });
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

  // Lock document scrolling underneath.
  useEffect(() => {
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, []);

  // Keyboard zoom shortcuts supported.
  useEffect(() => {
    function handleKeyDown(e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomIn(); }
      else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomOut(); }
      else if (e.key === "0") { e.preventDefault(); zoomReset(); }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Ctrl-scroll zooms canvas safely.
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    function handleWheel(e) {
      if (!(e.ctrlKey || e.metaKey)) return; // plain scroll still scrolls/pans normally
      e.preventDefault();
      if (e.deltaY < 0) zoomIn(); else zoomOut();
    }
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, []);

  const activeVersion = useMemo(
    () => (activeVersionId ? versions.find((v) => v.id === activeVersionId) || null : null),
    [activeVersionId, versions]
  );
  const displayedContent = activeVersion || livePrototype;
  const viewingHistory = activeVersion !== null;

  // Reset iframe height before mounting.
  useEffect(() => {
    if (mediaRef.current) mediaRef.current.style.height = "";
    lastHeightRef.current = 0;
  }, [displayedContent]);

  // Render PDF pages progressively with pdf.js.
  useEffect(() => {
    setPdfPageIndex(0);
    if (displayedContent.type !== "PDF" || !displayedContent.fileUrl) {
      setPdfPages([]);
      setPdfPagesLoading(true);
      return;
    }
    let cancelled = false;
    setPdfPages([]);
    setPdfPagesLoading(true);

    (async () => {
      try {
        const pdfjsLib = await loadPdfJs();
        const pdf = await pdfjsLib.getDocument(displayedContent.fileUrl).promise;
        if (cancelled) return;
        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelled) return;
          const page = await pdf.getPage(i);
          // Increase PDF rendering scale.
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
          if (cancelled) return;
          const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
          setPdfPages((prev) => [...prev, dataUrl]);
        }
      } catch (err) {
        console.error("[pdf] failed to render pages:", err.message);
      } finally {
        if (!cancelled) setPdfPagesLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [displayedContent.type, displayedContent.fileUrl]);

  // Filter comments by content.
  const versionComments = useMemo(() => {
    const inVersion = comments.filter((c) => (activeVersionId ? c.versionId === activeVersionId : c.versionId == null));
    if (displayedContent.type !== "PDF" || !displayedContent.fileUrl) return inVersion;
    return inVersion.filter((c) => c.page == null || c.page === pdfPageIndex);
  }, [comments, activeVersionId, displayedContent.type, displayedContent.fileUrl, pdfPageIndex]);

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

  // Filter shapes by version.
  const activeMarkups = useMemo(
    () => markups.filter((m) => (activeVersionId ? m.versionId === activeVersionId : m.versionId == null)),
    [markups, activeVersionId]
  );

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
    // Position relative to document.
    const x = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
    const y = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
    setPendingPin({ x, y });
    setNewCommentText("");
  }

  function canvasPct(e) {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100),
      y: clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100),
    };
  }

  // Correct arrowhead scaling; anchor delete handle safely.
  function markupAnchor(m) {
    if (m.type === "rectangle") return { x: Math.max(m.x1, m.x2), y: Math.min(m.y1, m.y2) };
    if (m.type === "arrow") return { x: m.x2, y: m.y2 };
    if (m.type === "pencil") return m.points?.[0] || { x: 0, y: 0 };
    if (m.type === "text") return { x: m.x, y: m.y };
    return { x: 0, y: 0 };
  }

  function arrowHeadPoints(x1, y1, x2, y2) {
    const rect = canvasRef.current?.getBoundingClientRect();
    const scaleX = rect?.width ? rect.width / 100 : 1;
    const scaleY = rect?.height ? rect.height / 100 : 1;

    const px1 = x1 * scaleX, py1 = y1 * scaleY;
    const px2 = x2 * scaleX, py2 = y2 * scaleY;
    let dx = px2 - px1, dy = py2 - py1;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const nx = -dy, ny = dx;

    const headLen = 10;  // px, in real screen pixels regardless of zoom
    const headHalfWidth = 4.5; // px

    const baseX = px2 - dx * headLen;
    const baseY = py2 - dy * headLen;
    const leftX = (baseX + nx * headHalfWidth) / scaleX;
    const leftY = (baseY + ny * headHalfWidth) / scaleY;
    const rightX = (baseX - nx * headHalfWidth) / scaleX;
    const rightY = (baseY - ny * headHalfWidth) / scaleY;

    return `${x2},${y2} ${leftX},${leftY} ${rightX},${rightY}`;
  }

  function handleOverlayMouseDown(e) {
    if (!canvasRef.current) return; // klmnopqrst — markup tools now work on old versions too

    // Prevent mousedown focus stealing.
    e.preventDefault();

    if (tool === "rectangle" || tool === "arrow") {
      const { x, y } = canvasPct(e);
      setDrawingMarkup({ id: `m${Date.now()}`, type: tool, x1: x, y1: y, x2: x, y2: y, versionId: activeVersionId });
    } else if (tool === "pencil") {
      const { x, y } = canvasPct(e);
      setDrawingMarkup({ id: `m${Date.now()}`, type: "pencil", points: [{ x, y }], versionId: activeVersionId });
    } else if (tool === "text") {
      const { x, y } = canvasPct(e);
      setEditingText({ id: `m${Date.now()}`, x, y, value: "" });
    } else if (tool === "hand" && canvasWrapRef.current) {
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: canvasWrapRef.current.scrollLeft,
        scrollTop: canvasWrapRef.current.scrollTop,
      };
    }
  }

  function handleOverlayMouseMove(e) {
    if (drawingMarkup) {
      const { x, y } = canvasPct(e);
      if (drawingMarkup.type === "pencil") {
        setDrawingMarkup((d) => ({ ...d, points: [...d.points, { x, y }] }));
      } else {
        setDrawingMarkup((d) => ({ ...d, x2: x, y2: y }));
      }
    } else if (tool === "hand" && panRef.current && canvasWrapRef.current) {
      canvasWrapRef.current.scrollLeft = panRef.current.scrollLeft - (e.clientX - panRef.current.startX);
      canvasWrapRef.current.scrollTop = panRef.current.scrollTop - (e.clientY - panRef.current.startY);
    }
  }

  // rewqasdfzxcv — fire-and-forget save; canvas already shows the shape
  // optimistically, this just reconciles the temp id with the real one
  function persistShape(shape) {
    const { id, type, versionId, ...data } = shape;
    prototypeShapesAPI
      .create(livePrototype.id, { type, versionId, data })
      .then((created) => {
        setMarkups((prev) => prev.map((m) => (m.id === id ? mapShapeFromApi(created) : m)));
      })
      .catch((err) => console.error("[shapes] save failed:", err.message));
  }

  function handleOverlayMouseUp() {
    if (drawingMarkup) {
      setMarkups((prev) => [...prev, drawingMarkup]);
      persistShape(drawingMarkup);
      setDrawingMarkup(null);
    }
    panRef.current = null;
  }

  // Delete markup with server-side authorization.
  function canDeleteMarkup(m) {
    if (isAdmin) return true;
    if (!m.authorId) return true; // not-yet-synced local shape, or legacy data with no author
    return m.authorId === currentUserId;
  }

  function handleDeleteMarkup(id) {
    setMarkups((prev) => prev.filter((m) => m.id !== id));
    if (typeof id === "number") {
      prototypeShapesAPI.remove(id).catch((err) => console.error("[shapes] delete failed:", err.message));
    }
  }

  function finalizeText() {
    if (editingText && editingText.value.trim()) {
      const shape = { id: editingText.id, type: "text", x: editingText.x, y: editingText.y, value: editingText.value.trim(), versionId: activeVersionId };
      setMarkups((prev) => [...prev, shape]);
      persistShape(shape);
    }
    setEditingText(null);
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
        // Store pin’s PDF page for accurate display.
        page: displayedContent.type === "PDF" ? pdfPageIndex : undefined,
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

  // Enforces super-admin ownership for comment edits and deletion.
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
          <div className="review-breadcrumb">
            <button type="button" className="review-crumb review-crumb-name" onClick={onClose} title="Back to prototypes">
              {livePrototype.name}
            </button>
            <span className="review-crumb-sep">›</span>
            <button
              type="button"
              className={`review-crumb-versions${showVersionsMenu ? " open" : ""}`}
              onClick={() => setShowVersionsMenu((v) => !v)}
            >
              {viewingHistory ? `Version ${activeVersion.version}` : "Current"}
              <IoChevronDown size={13} className="review-crumb-caret" />
            </button>

            {showVersionsMenu && (
              <div className="review-versions-dropdown">
                <div className="review-versions-dropdown-head">
                  <div className="review-versions-dropdown-title">Versions</div>
                  <div className="review-versions-dropdown-subtitle">{livePrototype.name}</div>
                </div>

                {isAdmin && (
                  <div className="review-versions-dropdown-actions">
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        setModal({ type: "prototypeVersion", context: { prototypeId: livePrototype.id } });
                        setShowVersionsMenu(false);
                      }}
                    >
                      <Icon name="plus" /> Add Version
                    </button>
                  </div>
                )}

                <div className="review-versions-dropdown-list">
                  <div
                    className={`review-versions-dropdown-row${!viewingHistory ? " active" : ""}`}
                    onClick={() => { goToCurrent(); setShowVersionsMenu(false); }}
                  >
                    <div className="review-versions-dropdown-row-top">
                      <span className="review-versions-dropdown-row-version">Current</span>
                      <span className="review-versions-dropdown-row-badge">Live</span>
                    </div>
                    <div className="review-versions-dropdown-row-meta">
                      Updated {formatRelativeTime(livePrototype.updatedAt)} ago
                    </div>
                  </div>

                  {versionsLoading ? (
                    <div className="empty">Loading versions…</div>
                  ) : (
                    versions.map((v) => (
                      <div
                        key={v.id}
                        className={`review-versions-dropdown-row${activeVersionId === v.id ? " active" : ""}`}
                        onClick={() => { goToVersion(v); setShowVersionsMenu(false); }}
                      >
                        <div className="review-versions-dropdown-row-top">
                          <span className="review-versions-dropdown-row-version">Version {v.version}</span>
                          {isAdmin && (
                            <button
                              type="button"
                              className="icon-btn review-version-delete"
                              title="Delete this version"
                              onClick={(e) => { e.stopPropagation(); handleDeleteVersion(v); }}
                            >
                              <IoTrashOutline size={13} />
                            </button>
                          )}
                        </div>
                        <div className="review-versions-dropdown-row-meta">
                          {v.createdByName || "Someone"} · {formatRelativeTime(v.createdAt)} ago
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="review-topbar-right">
          <button
            type="button"
            className={`icon-btn review-toolbar-toggle${showToolbar ? " active" : ""}`}
            title={showToolbar ? "Hide editor tools" : "Show editor tools"}
            onClick={toggleToolbar}
          >
            <IoConstructOutline size={17} />
          </button>

          {showToolbar && (
            <>
              <div className="review-topbar-divider" />
              <div className="review-tool-group">
                <button
                  type="button"
                  className={`icon-btn${tool === "comment" ? " active" : ""}`}
                  title={viewingHistory ? "Switch to the current version to add comments" : "Comment"}
                  disabled={viewingHistory}
                  onClick={activateCommentTool}
                >
                  <IoChatbubbleOutline size={17} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${tool === "rectangle" ? " active" : ""}`}
                  title="Rectangle"
                  onClick={() => setTool((t) => (t === "rectangle" ? "pointer" : "rectangle"))}
                >
                  <IoSquareOutline size={17} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${tool === "arrow" ? " active" : ""}`}
                  title="Arrow"
                  onClick={() => setTool((t) => (t === "arrow" ? "pointer" : "arrow"))}
                >
                  <IoArrowUpOutline size={17} className="review-arrow-icon" />
                </button>
                <button
                  type="button"
                  className={`icon-btn${tool === "pencil" ? " active" : ""}`}
                  title="Draw"
                  onClick={() => setTool((t) => (t === "pencil" ? "pointer" : "pencil"))}
                >
                  <IoPencilOutline size={17} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${tool === "text" ? " active" : ""}`}
                  title="Text"
                  onClick={() => setTool((t) => (t === "text" ? "pointer" : "text"))}
                >
                  <IoTextOutline size={17} />
                </button>
                <button
                  type="button"
                  className={`icon-btn${tool === "hand" ? " active" : ""}`}
                  title="Pan (Ctrl/Cmd + scroll to zoom)"
                  onClick={() => setTool((t) => (t === "hand" ? "pointer" : "hand"))}
                >
                  <IoHandLeftOutline size={17} />
                </button>
              </div>
            </>
          )}

          <div className="review-topbar-divider" />

          <div className="review-zoom-group">
            <button type="button" className="icon-btn" title="Zoom out (Ctrl/Cmd + -)" onClick={zoomOut} disabled={zoom <= ZOOM_MIN}>
              <IoRemoveOutline size={16} />
            </button>
            <button type="button" className="review-zoom-value" title="Reset zoom (Ctrl/Cmd + 0)" onClick={zoomReset}>
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" className="icon-btn" title="Zoom in (Ctrl/Cmd + +)" onClick={zoomIn} disabled={zoom >= ZOOM_MAX}>
              <IoAddOutline size={16} />
            </button>
          </div>
        </div>
      </div>

      <div className="review-body">
        {showPreview && (
          <aside
            className={`review-versions-sidebar review-versions-sidebar--single${displayedContent.type === "PDF" && displayedContent.fileUrl ? " review-versions-sidebar--pdf" : ""
              }`}
          >
            <div className="review-versions-head">
              <span>Preview</span>
              <button type="button" className="icon-btn" onClick={() => setShowPreview(false)} title="Close">
                <IoClose size={16} />
              </button>
            </div>

            {displayedContent.type === "PDF" && displayedContent.fileUrl ? (
              // PDF thumbnails enable per-page navigation in the main canvas.
              <div className="review-pdf-pages-list">
                {pdfPages.map((src, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`review-pdf-page-thumb${i === pdfPageIndex ? " active" : ""}`}
                    onClick={() => setPdfPageIndex(i)}
                    title={`Page ${i + 1}`}
                  >
                    <img src={src} alt="" draggable={false} />
                    <span className="review-pdf-page-label">Page {i + 1}</span>
                  </button>
                ))}
                {pdfPagesLoading && (
                  <div className="review-pdf-pages-loading">
                    <div className="review-pdf-loading-spinner" />
                    <span>{pdfPages.length ? "Loading more pages…" : "Loading pages…"}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="review-versions-list">
                <div className="review-version-card is-current active">
                  <div className="review-version-card-thumb">
                    <VersionThumb content={displayedContent} />
                    <div className="review-version-card-badges">
                      <span className="badge type">
                        {viewingHistory ? `v${activeVersion.version}` : typeAbbrev(livePrototype.type)}
                      </span>
                    </div>
                  </div>
                  <div className="review-version-info">
                    <div className="review-version-title-row">
                      <span className="review-version-title">
                        {viewingHistory ? `Version ${activeVersion.version}` : "Current"}
                      </span>
                      {!viewingHistory && <span className="review-version-current-badge">Live</span>}
                    </div>
                    <div className="review-version-meta">
                      {viewingHistory
                        ? `${activeVersion.createdByName || "Someone"} · ${formatRelativeTime(activeVersion.createdAt)} ago`
                        : `Updated ${formatRelativeTime(livePrototype.updatedAt)} ago`}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}

        <div
          className={`review-canvas-wrap${tool === "hand" ? " hand-tool" : ""}`}
          ref={canvasWrapRef}
          // Disable scroll anchoring during asynchronous content resizing.
          style={{ overflowAnchor: "none" }}
        >
          {!showPreview && (
            <button
              type="button"
              className="icon-btn review-canvas-float-toggle review-canvas-float-toggle--left"
              title="Show sidebar"
              onClick={() => setShowPreview(true)}
            >
              <PanelToggleIcon side="left" />
            </button>
          )}

          {!showComments && (
            <button
              type="button"
              className="icon-btn review-canvas-float-toggle review-canvas-float-toggle--right"
              title="Show comments panel"
              onClick={() => setShowComments(true)}
            >
              <PanelToggleIcon side="right" />
            </button>
          )}

          <div
            className="review-canvas"
            ref={canvasRef}
            style={{ transform: `scale(${zoom})`, overflowAnchor: "none" }}
          >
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
              pdfPages={pdfPages}
              pdfPageIndex={pdfPageIndex}
              pdfPagesLoading={pdfPagesLoading}
            />

            <div
              className={`review-canvas-overlay${tool === "hand"
                  ? " hand-mode"
                  : tool !== "pointer" && !(viewingHistory && tool === "comment")
                    ? " comment-mode"
                    : ""
                }`}
              onClick={handleCanvasClick}
              onMouseDown={handleOverlayMouseDown}
              onMouseMove={handleOverlayMouseMove}
              onMouseUp={handleOverlayMouseUp}
            >
              <svg className="review-markup-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
                {activeMarkups.map((m) => {
                  if (m.type === "rectangle") {
                    const x = Math.min(m.x1, m.x2), y = Math.min(m.y1, m.y2);
                    return (
                      <rect
                        key={m.id}
                        x={x} y={y}
                        width={Math.abs(m.x2 - m.x1)} height={Math.abs(m.y2 - m.y1)}
                        className="review-markup-rect"
                        onMouseEnter={() => tool === "pointer" && setHoverMarkupId(m.id)}
                        onMouseLeave={() => setHoverMarkupId((id) => (id === m.id ? null : id))}
                      />
                    );
                  }
                  if (m.type === "arrow") {
                    return (
                      <g
                        key={m.id}
                        onMouseEnter={() => tool === "pointer" && setHoverMarkupId(m.id)}
                        onMouseLeave={() => setHoverMarkupId((id) => (id === m.id ? null : id))}
                      >
                        <line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} className="review-markup-arrow" />
                        <polygon points={arrowHeadPoints(m.x1, m.y1, m.x2, m.y2)} className="review-markup-arrowhead" />
                      </g>
                    );
                  }
                  if (m.type === "pencil") {
                    const d = m.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
                    return (
                      <path
                        key={m.id}
                        d={d}
                        className="review-markup-pencil"
                        fill="none"
                        onMouseEnter={() => tool === "pointer" && setHoverMarkupId(m.id)}
                        onMouseLeave={() => setHoverMarkupId((id) => (id === m.id ? null : id))}
                      />
                    );
                  }
                  return null;
                })}
                {drawingMarkup && drawingMarkup.type === "rectangle" && (
                  <rect
                    x={Math.min(drawingMarkup.x1, drawingMarkup.x2)}
                    y={Math.min(drawingMarkup.y1, drawingMarkup.y2)}
                    width={Math.abs(drawingMarkup.x2 - drawingMarkup.x1)}
                    height={Math.abs(drawingMarkup.y2 - drawingMarkup.y1)}
                    className="review-markup-rect drawing"
                  />
                )}
                {drawingMarkup && drawingMarkup.type === "arrow" && (
                  <g>
                    <line
                      x1={drawingMarkup.x1} y1={drawingMarkup.y1} x2={drawingMarkup.x2} y2={drawingMarkup.y2}
                      className="review-markup-arrow drawing"
                    />
                    <polygon
                      points={arrowHeadPoints(drawingMarkup.x1, drawingMarkup.y1, drawingMarkup.x2, drawingMarkup.y2)}
                      className="review-markup-arrowhead"
                    />
                  </g>
                )}
                {drawingMarkup && drawingMarkup.type === "pencil" && (
                  <path
                    d={drawingMarkup.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ")}
                    className="review-markup-pencil drawing"
                    fill="none"
                  />
                )}
              </svg>

              {activeMarkups.filter((m) => m.type === "text").map((m) => (
                <div
                  key={m.id}
                  className="review-markup-text"
                  onMouseEnter={() => tool === "pointer" && setHoverMarkupId(m.id)}
                  onMouseLeave={() => setHoverMarkupId((id) => (id === m.id ? null : id))}
                  style={{
                    left: `${m.x}%`,
                    top: `${m.y}%`,
                    // Text annotations have no rectangle background.
                    border: "none",
                    background: "none",
                    boxShadow: "none",
                    padding: 0,
                    textShadow: "0 0 4px #fff, 0 0 4px #fff, 0 1px 3px rgba(255,255,255,0.9)",
                  }}
                >
                  {m.value}
                </div>
              ))}

              {tool === "pointer" && hoverMarkupId != null && (() => {
                const m = activeMarkups.find((mk) => mk.id === hoverMarkupId);
                if (!m || !canDeleteMarkup(m)) return null;
                const anchor = markupAnchor(m);
                return (
                  <button
                    type="button"
                    className="review-markup-delete"
                    style={{ left: `${anchor.x}%`, top: `${anchor.y}%` }}
                    title="Remove this markup"
                    onMouseEnter={() => setHoverMarkupId(m.id)}
                    onMouseLeave={() => setHoverMarkupId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteMarkup(m.id);
                      setHoverMarkupId(null);
                    }}
                  >
                    <IoCloseCircle size={18} />
                  </button>
                );
              })()}

              {editingText && (
                <input
                  autoFocus
                  className="review-markup-text-input"
                  style={{
                    left: `${editingText.x}%`,
                    top: `${editingText.y}%`,
                    // Same plain-text treatment while typing — a thin
                    // underline to show where the input is, not a red box.
                    border: "none",
                    borderBottom: "1.5px solid #ef4444",
                    borderRadius: 0,
                    background: "none",
                    boxShadow: "none",
                    padding: "0 1px",
                  }}
                  value={editingText.value}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setEditingText((s) => ({ ...s, value: e.target.value }))}
                  onBlur={finalizeText}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") finalizeText();
                    if (e.key === "Escape") setEditingText(null);
                  }}
                />
              )}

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
              onClick={() => { setTool("comment"); setShowComments(true); }}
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