import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { getTypeName, withSlug } from "../utils/helpers";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import { RxCross2 } from "react-icons/rx";
import { FaArrowRight, FaArrowUp, FaArrowDown, FaSyncAlt } from "react-icons/fa";
import { FaArrowLeft, FaChevronLeft, FaChevronRight } from "react-icons/fa6";

// Theme colors (kept in one place so the calendar, legend/filters, and
// sidebar widgets all stay in sync)
const THEME_TEXT = "#0990ab"; // campaign text / dot color

// Solid, readable-on-white colors used for single-day promotion dots/text
const STATUS_COLORS = {
  Draft: "#6b7280",
  "Pending Approval": "#b7791f",
  Approved: "#237a57",
  "Revision Required": "#c94c4c",
  Published: "#2d6cdf",
};

const FILTER_OPTIONS = [
  { label: "Draft", color: STATUS_COLORS.Draft },
  { label: "Pending Approval", color: STATUS_COLORS["Pending Approval"] },
  { label: "Approved", color: STATUS_COLORS.Approved },
  { label: "Revision Required", color: STATUS_COLORS["Revision Required"] },
  { label: "Published", color: STATUS_COLORS.Published },
  { label: "Campaign", color: THEME_TEXT },
];

const VIEW_LABELS = [
  { key: "dayGridMonth", label: "Month" },
  { key: "timeGridWeek", label: "Week" },
  { key: "listMonth", label: "List" },
];

function dateBadge(dateStr) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  return {
    day: d.getDate(),
    mon: d.toLocaleDateString(undefined, { month: "short" }).toUpperCase(),
  };
}

export default function CalendarPage() {
  const { state, setState, loadProjects, loadPromotions, loadCampaigns, loadTypes } = useApp();
  const { getVisibleProjects, getCalendarPromotions, getCalendarCampaigns } = useSelectors();
  const navigate = useNavigate();
  const calendarRef = useRef(null);
  const activeCalendar = useRef(null);
  const projects = getVisibleProjects();
  const firstPromoDateRef = useRef(null);

  const [promoOutsideView, setPromoOutsideView] = useState(null);
  const [jumpToast, setJumpToast] = useState(null); // { date: string }
  const toastTimerRef = useRef(null);

  const [currentView, setCurrentView] = useState("dayGridMonth");
  const [currentTitle, setCurrentTitle] = useState("");
  const [showFilters, setShowFilters] = useState(true);
  const [activeFilters, setActiveFilters] = useState(
    () => new Set(FILTER_OPTIONS.map((f) => f.label))
  );
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [promotionFilter, setPromotionFilter] = useState("all");

  useEffect(() => {
    Promise.all([
      loadProjects(),
      loadPromotions(),
      loadCampaigns(),
      state.promotionTypes?.length ? null : loadTypes(),
    ]).catch(console.error);
  }, []);

  const toggleFilter = (label) => {
    setActiveFilters((prev) => {
      const next = new Set(prev);
      next.has(label) ? next.delete(label) : next.add(label);
      return next;
    });
  };

  const scrollToFirstPromotion = () => {
    if (activeCalendar.current && promoOutsideView?.date) {
      activeCalendar.current.gotoDate(promoOutsideView.date);
      setPromoOutsideView(null);
    }
  };

  const showJumpToast = (date) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setJumpToast({ date });
    toastTimerRef.current = setTimeout(() => setJumpToast(null), 5500);
  };

  // All promotions/campaigns in the current project scope — used for the
  // Overview stats and sidebar lists, independent of the status filter chips.
  const allPromotions = getCalendarPromotions();
  const allCampaignsRaw = getCalendarCampaigns();

  // Only show campaigns that actually have at least one (visible) promotion
  // inside them — an empty campaign shouldn't clutter the calendar.
  const campaignIdsWithPromotions = new Set(
    allPromotions.map((p) => p.campaignId).filter(Boolean)
  );
  const allCampaigns = allCampaignsRaw.filter((c) => campaignIdsWithPromotions.has(c.id));

  // Promotion dropdown narrows to the selected campaign's promotions, if any.
  const promotionOptions = campaignFilter === "all"
    ? allPromotions
    : allPromotions.filter((p) => String(p.campaignId) === String(campaignFilter));

  const clearFilters = () => {
    setCampaignFilter("all");
    setPromotionFilter("all");
    setActiveFilters(new Set(FILTER_OPTIONS.map((f) => f.label)));
  };

  useEffect(() => {
    const el = calendarRef.current;
    if (!el) return;

    if (activeCalendar.current) {
      activeCalendar.current.destroy();
      activeCalendar.current = null;
    }

    if (!window.FullCalendar) {
      el.innerHTML =
        '<div class="empty">Calendar library could not be loaded. Check your internet connection and refresh.</div>';
      return;
    }

    const promotions = allPromotions
      .filter((p) => activeFilters.has(p.status))
      .filter((p) => campaignFilter === "all" || String(p.campaignId) === String(campaignFilter))
      .filter((p) => promotionFilter === "all" || String(p.id) === String(promotionFilter));
    const campaigns = allCampaigns
      .filter(() => activeFilters.has("Campaign"))
      .filter((c) => campaignFilter === "all" || String(c.id) === String(campaignFilter));

    // Jump target: prefer the earliest date among whatever the CURRENT
    // filters resolve to (e.g. a specific promotion picked from the
    // dropdown), falling back to the earliest date across all promotions
    // when the filters don't narrow things down to a specific date.
    const filteredSortedDates = promotions
      .map((p) => p.scheduledDate)
      .filter(Boolean)
      .sort((a, b) => new Date(a) - new Date(b));

    const overallSortedDates = allPromotions
      .map((p) => p.scheduledDate)
      .filter(Boolean)
      .sort((a, b) => new Date(a) - new Date(b));

    const firstPromoDate = filteredSortedDates[0] || overallSortedDates[0] || null;
    firstPromoDateRef.current = firstPromoDate;

    const today = new Date().toISOString().slice(0, 10);

    const checkPromoInView = (viewStart, viewEnd, promoDate) => {
      if (!promoDate) return { inView: true };
      const d = new Date(promoDate);
      if (d < viewStart) return { inView: false, direction: "above", date: promoDate };
      if (d >= viewEnd) return { inView: false, direction: "below", date: promoDate };
      return { inView: true };
    };

    let monthJumped = false;

    activeCalendar.current = new window.FullCalendar.Calendar(el, {
      initialView: currentView,
      initialDate: firstPromoDate || today,
      height: "auto",
      navLinks: true,
      nowIndicator: true,
      headerToolbar: false,
      fixedWeekCount: false,
      showNonCurrentDates: false,

      // Display type is set per-event below: promotions render as a small
      // colored dot ("list-item"), campaigns render as a spanning bar
      // ("auto") so they show on every date within their scheduled range.

      // Extra items collapse into a clean "+N more" popover instead of the
      // day cell stretching taller and taller.
      dayMaxEvents: 3,
      moreLinkClassNames: ["cal-more-link"],
      moreLinkContent: (arg) => `+${arg.num} more`,

      eventClassNames(arg) {
        return arg.event.extendedProps.kind === "campaign"
          ? ["cal-event", "cal-event-campaign"]
          : ["cal-event", "cal-event-promo"];
      },

      datesSet(info) {
        setCurrentTitle(info.view.title);
        setCurrentView(info.view.type);

        const viewType = info.view.type;
        const fpd = firstPromoDateRef.current;

        // Every time the user switches TO month view, jump to the first
        // scheduled promotion.
        if (viewType === "dayGridMonth") {
          if (!monthJumped && fpd) {
            monthJumped = true;
            requestAnimationFrame(() => {
              activeCalendar.current?.gotoDate(fpd);
              showJumpToast(fpd);
            });
            return;
          }
          monthJumped = true;
        } else {
          monthJumped = false;
        }

        if (!fpd) {
          setPromoOutsideView(null);
          return;
        }

        const result = checkPromoInView(info.view.currentStart, info.view.currentEnd, fpd);
        setPromoOutsideView(result.inView ? null : { direction: result.direction, date: fpd });
      },

      events: [
        ...promotions.map((promo) => {
          const color = STATUS_COLORS[promo.status] || STATUS_COLORS.Draft;
          return {
            id: `promo-${promo.id}`,
            title: `${promo.title} · ${getTypeName(promo.type, state.promotionTypes)}`,
            start: promo.scheduledDate,
            allDay: true,
            display: "list-item",
            borderColor: color,
            textColor: color,
            extendedProps: {
              kind: "promotion",
              status: promo.status,
              projectId: promo.projectId,
              campaignId: promo.campaignId || null,
              promoTitle: promo.title,
            },
          };
        }),
        ...campaigns
          .filter((c) => c.startDate)
          .flatMap((campaign) => {
            // Build one event PER DAY in the campaign's range (inclusive)
            // so it shows as plain text on every date — no spanning bar.
            const start = new Date(`${campaign.startDate.slice(0, 10)}T00:00:00`);
            const end = new Date(`${(campaign.endDate || campaign.startDate).slice(0, 10)}T00:00:00`);
            const days = [];
            for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
              days.push(d.toISOString().slice(0, 10));
            }
            return days.map((dateStr) => ({
              id: `campaign-${campaign.id}-${dateStr}`,
              title: campaign.name,
              start: dateStr,
              allDay: true,
              display: "list-item",
              borderColor: THEME_TEXT,
              textColor: THEME_TEXT,
              extendedProps: {
                kind: "campaign",
                campaignId: campaign.id,
                status: campaign.status,
                projectId: campaign.projectId,
                campaignName: campaign.name,
              },
            }));
          }),
      ],

      eventClick(info) {
        const { kind, campaignId } = info.event.extendedProps;
        if (kind === "campaign") {
          const campaign = state.campaigns.find((c) => c.id === campaignId);
          navigate(`/campaigns/${withSlug(campaignId, campaign?.name)}`);
          return;
        }
        // FullCalendar stringifies event ids — compare loosely
        const rawId = String(info.event.id).replace(/^promo-/, "");
        const promo = state.promotions.find((p) => String(p.id) === rawId);
        if (promo) navigate(`/promotions/${withSlug(promo.id, promo.title)}`);
      },

      eventDidMount(info) {
        const { kind, status, projectId, campaignId, campaignName, promoTitle } = info.event.extendedProps;

        const titleEl = info.el.querySelector(".fc-event-title, .fc-list-event-title");
        if (titleEl) titleEl.style.color = info.event.textColor;

        // Hover tooltip: always lead with the project, then the campaign,
        // and — for a promotion — the promotion name on top of that.
        const project = state.projects.find((p) => p.id === projectId);
        const tooltipLines = [];
        if (project) tooltipLines.push(`Project: ${project.name}`);

        if (kind === "campaign") {
          tooltipLines.push(`Campaign: ${campaignName || info.event.title}`);
        } else {
          const campaign = campaignId ? state.campaigns.find((c) => c.id === campaignId) : null;
          tooltipLines.push(`Campaign: ${campaign ? campaign.name : "—"}`);
          tooltipLines.push(`Promotion: ${promoTitle || info.event.title}`);
        }
        tooltipLines.push(`Status: ${status}`);

        info.el.title = tooltipLines.join("\n");
      },
    });

    activeCalendar.current.render();

    return () => {
      if (activeCalendar.current) {
        activeCalendar.current.destroy();
        activeCalendar.current = null;
      }
    };
  }, [state.calendarProjectFilter, state.promotions, state.promotionTypes, state.campaigns, activeFilters, campaignFilter, promotionFilter]);

  const changeView = (viewKey) => {
    activeCalendar.current?.changeView(viewKey);
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    return d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  };

  // ── Sidebar: Overview stats ──
  const activeCampaignCount = allCampaigns.filter((c) => c.status === "Active").length;

  // ── Sidebar: Upcoming (next 7 days) ──
  const upcomingItems = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const weekAhead = new Date(now);
    weekAhead.setDate(weekAhead.getDate() + 7);

    const items = [
      ...allPromotions
        .filter((p) => p.scheduledDate)
        .map((p) => ({
          kind: "promotion",
          id: p.id,
          date: p.scheduledDate.slice(0, 10),
          title: p.title,
          sub: getTypeName(p.type, state.promotionTypes),
          color: STATUS_COLORS[p.status] || STATUS_COLORS.Draft,
        })),
      ...allCampaigns
        .filter((c) => c.startDate)
        .map((c) => ({
          kind: "campaign",
          id: c.id,
          date: c.startDate.slice(0, 10),
          title: c.name,
          sub: "Campaign",
          color: THEME_TEXT,
        })),
    ].filter((item) => {
      const d = new Date(`${item.date}T00:00:00`);
      return d >= now && d <= weekAhead;
    });

    return items.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  }, [allPromotions, allCampaigns, state.promotionTypes]);

  // ── Sidebar: Top active campaigns ──
  const topCampaigns = useMemo(() => {
    return allCampaigns
      .filter((c) => c.status === "Active")
      .map((c) => ({
        ...c,
        promoCount: state.promotions.filter((p) => p.campaignId === c.id).length,
      }))
      .sort((a, b) => b.promoCount - a.promoCount)
      .slice(0, 4);
  }, [allCampaigns, state.promotions]);

  const goToUpcomingItem = (item) => {
    if (item.kind === "campaign") {
      navigate(`/campaigns/${withSlug(item.id, item.title)}`);
    } else {
      navigate(`/promotions/${withSlug(item.id, item.title)}`);
    }
  };

  return (
    <>
      {useDocumentHead("Calendar", "See every scheduled promotion and campaign timeline in one calendar view on Review Desk.")}

      <section className="page-head">
        <div>
          <h1>Promotions Calendar</h1>
          <p className="muted">Stay updated with upcoming and active campaigns.</p>
        </div>
        <div className="calendar-head-btn">
          <button
            className={`btn secondary ${showFilters ? "active" : ""}`}
            onClick={() => setShowFilters((v) => !v)}
          >
            <span><Icon name="filter" /></span> Filters
          </button>
          <button className="btn secondary" onClick={() => navigate("/projects")}>
            <span><FaArrowLeft /></span> Projects
          </button>
          <select
            aria-label="Project"
            value={state.calendarProjectFilter}
            onChange={(e) => setState({ calendarProjectFilter: e.target.value })}
          >
            <option value="all">All visible projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      </section>

      {showFilters && (
        <section className="cal-filters-panel">
          <div className="cal-select-filters">
            <div className="cal-select-filter">
              <label>Campaigns</label>
              <select
                value={campaignFilter}
                onChange={(e) => {
                  setCampaignFilter(e.target.value);
                  setPromotionFilter("all"); // reset dependent promotion pick
                }}
              >
                <option value="all">All campaigns</option>
                {allCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="cal-select-filter">
              <label>Promotions</label>
              <select
                value={promotionFilter}
                onChange={(e) => setPromotionFilter(e.target.value)}
              >
                <option value="all">All promotions</option>
                {promotionOptions.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
            <button type="button" className="cal-clear-filters" onClick={clearFilters}>
              <FaSyncAlt /> Clear filters
            </button>
          </div>
          <div className="cal-status-chips">
            {FILTER_OPTIONS.map(({ label, color }) => {
              const active = activeFilters.has(label);
              return (
                <button
                  key={label}
                  type="button"
                  className={`cal-filter-chip ${active ? "active" : ""}`}
                  style={{ "--chip-color": color }}
                  onClick={() => toggleFilter(label)}
                >
                  <span className="cal-filter-dot" />
                  {label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {jumpToast && (
        <div className="jump-toast">
          <span className="jump-toast-icon"><FaArrowDown /></span>
          <span>
            Jumped to your first promotion — <strong>{formatDate(jumpToast.date)}</strong>
          </span>
          <button className="jump-toast-close" onClick={() => setJumpToast(null)}><RxCross2 /></button>
        </div>
      )}

      {promoOutsideView && (
        <div className="promo-banner">
          <span className="promo-banner-icon">
            {promoOutsideView.direction === "above" ? <FaArrowUp /> : <FaArrowDown />}
          </span>
          <span className="promo-banner-text">
            You have a promotion scheduled on <strong>{formatDate(promoOutsideView.date)}</strong> that is{" "}
            {promoOutsideView.direction === "above" ? "before the currently visible period" : "after the currently visible period"}.
          </span>
          <button className="promo-banner-btn" onClick={scrollToFirstPromotion}>
            Jump to promotion <FaArrowRight />
          </button>
        </div>
      )}

      <div className="calendar-page-grid">
        <div className="calendar-main">
          <section className="calendar-shell">
            <div className="cal-toolbar">
              <div className="cal-toolbar-left">
                <button className="cal-nav-btn" onClick={() => activeCalendar.current?.prev()} aria-label="Previous">
                  <FaChevronLeft />
                </button>
                <button className="cal-nav-btn" onClick={() => activeCalendar.current?.next()} aria-label="Next">
                  <FaChevronRight />
                </button>
                <button className="cal-today-btn" onClick={() => activeCalendar.current?.today()}>Today</button>
                <span className="cal-title">{currentTitle}</span>
              </div>
              <div className="cal-view-toggle">
                {VIEW_LABELS.map(({ key, label }) => (
                  <button key={key} className={currentView === key ? "active" : ""} onClick={() => changeView(key)} >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div ref={calendarRef} id="promotion-calendar" />
          </section>
        </div>

        <aside className="calendar-side">
          <section className="cal-side-card">
            <h3 className="cal-side-title">Overview</h3>
            <div className="cal-stat-grid">
              <div className="cal-stat-card">
                <div>
                  <div className="cal-stat-label">Total Events</div>
                  <div className="cal-stat-value">{allPromotions.length + allCampaigns.length}</div>
                </div>
                <span className="cal-stat-icon cal-stat-icon-blue"><Icon name="calendar" /></span>
              </div>
              <div className="cal-stat-card">
                <div>
                  <div className="cal-stat-label">Active Now</div>
                  <div className="cal-stat-value">{activeCampaignCount}</div>
                </div>
                <span className="cal-stat-icon cal-stat-icon-orange"><Icon name="activity" /></span>
              </div>
              <div className="cal-stat-card">
                <div>
                  <div className="cal-stat-label">Campaigns</div>
                  <div className="cal-stat-value">{allCampaigns.length}</div>
                </div>
                <span className="cal-stat-icon cal-stat-icon-purple"><Icon name="campaigns" /></span>
              </div>
              <div className="cal-stat-card">
                <div>
                  <div className="cal-stat-label">Promotions</div>
                  <div className="cal-stat-value">{allPromotions.length}</div>
                </div>
                <span className="cal-stat-icon cal-stat-icon-teal"><Icon name="edit" /></span>
              </div>
            </div>
          </section>

          <section className="cal-side-card">
            <div className="cal-side-card-head">
              <h3 className="cal-side-title">Upcoming (Next 7 Days)</h3>
              <button type="button" className="cal-view-all" onClick={() => changeView("listMonth")}>View all</button>
            </div>
            {upcomingItems.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>Nothing scheduled in the next 7 days.</p>
            ) : (
              <div className="cal-upcoming-list">
                {upcomingItems.map((item) => {
                  const { day, mon } = dateBadge(item.date);
                  return (
                    <button key={`${item.kind}-${item.id}`} type="button" className="cal-upcoming-item"
                      onClick={() => goToUpcomingItem(item)}>
                      <span className="cal-date-badge" style={{ color: item.color, borderColor: item.color }}>
                        <span className="cal-date-day">{day}</span>
                        <span className="cal-date-mon">{mon}</span>
                      </span>
                      <span className="cal-upcoming-text">
                        <span className="cal-upcoming-title" style={{ color: item.color }}>
                          {item.kind === "campaign" ? "Campaign: " : "Promo: "}{item.title}
                        </span>
                        <span className="cal-upcoming-sub">{item.sub}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="cal-side-card">
            <div className="cal-side-card-head">
              <h3 className="cal-side-title">Top Active Campaigns</h3>
              <button type="button" className="cal-view-all" onClick={() => navigate("/campaigns")}>View all</button>
            </div>
            {topCampaigns.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}> No active campaigns right now.</p>
            ) : (
              <div className="cal-top-list">
                {topCampaigns.map((c) => (
                  <button key={c.id} type="button" className="cal-top-item" onClick={() => navigate(`/campaigns/${withSlug(c.id, c.name)}`)}>
                    <span className="cal-top-name">{c.name}</span>
                    <span className="cal-top-count">{c.promoCount} events</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}