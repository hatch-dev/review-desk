// Stable error codes returned as `{ error, code }` by every Search Console
// endpoint. The frontend switches on `code`, never on the message text.
const GSC_ERRORS = Object.freeze({
  NOT_CONFIGURED: "GSC_NOT_CONFIGURED", // missing Google credentials / encryption key
  PROJECT_REQUIRED: "PROJECT_REQUIRED",
  PROJECT_NOT_FOUND: "PROJECT_NOT_FOUND", // also used for "not yours" — never leak existence
  NOT_CONNECTED: "GSC_NOT_CONNECTED",
  RECONNECT_REQUIRED: "GSC_RECONNECT_REQUIRED", // token revoked / expired / refresh failed
  INSUFFICIENT_SCOPE: "GSC_INSUFFICIENT_SCOPE",
  PERMISSION_DENIED: "GSC_PERMISSION_DENIED",
  PROPERTY_REQUIRED: "GSC_PROPERTY_REQUIRED",
  PROPERTY_NOT_SELECTED: "GSC_PROPERTY_NOT_SELECTED",
  PROPERTY_INVALID: "GSC_PROPERTY_INVALID", // not in the account's property list / no data access
  PROPERTY_NOT_FOUND: "GSC_PROPERTY_NOT_FOUND",
  PROPERTY_ACCESS_DENIED: "GSC_PROPERTY_ACCESS_DENIED",
  WEBSITE_REQUIRED: "GSC_WEBSITE_REQUIRED", // project has no website URL to match a property to
  RATE_LIMITED: "GSC_RATE_LIMITED",
  BAD_REQUEST: "GSC_BAD_REQUEST",
  INVALID_PARAMS: "GSC_INVALID_PARAMS",
  INVALID_DATE_RANGE: "GSC_INVALID_DATE_RANGE",
  UPSTREAM_ERROR: "GSC_UPSTREAM_ERROR",
  UNREACHABLE: "GSC_UNREACHABLE",
  OAUTH_FAILED: "GSC_OAUTH_FAILED",
  GRANT_INVALID: "GSC_GRANT_INVALID",
  GRANT_MISMATCH: "GSC_GRANT_MISMATCH",
  // Auto-setup (add + verify a website from Review Desk)
  SETUP_SCOPE_MISSING: "GSC_SETUP_SCOPE_MISSING", // office account must re-authorize once with manage + verification
  API_DISABLED: "GSC_API_DISABLED", // Site Verification / Search Console API not enabled in Google Cloud
  VERIFICATION_PENDING: "GSC_VERIFICATION_PENDING", // Google hasn't found the DNS record / meta tag yet
  SERVER_ERROR: "SERVER_ERROR",
});

module.exports = { GSC_ERRORS };
