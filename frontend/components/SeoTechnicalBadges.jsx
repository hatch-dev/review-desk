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
