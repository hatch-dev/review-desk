import {
  Packer,
  Table,
  TableRow,
  WidthType,
  AlignmentType,
  TableLayoutType,
  Paragraph,
} from "docx";
import { formatDate } from "./helpers";
import {
  COLOR_ACCENT,
  COLOR_MUTED,
  USABLE_WIDTH_DXA,
  columnWidthsFromPercents,
  tableBorders,
  headerCell,
  bodyCell,
  sectionHeading,
  noteParagraph,
  buildSummaryTable,
  buildReviewDeskBrandBlock,
  buildClientDetailsBlock,
  buildReportTitleBlock,
  prepareReviewDeskBrandAssets,
  prepareLogoImage,
  assembleSeoReportDocument,
} from "./seoReportTemplate";

// Status/change colors specific to keyword reporting
const COLOR_EXCELLENT = "1E7B34";
const COLOR_GOOD = "2E9E5B";
const COLOR_ATTENTION = "B7791F";
const COLOR_POOR = "C94C4C";
const COLOR_NOT_RANKING = "8A94A6";

const STATUS_COLORS = {
  Excellent: COLOR_EXCELLENT,
  Good: COLOR_GOOD,
  "Needs Attention": COLOR_ATTENTION,
  Poor: COLOR_POOR,
  "Not Ranking": COLOR_NOT_RANKING,
};

// Rule-based next-step guidance derived only from the keyword's own status
// and movement — never from invented metrics (no fake search volume, no
// fake competitor data).
const RECOMMENDATIONS = {
  Excellent: {
    Improved: "Maintain current strategy; monitor to defend top position.",
    Declined: "Still ranking well; check recent changes to protect this spot.",
    "No Change": "Maintain current strategy and content freshness.",
    New: "Maintain current strategy and content freshness.",
  },
  Good: {
    Improved: "Continue optimization to push into the top 3.",
    Declined: "Review on-page content and backlinks for this keyword.",
    "No Change": "Build additional relevant backlinks to climb higher.",
    New: "Build additional relevant backlinks to climb higher.",
  },
  "Needs Attention": {
    Improved: "Movement is positive; keep improving content depth.",
    Declined: "Refresh content and strengthen internal linking.",
    "No Change": "Improve content depth and internal linking.",
    New: "Improve content depth and internal linking.",
  },
  Poor: {
    Improved: "Early progress; continue on-page and off-page work.",
    Declined: "Needs significant on-page and off-page optimization.",
    "No Change": "Needs significant on-page and off-page optimization.",
    New: "Needs significant on-page and off-page optimization.",
  },
  "Not Ranking": {
    Improved: "Not yet ranking; continue targeting this keyword.",
    Declined: "Create or expand dedicated content for this keyword.",
    "No Change": "Create or expand dedicated content for this keyword.",
    New: "Create or expand dedicated content for this keyword.",
  },
};

function getRecommendation(status, change) {
  return (RECOMMENDATIONS[status] && RECOMMENDATIONS[status][change]) || "Continue monitoring this keyword.";
}

const CHANGE_COLORS = {
  Improved: COLOR_GOOD,
  Declined: COLOR_POOR,
  "No Change": COLOR_MUTED,
  New: COLOR_ACCENT,
};

// Meaningful decline = at least this many positions worse
const MEANINGFUL_DECLINE = 5;

// Classify a rank (or null for not-listed) into a client-facing status
export function getKeywordStatus(rank) {
  if (rank == null) return "Not Ranking";
  if (rank <= 3) return "Excellent";
  if (rank <= 10) return "Good";
  if (rank <= 20) return "Needs Attention";
  return "Poor";
}

// Compare current vs previous historical rank
export function getKeywordChange(currentRank, previousRank, hasPrevious) {
  if (!hasPrevious) return "New";
  if (currentRank == null && previousRank == null) return "No Change";
  if (currentRank == null) return "Declined";
  if (previousRank == null) return "Improved";
  if (currentRank < previousRank) return "Improved";
  if (currentRank > previousRank) return "Declined";
  return "No Change";
}

// Groups raw ranking-history records by keyword and derives current/previous
// rank, status and change for each keyword using its own search history.
export function buildKeywordSummaries(records) {
  const byKeyword = new Map();
  for (const r of records) {
    const key = String(r.keyword || "").trim().toLowerCase();
    if (!key) continue;
    if (!byKeyword.has(key)) byKeyword.set(key, []);
    byKeyword.get(key).push(r);
  }

  const summaries = [];
  for (const history of byKeyword.values()) {
    const sorted = [...history].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const current = sorted[sorted.length - 1];
    const hasPrevious = sorted.length >= 2;
    const previous = hasPrevious ? sorted[sorted.length - 2] : null;

    const currentRank = current.rank != null ? current.rank : null;
    const previousRank = previous ? (previous.rank != null ? previous.rank : null) : null;

    const status = getKeywordStatus(currentRank);
    const change = getKeywordChange(currentRank, previousRank, hasPrevious);
    const decline = currentRank != null && previousRank != null ? currentRank - previousRank : null;
    const meaningfulDecline = change === "Declined" && decline != null && decline >= MEANINGFUL_DECLINE;

    summaries.push({
      keyword: current.keyword,
      currentRank,
      previousRank,
      hasPrevious,
      status,
      change,
      meaningfulDecline,
      lastCheckedAt: current.createdAt,
    });
  }

  // Best rank first, "Not Ranking" keywords last, then alphabetical
  summaries.sort((a, b) => {
    if (a.currentRank == null && b.currentRank == null) return a.keyword.localeCompare(b.keyword);
    if (a.currentRank == null) return 1;
    if (b.currentRank == null) return -1;
    if (a.currentRank !== b.currentRank) return a.currentRank - b.currentRank;
    return a.keyword.localeCompare(b.keyword);
  });

  return summaries;
}

function rankLabel(rank) {
  return rank != null ? String(rank) : "N/L";
}

// Builds the full "Keyword Performance" table (section 2)
function buildFullTable(summaries) {
  const widths = columnWidthsFromPercents([21, 11, 11, 12, 14, 31]);
  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      headerCell("Keyword", widths[0]),
      headerCell("Current Rank", widths[1], { alignment: AlignmentType.CENTER }),
      headerCell("Previous Rank", widths[2], { alignment: AlignmentType.CENTER }),
      headerCell("Change", widths[3], { alignment: AlignmentType.CENTER }),
      headerCell("Status", widths[4], { alignment: AlignmentType.CENTER }),
      headerCell("Recommendation", widths[5]),
    ],
  });

  const rows = summaries.map((s) =>
    new TableRow({
      cantSplit: true,
      children: [
        bodyCell(s.keyword, widths[0], { bold: true }),
        bodyCell(rankLabel(s.currentRank), widths[1], { alignment: AlignmentType.CENTER }),
        bodyCell(s.hasPrevious ? rankLabel(s.previousRank) : "—", widths[2], { alignment: AlignmentType.CENTER }),
        bodyCell(s.change, widths[3], { color: CHANGE_COLORS[s.change], bold: true, alignment: AlignmentType.CENTER }),
        bodyCell(s.status, widths[4], { color: STATUS_COLORS[s.status], bold: true, alignment: AlignmentType.CENTER }),
        bodyCell(getRecommendation(s.status, s.change), widths[5], { size: 18 }),
      ],
    })
  );

  return new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: tableBorders(),
    rows: [headerRow, ...rows],
  });
}

// Builds a simplified 3-column table (Keyword / Current Rank / Status) used
// by the "Needing Attention" and "Good Performing" sections
function buildRankStatusTable(summaries) {
  const widths = columnWidthsFromPercents([50, 25, 25]);
  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      headerCell("Keyword", widths[0]),
      headerCell("Current Rank", widths[1], { alignment: AlignmentType.CENTER }),
      headerCell("Status", widths[2], { alignment: AlignmentType.CENTER }),
    ],
  });

  const rows = summaries.map((s) =>
    new TableRow({
      cantSplit: true,
      children: [
        bodyCell(s.keyword, widths[0], { bold: true }),
        bodyCell(rankLabel(s.currentRank), widths[1], { alignment: AlignmentType.CENTER }),
        bodyCell(s.status, widths[2], { color: STATUS_COLORS[s.status], bold: true, alignment: AlignmentType.CENTER }),
      ],
    })
  );

  return new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: tableBorders(),
    rows: [headerRow, ...rows],
  });
}

// Builds a 4-column table (Keyword / Previous / Current / Change) used by
// the "Improving Keywords" and "Declining Keywords" sections
function buildMovementTable(summaries) {
  const widths = columnWidthsFromPercents([40, 20, 20, 20]);
  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      headerCell("Keyword", widths[0]),
      headerCell("Previous Rank", widths[1], { alignment: AlignmentType.CENTER }),
      headerCell("Current Rank", widths[2], { alignment: AlignmentType.CENTER }),
      headerCell("Change", widths[3], { alignment: AlignmentType.CENTER }),
    ],
  });

  const rows = summaries.map((s) =>
    new TableRow({
      cantSplit: true,
      children: [
        bodyCell(s.keyword, widths[0], { bold: true }),
        bodyCell(rankLabel(s.previousRank), widths[1], { alignment: AlignmentType.CENTER }),
        bodyCell(rankLabel(s.currentRank), widths[2], { alignment: AlignmentType.CENTER }),
        bodyCell(s.change, widths[3], { color: CHANGE_COLORS[s.change], bold: true, alignment: AlignmentType.CENTER }),
      ],
    })
  );

  return new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: tableBorders(),
    rows: [headerRow, ...rows],
  });
}

// Builds the complete client-ready SEO Keyword Performance Report as a
// downloadable .docx Blob, using only real ranking-history data.
export async function buildSeoKeywordReportBlob(client, project, records) {
  const summaries = buildKeywordSummaries(records);

  const totalKeywords = summaries.length;
  const excellentKeywords = summaries.filter((s) => s.status === "Excellent");
  const goodKeywords = summaries.filter((s) => s.status === "Good");
  const needsAttentionStatus = summaries.filter((s) => s.status === "Needs Attention");
  const poorKeywords = summaries.filter((s) => s.status === "Poor");
  const notRanking = summaries.filter((s) => s.status === "Not Ranking");
  const goodPerforming = summaries.filter((s) => s.status === "Excellent" || s.status === "Good");

  const needingAttention = summaries.filter(
    (s) => s.status === "Needs Attention" || s.status === "Poor" || s.status === "Not Ranking" || s.meaningfulDecline
  );
  const improving = summaries.filter((s) => s.change === "Improved");
  const declining = summaries.filter((s) => s.change === "Declined");

  const generatedOn = formatDate(new Date().toISOString());

  const [{ reviewDeskLogo, watermark }, clientLogo] = await Promise.all([
    prepareReviewDeskBrandAssets(project),
    prepareLogoImage(client?.logo, { maxWidth: 190, maxHeight: 80 }),
  ]);

  const children = [
    ...buildReviewDeskBrandBlock(reviewDeskLogo),
    ...buildClientDetailsBlock({ clientLogo, client, project, generatedOn }),
    ...buildReportTitleBlock(
      "SEO Keyword Performance Report",
      "Track keyword rankings and monitor search performance over time."
    ),

    sectionHeading(1, "Summary"),
    buildSummaryTable([
      { label: "Total Keywords", value: totalKeywords },
      { label: "Excellent Keywords", value: excellentKeywords.length, color: COLOR_EXCELLENT },
      { label: "Good Keywords", value: goodKeywords.length, color: COLOR_GOOD },
      { label: "Needs Attention", value: needsAttentionStatus.length, color: COLOR_ATTENTION },
    ]),
    new Paragraph({ spacing: { before: 160 }, children: [] }),
    buildSummaryTable([
      { label: "Poor Keywords", value: poorKeywords.length, color: COLOR_POOR },
      { label: "Not Ranking", value: notRanking.length, color: COLOR_NOT_RANKING },
      { label: "Improving", value: improving.length, color: COLOR_GOOD },
      { label: "Declining", value: declining.length, color: COLOR_POOR },
    ]),

    sectionHeading(2, "Keyword Performance"),
    totalKeywords ? buildFullTable(summaries) : noteParagraph("No keyword ranking data available yet."),

    sectionHeading(3, "Keywords Needing Attention"),
    needingAttention.length
      ? buildRankStatusTable(needingAttention)
      : noteParagraph("No keywords currently need attention."),

    sectionHeading(4, "Good Performing Keywords"),
    goodPerforming.length
      ? buildRankStatusTable(goodPerforming)
      : noteParagraph("No keywords are ranking in the top 10 yet."),

    sectionHeading(5, "Improving Keywords"),
    improving.length
      ? buildMovementTable(improving)
      : noteParagraph("No keywords improved since their last recorded rank."),

    sectionHeading(6, "Declining Keywords"),
    declining.length
      ? buildMovementTable(declining)
      : noteParagraph("No keywords declined since their last recorded rank."),
  ];

  const doc = assembleSeoReportDocument({ children, watermark });

  return Packer.toBlob(doc);
}