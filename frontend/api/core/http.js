const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:4000/api";

export function saveToken(token) {
  localStorage.setItem("pd_token", token);
}

export function clearToken() {
  localStorage.removeItem("pd_token");
}

export function getToken() {
  return localStorage.getItem("pd_token") || "";
}

export function imageUrl(path) {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `${BASE_URL}${path}`;
}

export async function request(method, path, body, isFormData = false) {
  const token = localStorage.getItem("pd_token"); 
  const headers = {};

  if (token && !path.includes("/auth/login")) { 
    headers["Authorization"] = `Bearer ${token}`;
  }

  if (!isFormData) headers["Content-Type"] = "application/json";

  // File uploads (multipart) can take much longer than plain JSON calls —
  // especially multiple files (PDFs up to 100MB, videos up to 30MB) going to
  // S3 on the server — so give them a generous window instead of the same
  // 15s used for everything else.
  const TIMEOUT_MS = isFormData ? 300000 : 15000; // 5 min for uploads, 15s otherwise
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: isFormData ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Request timed out. Please check your connection.");
    // fetch() rejects with a TypeError ("Failed to fetch") when the server
    // can't be reached at all — show something actionable instead.
    if (err instanceof TypeError) {
      throw new Error(
        import.meta.env.DEV
          ? `Can't reach the API at ${BASE_URL}. Make sure the backend is running (cd backend && npm run dev).`
          : "Can't reach the server. Please check your connection and try again."
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

 if (!response.ok) {
  let payload = {};
  try {
    payload = await response.json();
  } catch (e) {
    console.log("Response parse failed:", e);
  }
  console.log("API ERROR RESPONSE in http page :", payload);

  if (!payload.error && response.status === 413) {
    throw new Error("File is too large. Please check the file size limits and try again.");
  }

  // Prefer the clean payload.message when present, else fall back to payload.error.
  const err = new Error(
    payload.message || payload.error || `Request failed (${response.status})`
  );
  if (payload.error) err.code = payload.error;
  // Same as the live build: expose the machine-readable code, HTTP status and
  // full payload so pages (Search Console, Website Authority) can branch on them.
  if (payload.code) err.apiCode = payload.code;
  err.status = response.status;
  err.payload = payload;
  throw err;
}
  return response.json();
}