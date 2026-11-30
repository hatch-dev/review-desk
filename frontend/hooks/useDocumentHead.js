import { useEffect } from "react";

const SITE_NAME = "ReviewDesk";

/**
 * Sets the document <title> and meta description for the current page.
 * Keeps titles short, unique, and descriptive for SEO 
 */
export function useDocumentHead(title, description) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title ? `${title} · ${SITE_NAME}` : SITE_NAME;

    let meta = document.querySelector('meta[name="description"]');
    const previousDescription = meta?.getAttribute("content") || "";

    if (description) {
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute("name", "description");
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", description);
    }

    return () => {
      document.title = previousTitle;
      if (meta && description) meta.setAttribute("content", previousDescription);
    };
  }, [title, description]);
}