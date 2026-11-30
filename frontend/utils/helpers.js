export function formatDate(value, options = {}) {
  if (!value) return "—";
 
  // (e.g. "2026-08-12T00:00:00.000Z") coming straight from Prisma 
  const datePart = String(value).slice(0, 10);
  const d = new Date(`${datePart}T00:00:00`);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: options.year === false ? undefined : "numeric",
  }).format(d);
}

export function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

// Relative "time since" label for post-style timestamps (LinkedIn/Twitter style):
// <1m -> "now", <60m -> "Xm", <24h -> "Xh", <30d -> "Xd", <12mo -> "Xmo", else -> "Xy"
export function formatRelativeTime(value) {
  if (!value) return "";
  const then = new Date(value).getTime();
  if (isNaN(then)) return "";

  const diffMs = Date.now() - then;
  // Future-dated (e.g. scheduled but not yet published) — show the date instead
  if (diffMs < 0) return formatDate(value);

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const month = 30 * day;
  const year = 365 * day;

  if (diffMs < minute) return "now";
  if (diffMs < hour) return `${Math.floor(diffMs / minute)}m`;
  if (diffMs < day) return `${Math.floor(diffMs / hour)}h`;
  if (diffMs < month) return `${Math.floor(diffMs / day)}d`;
  if (diffMs < year) return `${Math.floor(diffMs / month)}mo`;
  return `${Math.floor(diffMs / year)}y`;
}

// Turns any bare URL in already-escaped HTML text into a clickable <a> tag
function linkifyText(html) {
  const urlRegex = /((?:https?:\/\/|www\.)[^\s<]+)/gi;
  return html.replace(urlRegex, (match) => {
    let url = match;
    let trailing = "";
    const trailingMatch = url.match(/[),.!?;:]+$/);
    if (trailingMatch) {
      trailing = trailingMatch[0];
      url = url.slice(0, -trailing.length);
    }
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color:#0a66c2;text-decoration:underline;word-break:break-all;">${url}</a>${trailing}`;
  });
}

// Escapes raw text for safe HTML injection, then applies a tiny subset of
// Markdown so content typed into description/caption fields renders properly:
//   **bold text**  ->  <strong>bold text</strong>
//   newlines       ->  <br/>
//   bare URLs      ->  clickable <a> links (WYSIWYG-style auto-link)
// Used anywhere user-typed text (captions, descriptions) needs to render
// with real line breaks, bold, and clickable links instead of showing
// literal **, \n, and plain-text URLs.
export function renderRichText(text) {
  if (!text) return "";
  const escaped = String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const bolded = escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const withBreaks = bolded.replace(/\n/g, "<br/>");
  return linkifyText(withBreaks);
}

// Detects whether a caption/description field actually contains real pasted
// HTML markup (the "HTML" tab in the Text/HTML toggle), as opposed to plain
// text that merely happens to contain a "<" somewhere — e.g. "<1mm",
// "<5000 gal", or a stray comparison symbol. The previous check,
// /<[a-z][\s\S]*>/i.test(text), matched a "<letter" ANYWHERE in the string
// followed by a ">" anywhere after it, so plain captions containing that
// kind of text got misdetected as HTML — flipping them into the HTML editor
// tab and, if the field was then round-tripped through stripHtml(), losing
// content that was never actually markup.
// Real pasted HTML starts with a tag (after whitespace/BOM), so anchoring
// the check to the start of the string is both simpler and far more
// reliable for this use case.
export function looksLikeHtml(text) {
  return /^\s*<[a-z][^>]*>/i.test(text || "");
}

export function slugId(prefix, value) {
  return `${prefix}-${String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}-${Date.now().toString(36)}`;
}

// Turns "App Download Drive" into "app-download-drive" for SEO-friendly URLs
export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "") || "item";
}

// Builds a "7-app-download-drive" style URL segment: numeric id up front (so
// routing/lookups stay simple) with a readable, SEO-friendly slug after it.
export function withSlug(id, name) {
  return `${id}-${slugify(name)}`;
}

// Given a route param like "7-app-download-drive" (or a bare "7"), extracts
// the numeric id. Returns NaN for anything that doesn't start with a number.
export function idFromParam(param) {
  return parseInt(param, 10);
}

export function isEmailType(typeId, promotionTypes) {
  // Use String coercion so numeric DB ids (4) and string form values ("4") both match
  const type = promotionTypes?.find((item) => String(item.id) === String(typeId));
  return String(typeId) === "email" || type?.name?.toLowerCase().includes("email") || false;
}

export function isSocialType(typeId, promotionTypes) {
  // Use String coercion so numeric DB ids and string form values both match
  const type = promotionTypes?.find((item) => String(item.id) === String(typeId));
  if (String(typeId) === "social" || type?.name?.toLowerCase().includes("social")) return true;
  // Fallback: in this app every non-email type is treated as a social/caption-based promotion.
  return !isEmailType(typeId, promotionTypes);
}

export function getTypeName(typeId, promotionTypes) {
  return promotionTypes?.find((t) => t.id === typeId)?.name || typeId;
}

// A campaign is "Past" once its end date (or start date, if no end date) has gone by.
// Everything else — running now or scheduled for later — counts as "Upcoming".
export function getCampaignPhase(campaign) {
  const referenceDate = campaign?.endDate || campaign?.startDate;
  if (!referenceDate) return "upcoming";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(referenceDate);
  end.setHours(0, 0, 0, 0);

  return end < today ? "past" : "upcoming";
}

// A promotion's phase relative to *today* (the real current date, computed
// fresh on every call — never hardcoded): "past" (scheduled date has gone
// by), "today" (scheduled for today — should be highlighted in the UI), or
// "upcoming" (scheduled for a future date, or no date set at all).
export function getPromotionPhase(promo) {
  const value = promo?.scheduledDate;
  if (!value) return "upcoming";

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Same "date-only" parsing as formatDate, so this lines up with what's displayed.
  const datePart = String(value).slice(0, 10);
  const scheduled = new Date(`${datePart}T00:00:00`);
  if (isNaN(scheduled.getTime())) return "upcoming";
  scheduled.setHours(0, 0, 0, 0);

  if (scheduled.getTime() === today.getTime()) return "today";
  return scheduled < today ? "past" : "upcoming";
}

// Convenience check used to decide whether a promotion row/card needs the
// "Today" highlight treatment.
export function isPromotionToday(promo) {
  return getPromotionPhase(promo) === "today";
}

export function getClientByEmail(email, clients) {
  return clients?.find((c) => c.email.toLowerCase() === String(email).toLowerCase());
}

export function assignedClientNames(emails = [], clients = []) {
  if (!emails.length) return "No clients assigned";
  return emails.map((email) => getClientByEmail(email, clients)?.name || email).join(", ");
}

const NOTIFICATION_LABELS = {
  comment_added: "New comment",
  version_uploaded: "New creative uploaded",
  promotion_created: "New promotion added",
  promotion_pending_approval: "Sent for your approval",
  promotion_approved: "Approved",
  promotion_revision: "Revision requested",
};

export function notificationLabel(type) {
  return NOTIFICATION_LABELS[type] || "New update";
}

// Deterministic "random" follower count for the social preview card 
export function seededFollowerCount(seed) {
  const str = String(seed ?? "0");
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  // Land somewhere between 500 and 12,500 followers.
  const count = 500 + (hash % 12000);
  return count.toLocaleString("en-IN");
}

export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function buildVersionsFromFiles(files, promotionId, label, notes, existingVersions, sessionRole) {
  const usableFiles = files.filter((file) => file && file.name);
  const existingCount = existingVersions.filter((v) => v.promotionId === promotionId).length;
  const uploadedAt = new Date().toISOString();
  return Promise.all(
    usableFiles.map(async (file, index) => ({
      id: slugId("ver", `${label}-${file.name}-${index}`),
      promotionId,
      version: existingCount + index + 1,
      label: `${String(label).trim() || "Creative option"}${usableFiles.length > 1 ? ` ${index + 1}` : ""}`,
      fileName: file.name,
      fileType: file.type.includes("pdf") || file.name.toLowerCase().endsWith(".pdf") ? "pdf" : "image",
      uploadedBy: sessionRole === "admin" ? "Admin" : "Client",
      uploadedAt,
      url: await readFileAsDataURL(file),
      notes: String(notes || "").trim(),
    }))
  );
}