export default function SeoProjectModalFields({
  initialName = "",
  initialWebsiteUrl = "",
  initialLocation = "",
  initialStatus = "Active",
}) {
  return (
    <div className="form-grid">
      <label className="field wide">
        <span>Project Name</span>
        <input name="name" required placeholder="e.g. Main Website" defaultValue={initialName} />
      </label>
      <label className="field wide">
        <span>Project Website URL</span>
        <input
          name="websiteUrl"
          type="text"
          required
          placeholder="e.g. https://example.com"
          defaultValue={initialWebsiteUrl}
        />
      </label>
      <label className="field">
        <span>Location</span>
        <input
          name="location"
          type="text"
          required
          placeholder="e.g. New York, US"
          defaultValue={initialLocation}
        />
      </label>
      <label className="field">
        <span>Status</span>
        <select name="status" defaultValue={initialStatus}>
          <option value="Active">Active</option>
          <option value="OnHold">On Hold</option>
          <option value="Completed">Completed</option>
        </select>
      </label>
    </div>
  );
}