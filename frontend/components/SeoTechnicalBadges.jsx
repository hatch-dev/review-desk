export const URL_TYPE_LABELS = {
  page: "Crawlable Page",
  redirect: "Redirect",
  client_error: "Broken (4xx)",
  server_error: "Server Error (5xx)",
  failed: "Crawl Failed",
  blocked: "Blocked (robots.txt)",
  other: "Other Response",
};

export const CRAWLABILITY_LABELS = {
  crawlable: "Crawlable",
  redirect: "Redirects",
  error: "Error",
  failed: "Failed",
  blocked: "Blocked",
};

export const INDEXABILITY_LABELS = {
  indexable: "Indexable",
  not_indexable: "Not Indexable",
  unknown: "Unknown",
};

const TYPE_CLASS = {
  page: "content-score-good",
  redirect: "content-http-redirect",
  client_error: "content-http-error",
  server_error: "content-http-error",
  failed: "content-http-error",
  blocked: "content-sev-notice",
  other: "content-score-fair",
};

const INDEX_CLASS = {
  indexable: "content-score-good",
  not_indexable: "content-score-fair",
  unknown: "content-score-none",
};

export function UrlTypeBadge({ type }) {
  return <span className={`badge content-small ${TYPE_CLASS[type] || "content-score-none"}`}>{URL_TYPE_LABELS[type] || type || "—"}</span>;
}

export function IndexabilityBadge({ value }) {
  return (
    <span className={`badge content-small ${INDEX_CLASS[value] || "content-score-none"}`} title="Based on crawl data only, not Google's index">
      {INDEXABILITY_LABELS[value] || value || "—"}
    </span>
  );
}

export function StatusCodeBadge({ status, statusClass }) {
  if (status == null) return <span className="badge content-small content-http-error">No response</span>;
  const cls = statusClass === "2xx" ? "content-score-good"
    : statusClass === "3xx" ? "content-http-redirect"
      : "content-http-error";
  return <span className={`badge content-small ${cls}`}>{status}</span>;
}

// ── Restored from the live build: canonical / sitemap / site-audit badges ──

export const CANONICAL_LABELS = {
  missing: "Missing",
  self: "Valid self-canonical",
  self_normalized: "Self (normalization mismatch)",
  other: "Points to another URL",
  redirect: "Points to a redirect",
  error: "Points to 4xx/5xx",
  blocked: "Target blocked by robots.txt",
  noindex: "Target has noindex",
  offsite: "Points to another domain",
  invalid: "Malformed",
  conflicting: "Conflicting tags",
  unverified: "Target not verified",
};

const CANONICAL_CLASS = {
  self: "content-score-good",
  self_normalized: "content-sev-notice",
  other: "content-sev-notice",
  missing: "content-sev-notice",
  unverified: "content-sev-notice",
  offsite: "content-sev-notice",
  redirect: "content-http-redirect",
  error: "content-http-error",
  invalid: "content-http-error",
  conflicting: "content-score-fair",
  blocked: "content-score-fair",
  noindex: "content-score-fair",
};

const SITEMAP_URL_CLASS = {
  ok: "content-score-good",
  duplicate: "content-score-fair",
  invalid: "content-http-error",
  offsite: "content-sev-notice",
  broken: "content-http-error",
  server_error: "content-http-error",
  redirect: "content-http-redirect",
  blocked: "content-score-fair",
  noindex: "content-score-fair",
  failed: "content-http-error",
  not_crawled: "content-sev-notice",
  unchecked: "content-score-none",
};

const SITEMAP_FILE_CLASS = {
  ok: "content-score-good",
  absent: "content-score-none",
  missing: "content-sev-notice",
  invalid: "content-http-error",
  error: "content-http-error",
  unreachable: "content-http-error",
};

export function CanonicalBadge({ state }) {
  const s = state || "missing";
  return <span className={`badge content-small ${CANONICAL_CLASS[s] || "content-score-none"}`}>{CANONICAL_LABELS[s] || s}</span>;
}

export function SitemapUrlStateBadge({ state, label }) {
  return <span className={`badge content-small ${SITEMAP_URL_CLASS[state] || "content-score-none"}`}>{label || state || "—"}</span>;
}

export function SitemapFileStateBadge({ state }) {
  return <span className={`badge content-small ${SITEMAP_FILE_CLASS[state] || "content-score-none"}`}>{state || "—"}</span>;
}

// Severity badge used in robots.txt / sitemap / host-variant issue lists.
export function AuditSeverityBadge({ severity }) {
  const cls = severity === "critical" ? "content-sev-critical" : severity === "warning" ? "content-score-fair" : "content-sev-notice";
  return <span className={`badge content-small ${cls}`}>{severity ? severity.charAt(0).toUpperCase() + severity.slice(1) : "—"}</span>;
}
