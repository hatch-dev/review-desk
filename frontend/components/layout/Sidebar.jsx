import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import Icon from "../Icon";
import { getSidebarNav } from "./sidebarNav";
import myImage from "../../assets/review-desk-blackbg.svg";

export function Sidebar({ isOpen, setIsOpen }) {
  const { state } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = getSidebarNav(state.session?.role, state.session?.accessLevel, location.pathname);

  // Which `expandable` groups are currently open. 
  const [openGroups, setOpenGroups] = useState(() => new Set());

  useEffect(() => {
    navItems.forEach((item) => {
      if (item.expandable && location.pathname.startsWith(item.path)) {
        setOpenGroups((prev) => (prev.has(item.path) ? prev : new Set(prev).add(item.path)));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Check active route — promotion pages live under campaigns, so highlight "Campaigns" there too.
  // `exact` is used for items whose path is a prefix of a nested route they must NOT stay
  // highlighted on (e.g. a section root vs. its own sub-pages).
  const isActive = (path, matchPath, exact) => {
    const base = matchPath || path.split("#")[0];
    if (location.pathname === base) {
      if (path.includes("#")) return location.hash === `#${path.split("#")[1]}`;
      return !location.hash;
    }
    if (exact) return false;
    if (base !== "/" && location.pathname.startsWith(base)) return true;
    if (base === "/campaigns" && location.pathname.startsWith("/promotions")) return true;
    return false;
  };

  const goTo = (path) => {
    navigate(path);
    setIsOpen(false); // close sidebar after click
  };

  return (
    <>
      {/* Overlay for mobile */}
      {isOpen && (
        <div
          className="p-sidebar-overlay"
          onClick={() => setIsOpen(false)}
        ></div>
      )}

      {/* Sidebar */}
      <aside className={`sidebar p-sidebar ${isOpen ? "open" : ""}`}>
        <div className="sidebar-nav">
          {navItems.map(({ path, label, icon, children, expandable }) => {
            const isOpenGroup = expandable && openGroups.has(path);
            const parentActive = isActive(path) || (expandable && location.pathname.startsWith(path));

            return (
              <div key={path} className="nav-group">
                <button
                  className={`nav-btn ${parentActive ? "active" : ""}`}
                  onClick={() => {
                    if (expandable) {
                      setOpenGroups((prev) => {
                        const next = new Set(prev);
                        next.has(path) ? next.delete(path) : next.add(path);
                        return next;
                      });
                      // Landing on the section's own root the first time it's expanded
                      if (!location.pathname.startsWith(path)) goTo(path);
                    } else {
                      goTo(path);
                    }
                  }}
                >
                  <Icon name={icon} /> <span>{label}</span>
                  {expandable && (
                    <span className={`nav-chevron ${isOpenGroup ? "open" : ""}`}>
                      <Icon name="chevronDown" />
                    </span>
                  )}
                </button>

                {children && children.length > 0 && (!expandable || isOpenGroup) && (
                  <div className="nav-subgroup">
                    {children.map((child) => (
                      <button
                        key={child.path}
                        className={`nav-btn nav-subbtn ${isActive(child.path, child.match, child.exact) ? "active" : ""} ${child.disabled ? "nav-subbtn-disabled" : ""}`}
                        disabled={child.disabled}
                        onClick={() => !child.disabled && goTo(child.path)}
                      >
                        <Icon name={child.icon} /> <span>{child.label}</span>
                        {child.soon && <span className="nav-soon-tag">Soon</span>}
                        {child.disabled && !child.soon && <span className="nav-soon-tag">Soon</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}