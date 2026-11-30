// Verifies and decodes Meta's `signed_request` param, the same HMAC-SHA256
// scheme Meta has used since classic Facebook Login — reused here because
// the Instagram data-deletion and deauthorize callbacks use the same format.
const crypto = require("crypto");

function base64UrlDecode(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64");
}

// Returns the decoded payload object if the signature is valid, else null.
function verifySignedRequest(signedRequest, appSecret) {
  if (!signedRequest || typeof signedRequest !== "string" || !appSecret) return null;
  const parts = signedRequest.split(".");
  if (parts.length !== 2) return null;
  const [encodedSig, encodedPayload] = parts;

  const expectedSig = crypto.createHmac("sha256", appSecret).update(encodedPayload).digest();
  const givenSig = base64UrlDecode(encodedSig);
  if (givenSig.length !== expectedSig.length || !crypto.timingSafeEqual(givenSig, expectedSig)) {
    return null; // bad signature — never trust an unverified payload
  }

  try {
    return JSON.parse(base64UrlDecode(encodedPayload).toString("utf8"));
  } catch {
    return null;
  }
}

module.exports = { verifySignedRequest };
