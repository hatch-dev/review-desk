export function TodayBadge({ count }) {
  const label = count != null ? `${count} today` : "Today";
  return (
    <span className="today-pill" title="Scheduled for today">
      <span className="today-pill-icon" aria-hidden="true">☀</span> {label}
    </span>
  );
}

export default TodayBadge;
