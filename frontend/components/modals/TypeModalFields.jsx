export default function TypeModalFields() {
  return (
    <div className="form-grid">
      <label className="field wide"><span>Name</span><input name="name" required placeholder="Social Media Campaign" /></label>
      <label className="field wide"><span>Description</span><textarea name="description" placeholder="Where this type is used" /></label>
    </div>
  );
}