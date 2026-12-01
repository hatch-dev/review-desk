// Technical SEO site-audit panels — restored from the live build (Oct 27):
// robots.txt audit, sitemap audit, canonical summary, host/protocol
// variants and the "Re-check robots & sitemap" toolbar.
import Icon from "../Icon";
import {
  AuditSeverityBadge, CanonicalBadge, SitemapFileStateBadge, CANONICAL_LABELS,
} from "../SeoTechnicalBadges";

export function num(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

export function AuditIssueList({ issues, emptyText }) {
  if (!issues || !issues.length) return <p className="muted">{emptyText}</p>;
  return (
    <ul className="content-issue-list">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${i}`} className="content-issue">
          <div className="content-issue-top">
            <AuditSeverityBadge severity={issue.severity} />
            <strong>{issue.title}</strong>
          </div>
          <div className="content-issue-detail">{issue.description}</div>
          <div className="content-issue-rec">Recommendation: {issue.recommendation}</div>
        </li>
      ))}
    </ul>
  );
}

function AuditStatCards({ cards }) {
  return (
    <section className="tech-audit-stats">
      {cards.map((c) => (
        <div key={c.key} className={`tech-audit-stat${c.tone ? ` tone-${c.tone}` : ""}`}>
          <span className="tech-audit-stat-label">{c.label}</span>
          <strong>{typeof c.value === "number" ? num(c.value) : c.value}</strong>
          {c.hint && <span className="muted tech-audit-stat-hint">{c.hint}</span>}
        </div>
      ))}
    </section>
  );
}

const SITEMAP_STATE_LABELS = {
  found: "Sitemap found",
  missing: "No sitemap found",
  unknown: "Not checked yet",
};

export function SitemapPanel({ sitemap, onFilterState }) {
  if (!sitemap || sitemap.state === "unknown") {
    return (
      <article className="panel">
        <h2>Sitemap.xml</h2>
        <p className="muted">Run a technical crawl, or use “Re-check robots &amp; sitemap”, to analyse this project's sitemap.</p>
      </article>
    );
  }
  const c = sitemap.counts || {};
  const files = sitemap.files || [];
  const found = sitemap.state === "found";
  return (
    <>
      <article className="panel">
        <div className="tech-audit-head">
          <h2>Sitemap.xml</h2>
          <span className={`badge content-small ${found ? "content-score-good" : "content-score-fair"}`}>
            {SITEMAP_STATE_LABELS[sitemap.state] || sitemap.state}
          </span>
        </div>
        <AuditStatCards
          cards={[
            { key: "files", label: "Sitemap files", value: c.okFiles ?? 0, hint: `${num(c.indexFiles ?? 0)} index file(s)` },
            { key: "declared", label: "Declared in robots.txt", value: c.declared ?? 0 },
            { key: "total", label: "URLs listed", value: c.totalUrls ?? 0, hint: `${num(c.uniqueUrls ?? 0)} unique` },
            { key: "dupes", label: "Duplicate URLs", value: c.duplicates ?? 0, tone: c.duplicates ? "warn" : null },
            { key: "invalid", label: "Invalid URLs", value: c.invalid ?? 0, tone: c.invalid ? "warn" : null },
            { key: "broken", label: "4xx URLs", value: c.broken ?? 0, tone: c.broken ? "bad" : null },
            { key: "server", label: "5xx URLs", value: c.serverErrors ?? 0, tone: c.serverErrors ? "bad" : null },
            { key: "redirects", label: "Redirecting URLs", value: c.redirects ?? 0, tone: c.redirects ? "warn" : null },
            { key: "blocked", label: "Blocked by robots.txt", value: c.blocked ?? 0, tone: c.blocked ? "warn" : null },
            { key: "noindex", label: "Noindex URLs", value: c.noindex ?? 0, tone: c.noindex ? "warn" : null },
            { key: "incrawl", label: "Also found by crawl", value: c.inCrawl ?? 0 },
            { key: "missing", label: "Crawled but not listed", value: c.crawledNotInSitemap ?? 0 },
          ]}
        />
        {c.unchecked > 0 && (
          <p className="muted tech-audit-note">
            {num(c.unchecked)} sitemap URL(s) were neither crawled nor verified because of the {num(sitemap.limits?.maxProbes)}-URL
            verification limit. Counts above never assume a status that was not measured.
          </p>
        )}
      </article>

      <article className="panel content-section-gap">
        <h2>Sitemap Files ({files.length})</h2>
        {files.length ? (
          <div className="tech-audit-table-wrap">
            <table className="tech-audit-table">
              <thead>
                <tr>
                  <th>File</th><th>Source</th><th>Type</th><th>HTTP</th><th>URLs</th><th>State</th><th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f, i) => (
                  <tr key={`${f.url}-${i}`}>
                    <td className="tech-audit-url">{f.url}</td>
                    <td>{f.source}</td>
                    <td>{f.type || "—"}</td>
                    <td>{f.finalStatus ?? f.httpStatus ?? "—"}</td>
                    <td>{f.type === "urlset" ? num(f.urlCount) : "—"}</td>
                    <td><SitemapFileStateBadge state={f.state} /></td>
                    <td className="tech-cell-text">{f.error || (f.redirects ? `${f.redirects} redirect(s)` : "—")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No sitemap files were requested.</p>
        )}
      </article>

      <article className="panel content-section-gap">
        <h2>Sitemap Issues ({(sitemap.issues || []).length})</h2>
        <AuditIssueList issues={sitemap.issues} emptyText="No sitemap issues detected." />
        {onFilterState && (c.duplicates || c.invalid || c.broken || c.redirects) ? (
          <p className="muted tech-audit-note">Use the filters below to inspect the affected sitemap URLs.</p>
        ) : null}
      </article>
    </>
  );
}

const ROBOTS_STATE_LABELS = {
  found: "robots.txt found",
  missing: "No robots.txt (crawling unrestricted)",
  error: "robots.txt could not be read",
  unknown: "Not checked yet",
};

export function RobotsPanel({ robots }) {
  if (!robots || robots.state === "unknown") {
    return (
      <article className="panel">
        <h2>Robots.txt</h2>
        <p className="muted">Run a technical crawl, or use “Re-check robots &amp; sitemap”, to analyse this project's robots.txt.</p>
      </article>
    );
  }
  const found = robots.state === "found";
  const groups = robots.groups || [];
  const blocked = robots.blockedUrls || [];
  const stateClass = found ? "content-score-good" : robots.state === "missing" ? "content-sev-notice" : "content-http-error";
  return (
    <>
      <article className="panel">
        <div className="tech-audit-head">
          <h2>Robots.txt</h2>
          <span className={`badge content-small ${stateClass}`}>{ROBOTS_STATE_LABELS[robots.state] || robots.state}</span>
        </div>
        <dl className="content-kv">
          <dt>File</dt>
          <dd>{robots.robotsUrl ? <a href={robots.robotsUrl} target="_blank" rel="noopener noreferrer">{robots.robotsUrl}</a> : "—"}</dd>
          <dt>HTTP status</dt><dd>{robots.httpStatus ?? "No response"}</dd>
          <dt>Rules parsed</dt><dd>{num(robots.ruleCount)}</dd>
          <dt>Googlebot blocked site-wide</dt>
          <dd>{robots.googleBlockedSiteWide ? <strong style={{ color: "var(--danger)" }}>Yes</strong> : "No"}</dd>
          <dt>Discovered URLs blocked</dt><dd>{num(robots.blockedCount)} of {num(robots.checkedCount)} checked</dd>
          <dt>Sitemaps declared</dt>
          <dd>
            {(robots.sitemaps || []).length ? (
              <ul className="content-link-list" style={{ margin: 0 }}>
                {robots.sitemaps.map((s) => <li key={s}>{s}</li>)}
              </ul>
            ) : <span className="muted">None</span>}
          </dd>
        </dl>
        {robots.error && <p className="content-crawl-error" role="alert">{robots.error}</p>}
      </article>

      {found && (
        <section className="content-detail-grid content-section-gap">
          <article className="panel">
            <h2>Rules by User-agent</h2>
            {(robots.agentSummaries || []).length ? (
              <div className="tech-audit-table-wrap">
                <table className="tech-audit-table">
                  <thead>
                    <tr>
                      <th>User-agent</th><th>Own group</th><th>Allow</th><th>Disallow</th><th>Crawl-delay</th><th>Site root</th>
                    </tr>
                  </thead>
                  <tbody>
                    {robots.agentSummaries.map((a) => (
                      <tr key={a.agent}>
                        <td><code>{a.agent}</code></td>
                        <td>{a.hasOwnGroup ? "Yes" : "Falls back to *"}</td>
                        <td>{num(a.allowCount)}</td>
                        <td>{num(a.disallowCount)}</td>
                        <td>{a.crawlDelay ?? "—"}</td>
                        <td>{a.rootAllowed ? "Allowed" : `Blocked by ${a.rootRule}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No agent groups found.</p>
            )}
            <details className="tech-audit-details">
              <summary>Parsed groups ({groups.length})</summary>
              <ul className="tech-robots-groups">
                {groups.map((g, i) => (
                  <li key={i}>
                    <strong>User-agent: {g.agents.join(", ")}</strong>
                    <ul>
                      {g.rules.map((r, j) => (
                        <li key={j}><code>{r.type === "allow" ? "Allow" : "Disallow"}: {r.path || "(empty)"}</code></li>
                      ))}
                      {g.crawlDelay != null && <li><code>Crawl-delay: {g.crawlDelay}</code></li>}
                    </ul>
                  </li>
                ))}
              </ul>
            </details>
          </article>

          <article className="panel">
            <h2>Blocked Discovered URLs ({num(robots.blockedCount)})</h2>
            {blocked.length ? (
              <div className="tech-audit-table-wrap">
                <table className="tech-audit-table">
                  <thead>
                    <tr><th>URL</th><th>Agent</th><th>Rule</th></tr>
                  </thead>
                  <tbody>
                    {blocked.map((b, i) => (
                      <tr key={`${b.url}-${i}`}>
                        <td className="tech-audit-url">
                          {b.url}
                          {b.important && <span className="badge content-small content-sev-notice" style={{ marginLeft: 6 }}>Important</span>}
                        </td>
                        <td>{b.agent}</td>
                        <td><code>{b.rule || "—"}</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No crawled or discovered URL matches a Disallow rule.</p>
            )}
          </article>
        </section>
      )}

      <article className="panel content-section-gap">
        <h2>Robots.txt Issues ({(robots.issues || []).length})</h2>
        <AuditIssueList issues={robots.issues} emptyText="No robots.txt issues detected." />
      </article>

      {found && robots.content && (
        <article className="panel content-section-gap">
          <h2>File Contents</h2>
          <pre className="tech-robots-content">{robots.content}</pre>
        </article>
      )}
    </>
  );
}

export function CanonicalSummary({ counts, total, onSelect, active }) {
  const entries = Object.entries(counts || {}).filter(([, n]) => n > 0);
  return (
    <article className="panel">
      <div className="tech-audit-head">
        <h2>Canonical Tags</h2>
        <span className="muted">{num(total)} crawlable HTML page(s)</span>
      </div>
      {entries.length ? (
        <section className="tech-audit-stats">
          {entries.map(([state, n]) => (
            <button
              key={state}
              type="button"
              className={`tech-audit-stat clickable${active === state ? " active" : ""}`}
              onClick={() => onSelect && onSelect(active === state ? "" : state)}
            >
              <span className="tech-audit-stat-label">{CANONICAL_LABELS[state] || state}</span>
              <strong>{num(n)}</strong>
            </button>
          ))}
        </section>
      ) : (
        <p className="muted">No canonical data yet. Run a technical crawl.</p>
      )}
      <p className="muted tech-audit-note">
        A canonical pointing at another URL is only reported as a problem when the target redirects, errors, is blocked, is
        noindex, or conflicts with another tag. <CanonicalBadge state="other" /> on its own is informational.
      </p>
      .
    </article>
  );
}

export function SiteAuditToolbar({ checkedAt, refreshing, onRefresh, disabled }) {
  return (
    <div className="tech-audit-toolbar">
      <span className="muted">
        {checkedAt ? <>robots.txt and sitemap last checked {checkedAt}</> : "robots.txt and sitemap have not been checked yet"}
      </span>
      <button type="button" className="btn secondary" onClick={onRefresh} disabled={refreshing || disabled}>
        <Icon name="search" /> {refreshing ? "Checking…" : "Re-check robots & sitemap"}
      </button>
    </div>
  );
}

const HOST_VARIANT_LABELS = {
  ok: "Redirects correctly",
  no_redirect: "Duplicate (no redirect)",
  wrong_target: "Redirects elsewhere",
  error: "Error",
  unreachable: "No response",
};

export function HostVariants({ hostVariants }) {
  if (!hostVariants) {
    return <p className="muted" style={{ fontSize: 12 }}>Host/protocol variants not checked yet.</p>;
  }
  const variants = hostVariants.variants || [];
  return (
    <>
      <h3 style={{ fontSize: 14, margin: "12px 0 6px" }}>Host &amp; Protocol Variants</h3>
      {variants.length ? (
        <div className="tech-audit-table-wrap">
          <table className="tech-audit-table">
            <thead>
              <tr><th>Variant</th><th>Result</th><th>Final URL</th></tr>
            </thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.url}>
                  <td>{v.url}</td>
                  <td>
                    <span className={`badge content-small ${v.outcome === "ok" ? "content-score-good" : v.outcome === "unreachable" ? "content-score-none" : "content-score-fair"}`}>
                      {HOST_VARIANT_LABELS[v.outcome] || v.outcome}
                    </span>
                    {v.httpStatus != null && <span className="muted"> HTTP {v.httpStatus}</span>}
                  </td>
                  <td>
                    <span className="content-truncate" title={v.finalUrl || v.error || ""}>{v.finalUrl || v.error || "—"}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 12 }}>No variants to check.</p>
      )}
      {(hostVariants.issues || []).length > 0 && (
        <div style={{ marginTop: 8 }}>
          <AuditIssueList issues={hostVariants.issues} emptyText="" />
        </div>
      )}
    </>
  );
}

// "(+3)" / "(-2)" change versus the previous completed crawl (crawl history).
export function HistoryDelta({ value, prev }) {
  if (value == null || prev == null) return null;
  const diff = value - prev;
  if (!diff) return null;
  return (
    <span className="muted" style={{ marginLeft: 4, color: diff > 0 ? "var(--danger)" : "var(--success, #16a34a)" }}>
      ({diff > 0 ? "+" : ""}{diff.toLocaleString()})
    </span>
  );
}
