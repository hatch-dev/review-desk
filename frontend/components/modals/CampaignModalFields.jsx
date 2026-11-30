import { useState } from "react";
import { campaignStatusConfig, campaignObjectiveOptions } from "../../context/AppContext";

const CHANNEL_OPTIONS = ["Instagram", "Facebook", "Twitter/X", "LinkedIn", "Email", "Google Ads", "YouTube", "TikTok"];

export default function CampaignModalFields({ initialChannels = [], initialTags = [] }) {
  const [channels, setChannels] = useState(initialChannels);

  const toggleChannel = (channel) => {
    setChannels((prev) =>
      prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel]
    );
  };

  return (
    <div className="form-grid">
      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Campaign Name</span>
        <input name="name" required placeholder="e.g. Summer Product Launch" />
      </label>

      <label className="field">
        <span>Objective</span>
        <select name="objective" defaultValue="">
          <option value="">— None —</option>
          {campaignObjectiveOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Status</span>
        <select name="status" defaultValue="Draft">
          {Object.keys(campaignStatusConfig).map((s) => (
            <option key={s} value={s}>{campaignStatusConfig[s].label}</option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Start Date</span>
        <input name="startDate" type="date" />
      </label>

      <label className="field">
        <span>End Date</span>
        <input name="endDate" type="date" />
      </label>

      <label className="field">
        <span>Budget <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
        <input name="budget" type="number" min="0" step="0.01" placeholder="e.g. 50000 (leave blank if unknown)" />
      </label>

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Tags</span>
        <input
          name="tags"
          placeholder="comma, separated, tags"
          defaultValue={(initialTags || []).join(", ")}
        />
      </label>

      <label className="field wide" style={{ gridColumn: "1 / -1" }}>
        <span>Description</span>
        <textarea name="description" style={{ width: "100%", minHeight: "80px" }} />
        <small className="muted" style={{ display: "block", marginTop: 4 }}>
          Use **text** for <strong>bold</strong>. Line breaks are kept as-is.
        </small>
      </label>

      <div className="field wide" style={{ gridColumn: "1 / -1", padding: "8px 10px",
    border: "1px solid var(--border)", borderRadius: "6px" }}>
        <span>Channels</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "6px" }}>
          {CHANNEL_OPTIONS.map((channel) => (
            <label
              key={channel}
              style={{
                display: "flex", alignItems: "center", gap: "6px", fontSize: "14px",
                border: "1px solid var(--border)", borderRadius: "100px",
                padding: "4px 10px", cursor: "pointer",
                background: channels.includes(channel) ? "#dcebfc" : "transparent",
              }}
            >
              <input
                type="checkbox"
                name="channels"
                value={channel}
                checked={channels.includes(channel)}
                onChange={() => toggleChannel(channel)}
                style={{ margin: 0 }}
              />
              {channel}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}