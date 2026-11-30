import SlideFileUploadFields from "./SlideFileUploadFields";

export default function VersionModalFields({ isSocial = false, editVersion = null }) {
  return (
    <div className="input-field-with-label">
      <label className="field">
        <span>Option Label</span>
        <input name="label" required placeholder="Creative option" defaultValue={editVersion?.label || ""} />
      </label>
      <SlideFileUploadFields required={!editVersion} isSocial={isSocial} editVersion={editVersion} />
      <label className="field">
        <span>Notes</span>
        <textarea
          name="notes"
          placeholder="Internal note about what changed in this version (not shown in the preview)"
          defaultValue={editVersion?.notes || ""}
        />
      </label>
        <label className="field">
        <span>Publishing Notes</span>
        <textarea
          name="notes"
          placeholder="Where should this be posted? e.g. Facebook & Instagram only, skip LinkedIn — since captions are added for multiple platforms, use this to tell the team exactly where to publish."
          defaultValue={editVersion?.notes || ""}
        />
      </label>
    </div>
  );
}
