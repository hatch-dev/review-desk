// SEO project section tabs — restored from the live build (Oct 27).
// Shared by every SEO project page so all 12 sections are reachable.
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "../Icon";

export const SEO_PROJECT_SECTIONS = [
  { section: "", label: "Overview" },
  { section: "tasks", label: "Tasks", icon: "file" },
  { section: "todo", label: "To-Do", icon: "check" },
  { section: "keywords", label: "Keywords", icon: "target" },
  { section: "backlinks", label: "Backlinks", icon: "link" },
  { section: "content", label: "Content", icon: "file" },
  { section: "technical", label: "Technical SEO", icon: "activity" },
  { section: "analytics", label: "Analytics", icon: "chart" },
  { section: "search-console", label: "Search Console", icon: "link" },
  { section: "website-authority", label: "Website Authority", icon: "globe" },
  { section: "documents", label: "Documents", icon: "file" },
  { section: "reports", label: "Reports", icon: "file" },
];

// First path segment after basePath ("" on the overview page).
function currentSection(pathname, basePath) {
  if (!pathname.startsWith(basePath)) return "";
  return pathname.slice(basePath.length).split("/").filter(Boolean)[0] || "";
}

export default function SeoProjectSectionNav({ basePath }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = currentSection(pathname, basePath);
  return (
    <div className="tabs seo-project-section-nav" role="tablist" aria-label="SEO project sections">
      {SEO_PROJECT_SECTIONS.map(({ section, label, icon }) => {
        const selected = active === section;
        return (
          <button
            key={section || "overview"}
            type="button"
            role="tab"
            aria-selected={selected}
            className={selected ? "active" : ""}
            onClick={() => navigate(section ? `${basePath}/${section}` : basePath)}
          >
            {icon && <Icon name={icon} />}
            {label}
          </button>
        );
      })}
    </div>
  );
}
