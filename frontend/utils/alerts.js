const BRAND_COLOR = "#1155CC";
 
export function successAlert(title, text = "") {
  if (!window.Swal) return;
  window.Swal.fire({
    icon: "success",
    title,
    text,
    confirmButtonColor: BRAND_COLOR,
    timer: 2200,
    timerProgressBar: true,
  });
}
 
// Success popup shown right after creating a promotion/campaign. Unlike
// successAlert, it does NOT auto-close on a timer and has no plain "OK" —
// instead it stays open until the person either:
//   - clicks "Preview" (confirm button) -> runs onPreview (navigate to it), or
//   - clicks the corner "X" (close button) -> just dismisses the popup
export function createdAlert(title, text, onPreview) {
  if (!window.Swal) {
    if (window.confirm(`${title}${text ? "\n" + text : ""}\n\nOpen preview?`)) onPreview?.();
    return;
  }
  window.Swal.fire({
    icon: "success",
    title,
    text,
    showCloseButton: true,
    showConfirmButton: true,
    confirmButtonText: "Preview",
    confirmButtonColor: BRAND_COLOR,
    allowOutsideClick: false,
    timer: undefined,
    timerProgressBar: false,
  }).then((result) => {
    if (result.isConfirmed) onPreview?.();
  });
}

export function errorAlert(title, text = "") {
  if (!window.Swal) {
    alert(`${title}${text ? "\n" + text : ""}`);
    return;
  }
  window.Swal.fire({
    icon: "error",
    title,
    text,
    confirmButtonColor: BRAND_COLOR,
  });
}
 

// Small text-input popup — used by "Rename" actions. Returns the trimmed
// string the person entered, or null if they cancelled / left it empty.
export async function promptInput(title, currentValue = "", { placeholder = "", confirmButtonText = "Save" } = {}) {
  if (!window.Swal) {
    const value = window.prompt(title, currentValue);
    return value && value.trim() ? value.trim() : null;
  }
  const result = await window.Swal.fire({
    title,
    input: "text",
    inputValue: currentValue,
    inputPlaceholder: placeholder,
    showCancelButton: true,
    confirmButtonText,
    confirmButtonColor: BRAND_COLOR,
    cancelButtonColor: "#94a3b8",
    inputValidator: (value) => (!value || !value.trim() ? "Please enter a name." : undefined),
  });
  return result.isConfirmed && result.value ? result.value.trim() : null;
}

export async function confirmDelete(text = "This action cannot be undone.", title = "Are you sure?") {
  if (!window.Swal) return window.confirm(text);
  const result = await window.Swal.fire({
    icon: "warning",
    title,
    text,
    showCancelButton: true,
    confirmButtonText: "Yes, delete it",
    cancelButtonText: "Cancel",
    confirmButtonColor: "#d33",
    cancelButtonColor: BRAND_COLOR,
    reverseButtons: true,
  });
  return result.isConfirmed;
}