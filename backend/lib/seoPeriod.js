// Shared "time period" filter used by SEO sections that support it
// (currently Keywords and Backlinks). Kept generic/reusable so any future
// section can opt in with a single `?period=` query param instead of every
// route reinventing its own date-range math.
//
// Exactly four periods are supported, matching the product spec:
//   thisMonth    → calendar-month-to-date (1st of this month → now)
//   last3Months  → rolling 3 calendar months → now
//   last6Months  → rolling 6 calendar months → now
//   last1Year    → rolling 12 calendar months → now
//
// `period` is optional everywhere it's used — omitting it (or passing
// nothing) means "no time filter", which preserves every existing caller's
// current behavior.

const SEO_PERIODS = ["thisMonth", "last3Months", "last6Months", "last1Year"];

// UI label kept here too so the API can echo back something human-readable
// without the frontend and backend having two separate copies of the map.
const SEO_PERIOD_LABELS = {
  thisMonth: "This Month",
  last3Months: "Last 3 Months",
  last6Months: "Last 6 Months",
  last1Year: "Last 1 Year",
};

function isValidSeoPeriod(period) {
  return SEO_PERIODS.includes(period);
}

// Returns { from: Date, to: Date } in UTC for a valid period key, or null
// if `period` is falsy/omitted (meaning: don't filter by date at all).
// Throws only if given a truthy-but-invalid key — callers are expected to
// validate with isValidSeoPeriod() first and 400 on bad input.
function resolveSeoPeriodRange(period, now = new Date()) {
  if (!period) return null;
  if (!isValidSeoPeriod(period)) {
    throw new Error(`Unknown SEO period: ${period}`);
  }

  const to = new Date(now);
  let from;

  switch (period) {
    case "thisMonth":
      from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      break;
    case "last3Months":
      from = new Date(now);
      from.setUTCMonth(from.getUTCMonth() - 3);
      break;
    case "last6Months":
      from = new Date(now);
      from.setUTCMonth(from.getUTCMonth() - 6);
      break;
    case "last1Year":
      from = new Date(now);
      from.setUTCFullYear(from.getUTCFullYear() - 1);
      break;
  }

  return { from, to };
}

module.exports = { SEO_PERIODS, SEO_PERIOD_LABELS, isValidSeoPeriod, resolveSeoPeriodRange };
