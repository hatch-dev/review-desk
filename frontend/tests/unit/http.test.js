// API client error handling (api/core/http.js).
import { describe, test, expect, vi, beforeEach } from "vitest";
import { request, saveToken, clearToken } from "../../api/core/http";

const jsonResponse = (status, body) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  clearToken();
  vi.stubGlobal("fetch", vi.fn());
});

describe("request()", () => {
  test("sends the bearer token, except on /auth/login", async () => {
    saveToken("tok123");
    fetch.mockResolvedValue(jsonResponse(200, { ok: true }));
    await request("GET", "/api/projects");
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer tok123");
    await request("POST", "/api/auth/login", { email: "a", password: "b" });
    expect(fetch.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });

  test("REGRESSION: an unreachable server gives an actionable message instead of 'Failed to fetch'", async () => {
    fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(request("GET", "/api/projects")).rejects.toThrow(/Can't reach the API/);
  });

  test("timeouts are reported as such", async () => {
    fetch.mockRejectedValue(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await expect(request("GET", "/api/projects")).rejects.toThrow(/timed out/);
  });

  test("prefers the server's message, keeps the error code", async () => {
    fetch.mockResolvedValue(jsonResponse(403, { error: "FORBIDDEN", message: "Access denied" }));
    await expect(request("GET", "/api/x")).rejects.toMatchObject({ message: "Access denied", code: "FORBIDDEN" });
  });

  test("413 without a body → friendly file-size message", async () => {
    fetch.mockResolvedValue({ ok: false, status: 413, json: async () => { throw new Error("no json"); } });
    vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(request("POST", "/api/upload", new FormData(), true)).rejects.toThrow(/too large/);
  });

  test("multipart uploads don't force a JSON content-type", async () => {
    fetch.mockResolvedValue(jsonResponse(200, {}));
    await request("POST", "/api/versions/upload", new FormData(), true);
    expect(fetch.mock.calls[0][1].headers["Content-Type"]).toBeUndefined();
  });
});
