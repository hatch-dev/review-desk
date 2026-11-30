import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { clipboardToHtml, commentToHtml, commentToPlainText, sanitizeCommentHtml } from "../utils/richComment";

const TOOLBAR = [
  { cmd: "bold", label: "B", title: "Bold (Ctrl+B)", style: { fontWeight: 700 } },
  { cmd: "italic", label: "I", title: "Italic (Ctrl+I)", style: { fontStyle: "italic" } },
  { cmd: "underline", label: "U", title: "Underline (Ctrl+U)", style: { textDecoration: "underline" } },
  { cmd: "insertUnorderedList", label: "•", title: "Bulleted list" },
  { cmd: "insertOrderedList", label: "1.", title: "Numbered list" },
  { cmd: "createLink", label: "🔗", title: "Add link" },
];

// Rich-text comment box (Bold / Italic / Underline / lists / links).
// Drop-in replacement for a <textarea ref>: the ref exposes `.value`
// (get/set, sanitized HTML), `.text`, `.focus()` and `.scrollIntoView()`.
export const RichCommentEditor = forwardRef(function RichCommentEditor(
  { initialValue = "", onChange, placeholder = "Add feedback or context", minHeight = 90, autoFocus = false, labelledBy },
  ref
) {
  const surfaceRef = useRef(null);

  const isEmpty = () => {
    const el = surfaceRef.current;
    return el ? !el.textContent.trim() && !el.querySelector("ul,ol,hr") : true;
  };
  const getValue = () => (isEmpty() ? "" : sanitizeCommentHtml(surfaceRef.current.innerHTML));
  const setValue = (value) => {
    if (surfaceRef.current) surfaceRef.current.innerHTML = commentToHtml(value);
  };
  const emitChange = () => onChange?.(getValue());

  useLayoutEffect(() => {
    setValue(initialValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* unsupported */ }
  }, []);

  useEffect(() => {
    if (autoFocus) surfaceRef.current?.focus();
  }, [autoFocus]);

  useImperativeHandle(ref, () => ({
    get value() { return getValue(); },
    set value(next) { setValue(next); emitChange(); },
    get text() { return commentToPlainText(getValue()); },
    focus: () => surfaceRef.current?.focus(),
    scrollIntoView: (opts) => surfaceRef.current?.scrollIntoView(opts),
  }));

  const insertHtml = (html) => {
    if (!html) return;
    surfaceRef.current?.focus();
    if (!document.execCommand("insertHTML", false, html)) {
      const selection = window.getSelection();
      if (selection && selection.rangeCount) {
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const fragment = range.createContextualFragment(html);
        const last = fragment.lastChild;
        range.insertNode(fragment);
        if (last) {
          range.setStartAfter(last);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      } else {
        surfaceRef.current.insertAdjacentHTML("beforeend", html);
      }
    }
    emitChange();
  };

  // Paste / drop are sanitized so formatting from Docs/Word/web pages is kept
  // but scripts, images and styles never get into the comment.
  const handlePaste = (e) => {
    const html = clipboardToHtml(e.clipboardData);
    if (html) { e.preventDefault(); insertHtml(html); }
  };

  const handleDrop = (e) => {
    const dt = e.dataTransfer;
    if (!dt || (!dt.types.includes("text/html") && !dt.types.includes("text/plain"))) return;
    e.preventDefault();
    insertHtml(clipboardToHtml(dt));
  };

  const runCommand = (cmd) => {
    surfaceRef.current?.focus();
    if (cmd === "createLink") {
      const input = window.prompt("Link URL (https://…)");
      if (!input) return;
      const url = /^(https?:\/\/|mailto:|tel:)/i.test(input.trim()) ? input.trim() : `https://${input.trim()}`;
      document.execCommand("createLink", false, url);
    } else {
      document.execCommand(cmd, false, null);
    }
    emitChange();
  };

  return (
    <div className="rich-comment-editor">
      <div className="rich-comment-toolbar" role="toolbar" aria-label="Formatting">
        {TOOLBAR.map((btn) => (
          <button
            key={btn.cmd}
            type="button"
            title={btn.title}
            aria-label={btn.title}
            style={btn.style}
            // mousedown + preventDefault keeps the text selection in the editor
            onMouseDown={(e) => { e.preventDefault(); runCommand(btn.cmd); }}
          >
            {btn.label}
          </button>
        ))}
      </div>
      <div
        ref={surfaceRef}
        className="rich-comment-surface"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        // Accessible name: an external label id when given, else the placeholder.
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : placeholder}
        data-placeholder={placeholder}
        style={{ minHeight }}
        onInput={emitChange}
        onPaste={handlePaste}
        onDrop={handleDrop}
      />
    </div>
  );
});

// Read-only rendering of a stored comment (legacy plain text or rich HTML).
export function RichCommentContent({ body, className = "comment-body", style }) {
  return (
    <div
      className={`${className} rich-comment-content`}
      style={style}
      dangerouslySetInnerHTML={{ __html: commentToHtml(body) }}
    />
  );
}
