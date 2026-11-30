import { useEffect, useState } from "react";

/*** PDF preview used for promotion/version attachments.*/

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

export default function PdfCarousel({ url, fileName }) {
  const [pages, setPages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  useEffect(() => {
    setPages([]);
    setPageIndex(0);
    setFailed(false);
    if (!url) { setLoading(false); return; }
    setLoading(true);

    let cancelled = false;
    (async () => {
      try {
        const pdfjsLib = await loadPdfJs();
        const pdf = await pdfjsLib.getDocument(url).promise;
        if (cancelled) return;
        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelled) return;
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
          if (cancelled) return;
          const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
          setPages((prev) => [...prev, dataUrl]);
        }
      } catch (err) {
        console.error("[PdfCarousel] failed to render pages, falling back to native viewer:", err.message);
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [url]);

  if (!url) return null;

  // pdf.js couldn't render it — fall back to the browser's own PDF viewer
  // rather than showing nothing.
  if (failed) {
    return <iframe className="pdf-preview" src={url} title={fileName || "Document preview"} style={{ width: "100%", height: 480, border: "1px solid #e5e7eb", borderRadius: 8 }} />;
  }

  if (loading && pages.length === 0) {
    return (
      <div className="pdf-preview-loading" style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 480, background: "#f8fafc", border: "1px solid #e5e7eb", borderRadius: 8, color: "#62707f", fontSize: 14 }}>
        Rendering PDF pages…
      </div>
    );
  }

  const totalPages = pages.length;
  const current = pages[pageIndex];
  const goPrev = () => setPageIndex((i) => Math.max(0, i - 1));
  const goNext = () => setPageIndex((i) => Math.min(totalPages - 1, i + 1));

  return (
    <div className="pdf-carousel" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ position: "relative", background: "#f1f5f9", border: "1px solid #e5e7eb", borderRadius: 8, overflow: "hidden" }}>
        {current && (
          <img
            src={current}
            alt={`${fileName || "Document"} — page ${pageIndex + 1} of ${totalPages}`}
            style={{ display: "block", width: "100%", height: "auto" }}
          />
        )}

        {totalPages > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              disabled={pageIndex === 0}
              aria-label="Previous page"
              style={navBtnStyle("left")}
            >
              ‹
            </button>
            <button
              type="button"
              onClick={goNext}
              disabled={pageIndex === totalPages - 1}
              aria-label="Next page"
              style={navBtnStyle("right")}
            >
              ›
            </button>
            <div style={{
              position: "absolute", bottom: 8, right: 8,
              background: "rgba(0,0,0,0.65)", color: "#fff",
              fontSize: 12, fontWeight: 600, padding: "3px 9px", borderRadius: 999,
            }}>
              {pageIndex + 1} / {totalPages}
            </div>
          </>
        )}

        {loading && (
          <div style={{
            position: "absolute", top: 8, left: 8,
            background: "rgba(0,0,0,0.65)", color: "#fff",
            fontSize: 11, padding: "3px 8px", borderRadius: 999,
          }}>
            Rendering more pages…
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
          {pages.map((src, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setPageIndex(i)}
              title={`Page ${i + 1}`}
              style={{
                flex: "0 0 auto", padding: 0, cursor: "pointer",
                border: i === pageIndex ? "2px solid #0a66c2" : "2px solid transparent",
                borderRadius: 4, background: "none", lineHeight: 0,
              }}
            >
              <img src={src} alt={`Page ${i + 1} thumbnail`} style={{ height: 56, width: "auto", display: "block", borderRadius: 2, opacity: i === pageIndex ? 1 : 0.7 }} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function navBtnStyle(side) {
  return {
    position: "absolute",
    top: "50%",
    [side]: 8,
    transform: "translateY(-50%)",
    width: 32,
    height: 32,
    borderRadius: "50%",
    border: "none",
    background: "rgba(0,0,0,0.55)",
    color: "#fff",
    fontSize: 20,
    lineHeight: "28px",
    cursor: "pointer",
  };
}