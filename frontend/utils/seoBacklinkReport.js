import { Packer, Table, TableRow, WidthType, AlignmentType, TableLayoutType, Paragraph, TextRun } from "docx";
import { formatDate } from "./helpers";
import {
  COLOR_MUTED,
  USABLE_WIDTH_DXA,
  columnWidthsFromPercents,
  tableBorders,
  headerCell,
  bodyCell,
  sectionHeading,
  noteParagraph,
  labelLine,
  buildSummaryTable,
  buildReviewDeskBrandBlock,
  buildClientDetailsBlock,
  buildReportTitleBlock,
  prepareReviewDeskBrandAssets,
  prepareLogoImage,
  assembleSeoReportDocument,
} from "./seoReportTemplate";

const COLOR_POSITIVE = "2E9E5B";
const COLOR_NEGATIVE = "C94C4C";

const REASON_TEXT = {
  first_search: "This is the first saved search for this project, so there is nothing to compare against yet.",
  previous_list_incomplete: "The previous search returned a partial referring-domain list, so new domains cannot be confirmed.",
  current_list_incomplete: "The latest search returned a partial referring-domain list, so lost domains cannot be confirmed.",
};

function formatNumber(value) {
  return value == null ? "—" : Number(value).toLocaleString();
}

function formatScore(value) {
  if (value == null) return "—";
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(2);
}

function formatSigned(value) {
  if (value == null) return "—";
  if (value === 0) return "0";
  return `${value > 0 ? "+" : ""}${Number(value).toLocaleString()}`;
}

function changeColor(value) {
  if (value == null || value === 0) return COLOR_MUTED;
  return value > 0 ? COLOR_POSITIVE : COLOR_NEGATIVE;
}

function statusLabel(row) {
  if (row.isLost) return "Lost";
  if (row.isNew === true) return "New";
  if (row.isNew === false) return "Existing";
  return "—";
}

function buildTable(headers, percents, rows) {
  const widths = columnWidthsFromPercents(percents);
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map((h, i) => headerCell(h.label, widths[i], { alignment: h.alignment })),
  });
  const bodyRows = rows.map((cells) =>
    new TableRow({
      cantSplit: true,
      children: cells.map((c, i) => bodyCell(c.text, widths[i], { ...c, alignment: headers[i].alignment })),
    })
  );
  return new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: tableBorders(),
    rows: [headerRow, ...bodyRows],
  });
}

const DOMAIN_HEADERS = [
  { label: "Referring Domain" },
  { label: "Backlinks", alignment: AlignmentType.CENTER },
  { label: "Quality", alignment: AlignmentType.CENTER },
  { label: "PageRank Rank", alignment: AlignmentType.CENTER },
  { label: "Status", alignment: AlignmentType.CENTER },
];
const DOMAIN_PERCENTS = [38, 14, 16, 16, 16];

function domainRowCells(row) {
  return [
    { text: row.sourceDomain, bold: true },
    { text: formatNumber(row.linkCount) },
    { text: row.domainRating || "Not rated" },
    { text: formatNumber(row.pageRankRank) },
    { text: statusLabel(row), bold: true, color: row.isLost ? COLOR_NEGATIVE : row.isNew ? COLOR_POSITIVE : COLOR_MUTED },
  ];
}

// Quality ratings come from Crawly as free-text (e.g. "high", "very high",
// "low", "moderate"); classify only by the words Crawly actually returns.
function ratingIsHigh(rating) {
  return String(rating || "").toLowerCase().includes("high");
}
function ratingIsLow(rating) {
  return String(rating || "").toLowerCase().includes("low");
}

function qualityDistribution(rows) {
  const counts = new Map();
  rows.forEach((r) => {
    const label = r.domainRating || "Not rated";
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

// Builds the complete client-ready SEO Backlink Performance Report as a
// downloadable .docx Blob. `client` should carry the client's logo (from
// project/client data) in addition to name/company.
export async function buildSeoBacklinkReportBlob(data, client) {
  const { project, latest, history = [] } = data;
  const rows = latest?.backlinks || [];
  const lostRows = latest?.lostBacklinks || [];
  const cmp = latest?.comparison || null;
  const newPart = cmp?.newDomains;
  const lostPart = cmp?.lostDomains;
  const newRows = newPart?.available ? rows.filter((r) => r.isNew === true) : [];

  const resolvedClient = client || data.client;
  const generatedOn = formatDate(new Date().toISOString());

  const [{ reviewDeskLogo, watermark }, clientLogo] = await Promise.all([
    prepareReviewDeskBrandAssets(project),
    prepareLogoImage(resolvedClient?.logo, { maxWidth: 190, maxHeight: 80 }),
  ]);

  const children = [
    ...buildReviewDeskBrandBlock(reviewDeskLogo),
    ...buildClientDetailsBlock({ clientLogo, client: resolvedClient, project, generatedOn }),
    ...buildReportTitleBlock(
      "SEO Backlink Performance Report",
      "Discover, monitor and analyze backlink performance for better SEO visibility."
    ),
    labelLine("Domain analysed", latest?.domain),
    labelLine("Latest backlink search", latest ? formatDate(latest.fetchedAt) : "No search saved yet", 200),
    noteParagraph(
      "Backlink data is provided by Crawly and recorded by ReviewDesk at each search. Figures are reported at referring-domain level."
    ),
  ];

  if (!latest) {
    children.push(sectionHeading(1, "Summary"));
    children.push(noteParagraph("No backlink search has been saved for this project yet, so there is no data to report."));
  } else {
    children.push(
      sectionHeading(1, "Summary"),
      buildSummaryTable([
        {
          label: "Total Backlinks",
          value: formatNumber(latest.totalBacklinks),
          note: cmp?.hasPrevious ? `${formatSigned(cmp.backlinksChange)} vs previous` : "",
          noteColor: changeColor(cmp?.backlinksChange),
        },
        {
          label: "Referring Domains",
          value: formatNumber(latest.totalReferringDomains),
          note: cmp?.hasPrevious ? `${formatSigned(cmp.referringDomainsChange)} vs previous` : "",
          noteColor: changeColor(cmp?.referringDomainsChange),
        },
        {
          label: "Authority Score",
          value: formatScore(latest.authorityScore),
          note: cmp?.hasPrevious ? `${formatSigned(cmp.authorityScoreChange)} vs previous` : "",
          noteColor: changeColor(cmp?.authorityScoreChange),
        },
        { label: "New Domains", value: newPart?.available ? formatNumber(newPart.count) : "—" },
        { label: "Lost Domains", value: lostPart?.available ? formatNumber(lostPart.count) : "—" },
      ])
    );
    if (cmp?.hasPrevious) {
      children.push(noteParagraph(`Compared with the previous search on ${formatDate(cmp.previousFetchedAt)}.`));
    } else {
      children.push(noteParagraph(REASON_TEXT.first_search));
    }
    if (!latest.isCompleteList && latest.listedReferringDomains != null) {
      children.push(
        noteParagraph(
          `Crawly listed ${formatNumber(latest.returnedDomains)} of ${formatNumber(latest.listedReferringDomains)} referring domains in this search; the tables below show the listed domains only.`
        )
      );
    }

    const highQualityCount = rows.filter((r) => ratingIsHigh(r.domainRating)).length;
    const lowQualityCount = rows.filter((r) => ratingIsLow(r.domainRating)).length;
    children.push(
      sectionHeading(2, "Backlink Overview"),
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text:
              `This project has ${formatNumber(latest.totalReferringDomains)} referring domain(s) sending ` +
              `${formatNumber(latest.totalBacklinks)} total backlink(s). ${formatNumber(highQualityCount)} referring ` +
              `domain(s) are rated High quality and ${formatNumber(lowQualityCount)} are rated Low quality. ` +
              `${newPart?.available ? formatNumber(newPart.count) : "An unknown number of"} new referring domain(s) and ` +
              `${lostPart?.available ? formatNumber(lostPart.count) : "an unknown number of"} lost referring domain(s) ` +
              `were identified since the previous search.`,
            size: 20,
          }),
        ],
      }),
      noteParagraph(
        "Link Type: Not available from current source. Crawly does not report per-link Dofollow, Nofollow, Sponsored or UGC data, so this report does not display or infer link types."
      )
    );

    children.push(sectionHeading(3, "Backlink Performance"));
    if (rows.length) {
      children.push(buildTable(DOMAIN_HEADERS, DOMAIN_PERCENTS, rows.map(domainRowCells)));
    } else if (latest.totalReferringDomains) {
      children.push(noteParagraph("Crawly reported referring domains for this website but did not return the domain list in this search."));
    } else {
      children.push(noteParagraph("No backlinks were found for this website in the latest search."));
    }

    children.push(sectionHeading(4, "New Backlinks"));
    if (!newPart?.available) children.push(noteParagraph(REASON_TEXT[newPart?.reason] || "Comparison is not available."));
    else if (!newRows.length) children.push(noteParagraph("No new referring domains since the previous search."));
    else children.push(buildTable(DOMAIN_HEADERS, DOMAIN_PERCENTS, newRows.map(domainRowCells)));

    children.push(sectionHeading(5, "Lost Backlinks"));
    if (!lostPart?.available) children.push(noteParagraph(REASON_TEXT[lostPart?.reason] || "Comparison is not available."));
    else if (!lostRows.length) children.push(noteParagraph("No referring domains were lost since the previous search."));
    else children.push(buildTable(DOMAIN_HEADERS, DOMAIN_PERCENTS, lostRows.map(domainRowCells)));

    children.push(sectionHeading(6, "Quality Overview"));
    const quality = qualityDistribution(rows);
    if (quality.length) {
      children.push(noteParagraph("Referring domains grouped by the quality rating returned by Crawly."));
      children.push(
        buildTable(
          [
            { label: "Crawly Quality Rating" },
            { label: "Referring Domains", alignment: AlignmentType.CENTER },
            { label: "Share", alignment: AlignmentType.CENTER },
          ],
          [50, 25, 25],
          quality.map(([label, count]) => [
            { text: label, bold: true },
            { text: formatNumber(count) },
            { text: `${Math.round((count / rows.length) * 100)}%` },
          ])
        )
      );
    } else {
      children.push(noteParagraph("No quality ratings are available for this search."));
    }
  }

  children.push(sectionHeading(latest ? 7 : 2, "Search History"));
  if (history.length) {
    children.push(
      buildTable(
        [
          { label: "Search Date" },
          { label: "Total Backlinks", alignment: AlignmentType.CENTER },
          { label: "Referring Domains", alignment: AlignmentType.CENTER },
          { label: "Authority Score", alignment: AlignmentType.CENTER },
          { label: "Backlink Change", alignment: AlignmentType.CENTER },
        ],
        [24, 19, 19, 19, 19],
        history.map((h) => [
          { text: formatDate(h.fetchedAt), bold: true },
          { text: formatNumber(h.totalBacklinks) },
          { text: formatNumber(h.totalReferringDomains) },
          { text: formatScore(h.authorityScore) },
          { text: h.previousSnapshotId ? formatSigned(h.backlinksChange) : "First search", color: changeColor(h.backlinksChange) },
        ])
      )
    );
  } else {
    children.push(noteParagraph("No saved backlink searches yet."));
  }

  const doc = assembleSeoReportDocument({ children, watermark });

  return Packer.toBlob(doc);
}