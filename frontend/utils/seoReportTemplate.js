import {
  Document,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ShadingType,
  AlignmentType,
  BorderStyle,
  VerticalAlign,
  TableLayoutType,
  PageOrientation,
  Header,
  Footer,
  ImageRun,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  VerticalPositionRelativeFrom,
  TextWrappingType,
  HeightRule,
} from "docx";
import { imageUrl } from "../api/core/http";

// ── Brand palette ────────────────────────────────────────────────────────
export const COLOR_ACCENT = "0990AB";
export const COLOR_TEXT = "17202A";
export const COLOR_MUTED = "62707F";
export const COLOR_BORDER = "E3E6EA";
export const COLOR_PANEL = "F5F9FA";
export const WATERMARK_FILL = "rgba(15,110,130,0.07)";

export const REVIEWDESK_LOGO_URL =
  "https://review-desk.s3.us-east-1.amazonaws.com/logos/review-desk-whitebg.png";
export const REVIEWDESK_NAME = "ReviewDesk";
export const REVIEWDESK_TAGLINE = "REVIEWDESK BY HATCH2WEB IT";

// Page geometry.
export const PAGE_WIDTH_DXA = 11906;
export const PAGE_HEIGHT_DXA = 16838;
export const MARGIN_DXA = 720;
export const USABLE_WIDTH_DXA = PAGE_WIDTH_DXA - MARGIN_DXA * 2;

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const INVISIBLE_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
  insideHorizontal: NO_BORDER,
  insideVertical: NO_BORDER,
};

// Report helper.
export function columnWidthsFromPercents(percents, total = USABLE_WIDTH_DXA) {
  const raw = percents.map((p) => Math.floor((p / 100) * total));
  const used = raw.reduce((sum, w) => sum + w, 0);
  raw[raw.length - 1] += total - used;
  return raw;
}

export function tableBorders(color = COLOR_BORDER) {
  const border = { style: BorderStyle.SINGLE, size: 2, color };
  return {
    top: border,
    bottom: border,
    left: border,
    right: border,
    insideHorizontal: border,
    insideVertical: border,
  };
}

export function cellText(
  text,
  { bold = false, italics = false, color = COLOR_TEXT, size = 20, alignment = AlignmentType.LEFT } = {}
) {
  return new Paragraph({
    alignment,
    children: [new TextRun({ text: String(text), bold, italics, color, size })],
  });
}

export function headerCell(text, widthDxa, { alignment = AlignmentType.LEFT, accent = COLOR_ACCENT } = {}) {
  return new TableCell({
    width: { size: widthDxa, type: WidthType.DXA },
    shading: { fill: accent, type: ShadingType.CLEAR, color: "auto" },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 120, bottom: 120, left: 150, right: 150 },
    children: [cellText(text, { bold: true, color: "FFFFFF", size: 20, alignment })],
  });
}

export function bodyCell(text, widthDxa, opts = {}) {
  const { alignment = AlignmentType.LEFT, ...textOpts } = opts;
  return new TableCell({
    width: { size: widthDxa, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 110, bottom: 110, left: 150, right: 150 },
    children: [cellText(text, { ...textOpts, alignment })],
  });
}

export function sectionHeading(number, title, accent = COLOR_ACCENT) {
  const badgeWidth = 480;
  const titleWidth = USABLE_WIDTH_DXA - badgeWidth;
  return new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: [badgeWidth, titleWidth],
    layout: TableLayoutType.FIXED,
    borders: INVISIBLE_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: badgeWidth, type: WidthType.DXA },
            shading: { fill: accent, type: ShadingType.CLEAR, color: "auto" },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 260, bottom: 200, left: 0, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: String(number), bold: true, color: "FFFFFF", size: 22 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: titleWidth, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 260, bottom: 200, left: 180, right: 0 },
            children: [
              new Paragraph({
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 8 } },
                children: [new TextRun({ text: title, bold: true, color: accent, size: 26 })],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

export function noteParagraph(text) {
  return new Paragraph({
    spacing: { before: 40, after: 260 },
    children: [new TextRun({ text, italics: true, color: COLOR_MUTED, size: 20 })],
  });
}

export function labelLine(label, value, after = 70) {
  return new Paragraph({
    spacing: { after },
    children: [
      new TextRun({ text: "● ", color: COLOR_ACCENT, size: 15 }),
      new TextRun({ text: `${label}:  `, color: COLOR_MUTED, size: 19 }),
      new TextRun({ text: value || "—", bold: true, color: COLOR_TEXT, size: 19 }),
    ],
  });
}


export function buildSummaryTable(stats, accent = COLOR_ACCENT) {
  const widths = columnWidthsFromPercents(stats.map(() => 100 / stats.length));
  const cellBorder = { style: BorderStyle.SINGLE, size: 2, color: COLOR_BORDER };
  const cells = stats.map((s, i) => {
    const barColor = s.color || accent;
    return new TableCell({
      width: { size: widths[i], type: WidthType.DXA },
      shading: { fill: COLOR_PANEL, type: ShadingType.CLEAR, color: "auto" },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 220, bottom: 200, left: 140, right: 140 },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 26, color: barColor },
        bottom: cellBorder,
        left: cellBorder,
        right: cellBorder,
      },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 60 },
          children: [new TextRun({ text: String(s.label).toUpperCase(), bold: true, color: COLOR_MUTED, size: 15 })],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: s.note ? 60 : 0 },
          children: [new TextRun({ text: String(s.value), bold: true, color: barColor, size: 34 })],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: s.note || " ", color: s.noteColor || COLOR_MUTED, size: 16 })],
        }),
      ],
    });
  });

  return new Table({
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: INVISIBLE_BORDERS,
    rows: [new TableRow({ cantSplit: true, children: cells })],
  });
}

// ── Image loading helpers ─────────────────────────────────────────────────
async function fetchImageBytes(url) {
  if (!url) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, { mode: "cors", signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}


function detectImageType(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "gif";
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return "bmp";
  return "png";
}

function naturalImageSize(bytes) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const blob = new Blob([bytes]);
      const url = URL.createObjectURL(blob);
      const img = new Image();
      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        finish(null);
      }, 4000);
      img.onload = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        const width = img.naturalWidth || 0;
        const height = img.naturalHeight || 0;
        finish(width > 0 && height > 0 ? { width, height } : null);
      };
      img.onerror = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        finish(null);
      };
      img.src = url;
    } catch {
      finish(null);
    }
  });
}


export async function prepareLogoImage(rawUrl, { maxWidth = 200, maxHeight = 60 } = {}) {
  if (!rawUrl) return null;
  const url = rawUrl.startsWith("http") ? rawUrl : imageUrl(rawUrl);
  const bytes = await fetchImageBytes(url);
  if (!bytes || !bytes.length) return null;
  const size = await naturalImageSize(bytes);
  if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
    return null;
  }
  const ratio = Math.min(maxWidth / size.width, maxHeight / size.height, 1);
  const width = Math.min(maxWidth, Math.max(1, Math.round(size.width * ratio)));
  const height = Math.min(maxHeight, Math.max(1, Math.round(size.height * ratio)));
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  return { bytes, type: detectImageType(bytes), width, height };
}

// Build watermark image.
// Report helper.
export function buildWatermarkImage(text) {
  if (!text) return null;
  try {
    const canvas = document.createElement("canvas");
    const width = 1500;
    const height = 340;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = WATERMARK_FILL;
    ctx.font = "700 168px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(text), width / 2, height / 2 + 8);
    const dataUrl = canvas.toDataURL("image/png");
    const base64 = dataUrl.split(",")[1];
    if (!base64) return null;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { bytes, type: "png", width, height };
  } catch {
    return null;
  }
}

// Running header/footer.
export function buildRunningHeader(watermark) {
  if (!watermark) return new Header({ children: [new Paragraph({ children: [] })] });
  const displayWidth = 780;
  const displayHeight = Math.round((watermark.height / watermark.width) * displayWidth);
  return new Header({
    children: [
      new Paragraph({
        children: [
          new ImageRun({
            data: watermark.bytes,
            type: watermark.type || "png",
            transformation: { width: displayWidth, height: displayHeight },
            floating: {
              horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, align: HorizontalPositionAlign.CENTER },
              verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 320000 },
              wrap: { type: TextWrappingType.NONE },
              behindDocument: true,
            },
          }),
        ],
      }),
    ],
  });
}

export function buildRunningFooter() {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 140 },
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 8 } },
        children: [
          new TextRun({ text: REVIEWDESK_NAME, bold: true, color: COLOR_ACCENT, size: 18 }),
          new TextRun({ text: "   |   Powered by Hatch2web IT", color: COLOR_MUTED, size: 16 }),
        ],
      }),
    ],
  });
}

// Branding blocks.
// Report helper.
// Report helper.
export function buildReviewDeskBrandBlock(reviewDeskLogo) {
  const brandChildren = reviewDeskLogo
    ? [
        new Paragraph({
          children: [
            new ImageRun({
              data: reviewDeskLogo.bytes,
              type: reviewDeskLogo.type || "png",
              transformation: { width: reviewDeskLogo.width, height: reviewDeskLogo.height },
            }),
          ],
        }),
      ]
    : [
        new Paragraph({
          children: [new TextRun({ text: REVIEWDESK_NAME, bold: true, color: COLOR_ACCENT, size: 34 })],
        }),
      ];

  const taglineColWidth = 2500;
  const brandColWidth = USABLE_WIDTH_DXA - taglineColWidth;

  return [
    new Table({
      width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
      columnWidths: [brandColWidth, taglineColWidth],
      layout: TableLayoutType.FIXED,
      borders: INVISIBLE_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          height: { value: 620, rule: HeightRule.ATLEAST },
          children: [
            new TableCell({
              width: { size: brandColWidth, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              children: brandChildren,
            }),
            new TableCell({
              width: { size: taglineColWidth, type: WidthType.DXA },
              verticalAlign: VerticalAlign.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [new TextRun({ text: "YOUR GROWTH", bold: true, color: COLOR_MUTED, size: 15 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 20 },
                  border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR_ACCENT, space: 4 } },
                  children: [new TextRun({ text: "OUR SUPPORT", bold: true, color: COLOR_MUTED, size: 15 })],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 160 }, children: [] }),
  ];
}


export function buildClientDetailsBlock({ clientLogo, client, project, generatedOn }) {
  const detailChildren = [];
  if (clientLogo) {
    detailChildren.push(
      new Paragraph({
        spacing: { after: 140 },
        children: [
          new ImageRun({
            data: clientLogo.bytes,
            type: clientLogo.type || "png",
            transformation: { width: clientLogo.width, height: clientLogo.height },
          }),
        ],
      })
    );
  }
  detailChildren.push(
    labelLine("Client", client?.company || client?.name),
    labelLine("Project", project?.name),
    labelLine("Website", project?.websiteUrl),
    labelLine("Report Date", generatedOn, 0)
  );

  const leftColWidth = Math.round(USABLE_WIDTH_DXA * 0.68);
  const rightColWidth = USABLE_WIDTH_DXA - leftColWidth;

  return [
    new Table({
      width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
      columnWidths: [leftColWidth, rightColWidth],
      layout: TableLayoutType.FIXED,
      borders: INVISIBLE_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          height: { value: 1150, rule: HeightRule.ATLEAST },
          children: [
            new TableCell({
              width: { size: leftColWidth, type: WidthType.DXA },
              shading: { fill: COLOR_PANEL, type: ShadingType.CLEAR, color: "auto" },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 140, bottom: 140, left: 160, right: 160 },
              children: detailChildren,
            }),
            new TableCell({
              width: { size: rightColWidth, type: WidthType.DXA },
              shading: { fill: "E9F6F8", type: ShadingType.CLEAR, color: "auto" },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 140, bottom: 140, left: 160, right: 160 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 60 },
                  children: [new TextRun({ text: "▁▃▅▇", bold: true, color: COLOR_ACCENT, size: 26 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: "STRONGER WEBSITES", bold: true, color: COLOR_TEXT, size: 15 })],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: "BRIGHTER BUSINESSES", bold: true, color: COLOR_TEXT, size: 15 })],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 180 }, children: [] }),
  ];
}

// Report title.
export function buildReportTitleBlock(title, subtitle, accent = COLOR_ACCENT) {
  return [
    new Paragraph({
      spacing: { before: 0, after: 90 },
      children: [new TextRun({ text: title, bold: true, color: accent, size: 40 })],
    }),
    new Paragraph({
      spacing: { after: 220 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: accent, space: 12 } },
      children: [new TextRun({ text: subtitle, color: COLOR_MUTED, size: 21 })],
    }),
  ];
}

// Load brand assets.
// Report helper.
// comes from project/client data.
export async function prepareReviewDeskBrandAssets(project) {
  const [reviewDeskLogo] = await Promise.all([
    prepareLogoImage(REVIEWDESK_LOGO_URL, { maxWidth: 230, maxHeight: 70 }),
  ]);
  const watermark = buildWatermarkImage(project?.name);
  return { reviewDeskLogo, watermark };
}

// Build report document.
// Report helper.
export function assembleSeoReportDocument({ children, watermark }) {
  return new Document({
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 20, color: COLOR_TEXT } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_WIDTH_DXA, height: PAGE_HEIGHT_DXA, orientation: PageOrientation.PORTRAIT },
            margin: {
              top: MARGIN_DXA,
              bottom: MARGIN_DXA,
              left: MARGIN_DXA,
              right: MARGIN_DXA,
              header: 280,
              footer: 280,
            },
          },
        },
        headers: { default: buildRunningHeader(watermark) },
        footers: { default: buildRunningFooter() },
        children,
      },
    ],
  });
}
