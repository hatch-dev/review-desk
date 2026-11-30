export const CONTENT_PAGE_STATUSES = [
  "Not Reviewed",
  "Needs Optimization",
  "In Progress",
  "Optimized",
  "Published",
  "Needs Refresh",
];

export function scoreBand(score) {
  if (score == null) return "none";
  if (score >= 80) return "good";
  if (score >= 50) return "fair";
  return "poor";
}

export function ScoreBadge({ score }) {
  return (
    <span className={`badge content-small content-score-${scoreBand(score)}`} title="Content health score (not a Google ranking)">
      {score == null ? "—" : score}
    </span>
  );
}

export function SeverityBadge({ severity }) {
  if (!severity) return null;
  const label = severity.charAt(0).toUpperCase() + severity.slice(1);
  return <span className={`badge content-small content-sev-${severity}`}>{label}</span>;
}

export function HttpBadge({ row }) {
  if (row.kind === "content") return null;
  if (row.httpStatus == null) {
    return <span className="badge content-small content-http-error" title={row.errorReason || ""}>No response</span>;
  }
  const cls = row.kind === "redirect" ? "content-http-redirect" : "content-http-error";
  return <span className={`badge content-small ${cls}`}>{row.httpStatus}</span>;
}

export function KindBadge({ kind }) {
  if (kind === "redirect") return <span className="badge content-small content-http-redirect">Redirect</span>;
  if (kind === "error") return <span className="badge content-small content-http-error">Error</span>;
  return <span className="badge content-small content-score-good">Content Page</span>;
}

export function StatusSelect({ value, onChange, disabled }) {
  return (
    <select
      className="select-inline content-table-select"
      value={value}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Page status"
    >
      {CONTENT_PAGE_STATUSES.map((s) => (
        <option key={s} value={s}>{s}</option>
      ))}
    </select>
  );
}

export function splitUrl(url) {
  try {
    const u = new URL(url);
    return { host: u.host, path: `${u.pathname}${u.search}` || "/" };
  } catch {
    return { host: "", path: url };
  }
}
