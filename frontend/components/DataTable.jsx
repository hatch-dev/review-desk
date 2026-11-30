import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

// ── Preview | Edit | Delete action 
export function RowActions({ onPreview, previewLabel = "View", onEdit, onDelete, extra, iconOnly = false }) {
  if (iconOnly) {
    return (
      <span className="row-actions row-actions-icons" onClick={(e) => e.stopPropagation()}>
        {onPreview && (
          <button type="button" className="icon-row-btn" onClick={onPreview} aria-label={previewLabel} title={previewLabel}>
            <Icon name="search" />
          </button>
        )}
        {onEdit && (
          <button type="button" className="icon-row-btn" onClick={onEdit} aria-label="Edit" title="Edit">
            <Icon name="edit" />
          </button>
        )}
        {extra}
        {onDelete && (
          <button type="button" className="icon-row-btn danger" onClick={onDelete} aria-label="Delete" title="Delete">
            <Icon name="trash" />
          </button>
        )}
      </span>
    );
  }

  const parts = [];
  if (onPreview) {
    parts.push(
      <button key="preview" type="button" className="link-action " onClick={onPreview}>
        {previewLabel}
      </button>
    );
  }
  if (onEdit) {
    parts.push(
      <button key="edit" type="button" className="link-action edit" onClick={onEdit}>
        Edit
      </button>
    );
  }
  if (extra) parts.push(extra);
  if (onDelete) {
    parts.push(
      <button key="delete" type="button" className="link-action danger" onClick={onDelete}>
        Delete
      </button>
    );
  }

  return (
    <span className="row-actions" onClick={(e) => e.stopPropagation()}>
      {parts.map((node, i) => (
        <span key={i} className="edit-btn-rowActions">
          {i > 0 }
          {node}
        </span>
      ))}
    </span>
  );
}

// ── Preview | Edit | Share | Delete tucked behind a single "⋯" trigger ──
// Same action set as RowActions, but rendered as one compact button that
// opens a dropdown menu instead of a row of separate buttons/links. The
// dropdown is rendered through a portal positioned next to the trigger, so
// it opens beside the clicked row, isn't clipped by table/card overflow,
// closes on outside click or Escape, and every row's menu is independent.
export function RowActionsMenu({ onPreview, previewLabel = "Preview", onEdit, onShare, onDelete, extraItems = [] }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);

  const items = [
    onPreview && { key: "preview", label: previewLabel, icon: "eye", onClick: onPreview },
    onEdit && { key: "edit", label: "Edit", icon: "edit", onClick: onEdit },
    onShare && { key: "share", label: "Share", icon: "share", onClick: onShare },
    ...extraItems,
    onDelete && { key: "delete", label: "Delete", icon: "trash", danger: true, onClick: onDelete },
  ].filter(Boolean);

  const close = () => setOpen(false);

  // Positions the dropdown next to its trigger, then clamps it so it never
  // spills off-screen — important on narrow/mobile viewports where the
  // action column can sit close to either edge. Falls back to an assumed
  // width on the very first open (before the dropdown has rendered/measured
  // itself), then uses the real measured size on any later reposition
  // (scroll/resize) once it's mounted.
  const positionDropdown = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const margin = 8;
    const dropdownWidth = dropdownRef.current?.offsetWidth || 180;
    const dropdownHeight = dropdownRef.current?.offsetHeight || 0;

    // Right-align with the trigger by default, but clamp within the
    // viewport on both sides.
    let left = rect.right - dropdownWidth;
    left = Math.min(left, window.innerWidth - dropdownWidth - margin);
    left = Math.max(left, margin);

    // Open below the trigger; flip above it if there isn't room below.
    let top = rect.bottom + 6;
    if (dropdownHeight && top + dropdownHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - dropdownHeight - 6);
    }

    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    // First pass positions using the estimated width (dropdown isn't
    // mounted yet). Once it mounts and we can measure its real size, run
    // it again so the clamp uses the actual dimensions.
    positionDropdown();
    const raf = requestAnimationFrame(positionDropdown);
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (dropdownRef.current?.contains(e.target)) return;
      close();
    };
    const handleEscape = (e) => { if (e.key === "Escape") close(); };
    const handleReposition = () => positionDropdown();

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open]);

  if (!items.length) return null;

  return (
    <span className="table-actions-menu" onClick={(e) => e.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        className="table-actions-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Actions"
        title="Actions"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="kebab" />
      </button>

      {open && coords && createPortal(
        <div
          ref={dropdownRef}
          className="table-actions-dropdown"
          role="menu"
          style={{
            position: "fixed",
            top: coords.top,
            left: coords.left,
            maxWidth: `calc(100vw - ${2 * 8}px)`,
            maxHeight: `calc(100vh - ${2 * 8}px)`,
            overflowY: "auto",
          }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={`table-actions-item${item.danger ? " danger" : ""}`}
              onClick={() => { close(); item.onClick(); }}
            >
              {item.icon && <Icon name={item.icon} />}
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </span>
  );
}

/**
 * Generic paginated table.
 */
export default function DataTable({
  columns,
  data,
  keyField = "id",
  pageSize = 6,
  pageSizeOptions,
  serverPagination,
  emptyMessage = "No records found.",
  itemLabel = "items",
  onRowClick,
  renderRow,
  // Optional (row) => string — extra className(s) applied to each row (list
  // view <tr>, grid view .data-card). Used e.g. to highlight rows that need
  // special attention without needing a fully custom renderRow.
  rowClassName,
  hideViewToggle = false,
  view: viewProp,
  // Optional initial view ("list" | "grid") when the toggle is shown — the
  // user can still switch. Omitted everywhere else, so tables default to list.
  defaultView = "list",
  // Optional extra content rendered in the same row as the List/Grid view
  // toggle (e.g. a period selector) — omitted everywhere else.
  viewToggleExtra,
  // Optional content rendered on its own line right below the view toggle
  // row (e.g. a summary/stats bar) — omitted everywhere else.
  belowViewToggle,
  // Optional bulk-selection support — pass all four to enable checkboxes:
  // `selectable` turns the feature on, `selectedIds` is a Set of currently
  // selected `keyField` values (owned by the caller), `onToggleRow(id)`
  // flips one row, `onToggleAll(idsOnPage)` is called with the current
  // page's row ids when the header checkbox is clicked. `bulkActionsBar` is
  // an optional ReactNode (e.g. a "3 selected · Delete Selected" bar)
  // rendered above the table whenever there's an active selection. All
  // omitted everywhere else, so every other table is completely unaffected.
  selectable = false,
  selectedIds,
  onToggleRow,
  onToggleAll,
  bulkActionsBar,
}) {
  const [page, setPage] = useState(1);
  const [internalView, setInternalView] = useState(defaultView); // "list" | "grid"
  const view = viewProp || internalView;
  const setView = setInternalView;
  const [activePageSize, setActivePageSize] = useState(pageSize);

  const effectivePageSize = pageSizeOptions ? activePageSize : pageSize;

  const handlePageSizeChange = (n) => {
    setActivePageSize(n);
    setPage(1);
  };

  const currentPage = serverPagination ? serverPagination.page : page;
  const currentPageSize = serverPagination ? serverPagination.pageSize : effectivePageSize;
  const totalCount = serverPagination ? serverPagination.total : data.length;
  const activePageSizeOptions = serverPagination ? serverPagination.pageSizeOptions : pageSizeOptions;

  const totalPages = Math.max(1, Math.ceil(totalCount / currentPageSize));

  const goToPage = (n) => {
    if (serverPagination) serverPagination.onPageChange(n);
    else setPage(n);
  };

  const changePageSize = (n) => {
    if (serverPagination) serverPagination.onPageSizeChange(n);
    else handlePageSizeChange(n);
  };

  // Keep the current page in range whenever the underlying data set changes
  // size — only meaningful for client-side pagination; server-paginated
  // callers own their own page state and re-fetch on change.
  useEffect(() => {
    if (serverPagination) return;
    setPage((p) => Math.min(Math.max(p, 1), totalPages));
  }, [totalPages, serverPagination]);

  const start = (currentPage - 1) * currentPageSize;
  const pageRows = useMemo(
    () => (serverPagination ? data : data.slice(start, start + effectivePageSize)),
    [data, start, effectivePageSize, serverPagination]
  );

  const pageNumbers = useMemo(() => {
    // Compact pager: 1 2 3 … lastPage, always showing current neighborhood
    const nums = [];
    const add = (n) => { if (!nums.includes(n)) nums.push(n); };
    add(1);
    for (let n = currentPage - 1; n <= currentPage + 1; n++) if (n > 1 && n < totalPages) add(n);
    if (totalPages > 1) add(totalPages);
    return nums.sort((a, b) => a - b);
  }, [currentPage, totalPages]);

  const isActionsCol = (col) => col.key === "options" || col.key === "actions";

  // Groups columns for the grid card view. Columns sharing the same
  // `cardGroup` value render side-by-side in one row 
  const cardUnits = useMemo(() => {
    const seen = new Set();
    const units = [];
    columns.forEach((col) => {
      if (seen.has(col.key)) return;
      if (col.cardGroup) {
        const groupCols = columns.filter((c) => c.cardGroup === col.cardGroup);
        groupCols.forEach((c) => seen.add(c.key));
        units.push({ type: "group", groupKey: col.cardGroup, cols: groupCols });
      } else {
        seen.add(col.key);
        units.push({ type: "single", col });
      }
    });
    return units;
  }, [columns]);

  const renderCardField = (col, row) => (
    <div className={`data-card-field${isActionsCol(col) ? " data-card-field-action" : ""}`} key={col.key}>
      {!col.hideCardLabel && !isActionsCol(col) && <span className="data-card-label">{col.header}</span>}
      <span className="data-card-value">{col.render ? col.render(row) : row[col.key]}</span>
    </div>
  );

  const pageRowIds = useMemo(() => pageRows.map((r) => r[keyField]), [pageRows, keyField]);
  const selectedCount = selectable && selectedIds ? pageRowIds.filter((id) => selectedIds.has(id)).length : 0;
  const allOnPageSelected = selectable && pageRowIds.length > 0 && selectedCount === pageRowIds.length;
  const someOnPageSelected = selectedCount > 0 && !allOnPageSelected;
  const headerCheckboxRef = (el) => {
    if (el) el.indeterminate = someOnPageSelected;
  };

  return (
  <div className="table-wrapper">
    {!hideViewToggle && (
      <div
        className="data-table-view-toggle"
        style={viewToggleExtra ? { justifyContent: "space-between", flexWrap: "nowrap", overflowX: "auto", gap: 16 } : undefined}
      >
        {viewToggleExtra}
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            className={view === "list" ? "active" : ""}
            onClick={() => setView("list")}
          >
            List view
          </button>
          <button
            type="button"
            className={view === "grid" ? "active" : ""}
            onClick={() => setView("grid")}
          >
            Grid view
          </button>
        </div>
      </div>
    )}
    {belowViewToggle}
    {selectable && selectedIds && selectedIds.size > 0 && bulkActionsBar && (
      <div className="bulk-actions-bar">{bulkActionsBar}</div>
    )}
    <div className="panel data-table-wrap">
      {view === "list" ? (
        <div className="data-table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                {selectable && (
                  <th className="select-col" style={{ width: "40px" }}>
                    <input
                      type="checkbox"
                      ref={headerCheckboxRef}
                      checked={allOnPageSelected}
                      onChange={() => onToggleAll?.(pageRowIds)}
                      aria-label="Select all rows on this page"
                    />
                  </th>
                )}
                {columns.map((col) => (
                  <th key={col.key} style={col.width ? { width: col.width } : undefined}>
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.length ? (
                pageRows.map((row) => {
                  if (renderRow) {
                    const custom = renderRow(row);
                    if (custom) return custom;
                  }
                  const rowId = row[keyField];
                  return (
                    <tr
                      key={rowId}
                      className={rowClassName ? rowClassName(row) : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      style={onRowClick ? { cursor: "pointer" } : undefined}
                    >
                      {selectable && (
                        <td className="select-col" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={!!selectedIds?.has(rowId)}
                            onChange={() => onToggleRow?.(rowId)}
                            aria-label="Select row"
                          />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td key={col.key}>{col.render ? col.render(row) : row[col.key]}</td>
                      ))}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={columns.length + (selectable ? 1 : 0)} className="empty">{emptyMessage}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="data-table-cards">
          {pageRows.length ? (
            pageRows.map((row) => {
              // A three-dots (⋮) actions menu is pinned to the card's top-right
              // corner instead of sitting in the field flow at the bottom.
              const menuCol = columns.find((col) => col.render && col.render(row)?.type === RowActionsMenu);
              const menuNode = menuCol ? menuCol.render(row) : null;
              const fieldCols = (cols) => (menuCol ? cols.filter((c) => c !== menuCol) : cols);
              return (
                <div
                  className={`data-card${menuCol ? " has-card-menu" : ""}${rowClassName ? ` ${rowClassName(row)}` : ""}`}
                  key={row[keyField]}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  style={onRowClick ? { cursor: "pointer" } : undefined}
                >
                  {menuNode && <div className="data-card-menu">{menuNode}</div>}
                  <div className="data-card-fields">
                    {cardUnits.map((unit, i) => {
                      if (unit.type === "group") {
                        const cols = fieldCols(unit.cols);
                        if (!cols.length) return null;
                        return (
                          <div className="data-card-group" key={`${unit.groupKey}-${i}`}>
                            {cols.map((col) => renderCardField(col, row))}
                          </div>
                        );
                      }
                      return unit.col === menuCol ? null : renderCardField(unit.col, row);
                    })}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="empty">{emptyMessage}</div>
          )}
        </div>
      )}

    </div>

          {totalCount > 0 && (
        <div className="data-table-footer">
          <span className="muted data-table-count">
            Showing {start + 1} to {Math.min(start + currentPageSize, totalCount)} of {totalCount} {itemLabel}
          </span>
          {totalPages > 1 && (
            <div className="pagination">
              <button type="button" disabled={currentPage === 1} onClick={() => goToPage(currentPage - 1)} aria-label="Previous page">
                ‹
              </button>
              {pageNumbers.map((n, i) => (
                <span key={n} style={{ display: "inline-flex", alignItems: "center" }}>
                  {i > 0 && n - pageNumbers[i - 1] > 1 && <span className="pagination-ellipsis">…</span>}
                  <button
                    type="button"
                    className={n === currentPage ? "active" : ""}
                    onClick={() => goToPage(n)}
                  >
                    {n}
                  </button>
                </span>
              ))}
              <button type="button" disabled={currentPage === totalPages} onClick={() => goToPage(currentPage + 1)} aria-label="Next page">
                ›
              </button>
            </div>
          )}
          {activePageSizeOptions && activePageSizeOptions.length > 0 && (
            <div className="page-size-select-wrap">
              <select
                className="page-size-select"
                value={currentPageSize}
                onChange={(e) => changePageSize(Number(e.target.value))}
                aria-label="Rows per page"
              >
                {activePageSizeOptions.map((n) => (
                  <option key={n} value={n}>{n} / page</option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
      </div>
  );
}