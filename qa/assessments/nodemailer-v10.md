# Nodemailer 9 → 10: compatibility and upgrade assessment (DEF-016)

**Status: not upgraded.** The project stays on `nodemailer` **9.1.1**, the last 9.x release (`package.json` declares `^9.0.3`). This assessment only informs the decision.
**Date:** 2026-11-30

## 1. Why it comes up

`npm audit` reports 12 advisories for `nodemailer <=10.1.3` (2 high, 10 moderate). Every fix is in **10.x**, and the first version that fixes all of them is **10.6.2**. No 9.x release fixes them, so the only fix is a major upgrade.

## 2. How the app uses nodemailer

Everything goes through **one file**, `backend/lib/mailer.js`:

| Usage | Detail |
|---|---|
| Transport | One transport, created once at startup. Either SMTP (`host/port/secure/auth{user,pass}`) or Gmail OAuth2 (`service: "gmail"`, `auth{type:"OAuth2",…}`). |
| Sending | `sendMail({ from, to, subject, html, text })`. One recipient per call. |
| `to` | Always one address read from the `users`/`clients` table. Those rows are created by super admins in `routes/superAdmin.js`. |
| `from` | Fixed: `"ReviewDesk" <SMTP_USER or GMAIL_USER>`. |
| Callers | `lib/notify.js` (comment/status notifications) and `lib/welcomeEmail.js` (new account). |
| Not used | DKIM signing, mailparser, pooled or multiple transports, SES/sendmail, attachments, structured address objects or arrays. |

`backend/test-email.js` is a manual developer script that uses the same two transport shapes.

## 3. Exposure to each advisory with 9.1.1 as used here

| Advisory | Severity | Needs | Exposure in Review Desk |
|---|---|---|---|
| GHSA-v53p-9fqp-m79j: addressparser free-text quadratic backtracking | high | An attacker-controlled address string | **Low.** `to` is a stored user e-mail that only a super admin can set. The `from` value is fixed. No public endpoint passes an address to nodemailer. |
| GHSA-prgh-xp8r-p3m5: addressparser O(n²) on comment-joined addresses | high | Same as above, mainly reached through mailparser | **Low.** Same as above, and mailparser isn't used. |
| GHSA-8c8m-p3m8-cjg8, GHSA-m943-m63m-w62w, GHSA-85x2-q946-cp5h, GHSA-g73g-hqqh-jr95, GHSA-g57g-f23g-4646: addressparser mis-parses quoted or commented addresses into extra or different recipients | moderate | A crafted address string | **Low.** Addresses are stored values entered by a super admin, not typed by end users at send time. |
| GHSA-8vvx-rff5-p5rq: nested recipient arrays exhaust the stack | moderate | Structured or array recipients | **None.** `to` is always a plain string. |
| GHSA-6vj9-mwq6-2f5v: process-wide DNS cache reuses the TLS servername across transports | moderate | Several transports to different hosts or tenants in one process | **None.** There is one transport. |
| GHSA-39m8-27wv-hr27: DKIM header unfolding O(n²) | moderate | DKIM signing | **None.** DKIM isn't configured. |
| GHSA-4ffr-jq9g-5ffx: SMTP AUTH mechanism regex backtracking | moderate | A malicious SMTP server or MITM | **Low.** The server is the operator's own SMTP host or Gmail, and the connection uses TLS on 587 with STARTTLS or on 465. |
| GHSA-4g23-2xm8-66gc: SMTP reply parsing O(n²) | moderate | A malicious SMTP server or MITM | **Low.** Same as above. |

**Overall:** no advisory is reachable by an unauthenticated or ordinary logged-in user in the current code. The realistic worst case is a super admin storing a deliberately malformed, very long e-mail address, which would slow or stall the Node process each time a notification goes to that address.

**Cheap hardening without upgrading (optional, not done):** validate the e-mail format and enforce at most 254 characters when users and clients are created or edited in `routes/superAdmin.js`. The `promotions.js` `EMAIL_FORMAT` regex could be reused. This closes the only input path for the address-parser advisories.

## 4. What changes in 10.x (from the official CHANGELOG)

10.0.0 is the only release with breaking changes between 9.1.1 and 10.6.2:

1. **Node.js 20 or newer is required** (`engines.node >=20.0.0`; 9.x allows `>=6`).
2. **TypeScript rewrite**, shipped as CommonJS and ESM builds (`main: ./dist/cjs/nodemailer.js`, plus an `exports` map). `require("nodemailer")` keeps working. Deep imports of the form `nodemailer/lib/...` remain listed in `exports`, and the app doesn't use any.

The public API used here (`createTransport` with the same options, `sendMail` with the same fields, `info.messageId`) is unchanged.

## 5. Compatibility experiment (run locally, no e-mail sent)

10.6.2 was installed in a throwaway folder outside the repo. The project still runs 9.1.1. One script ran the app's real inputs through both versions:

| Check | 9.1.1 | 10.6.2 |
|---|---|---|
| `require("nodemailer")` from CommonJS | OK | OK |
| App's SMTP transport options construct | OK | OK |
| App's Gmail OAuth2 transport options construct | OK | OK |
| Full message built from the real `buildEmailHtml` and `commentToPlainText` output (rich comment, Unicode subject, quoted display name containing a comma) | built | built |
| Raw MIME output, after removing per-send Message-ID, Date and boundary | – | **byte-identical to 9.1.1** |
| Parsed envelope recipients | `client@…, second@…` | identical |

**Not covered by the experiment:**
- a real SMTP or Gmail handshake (no credentials are used in testing).

The production Node version was checked separately: pm2 runs v25.9.0 (see §6).

## 6. Risks of upgrading

| Risk | Likelihood | Notes |
|---|---|---|
| Production Node is older than 20 | **Low (checked 2026-11-30)** | pm2 runs the live backend with **Node v25.9.0** (nvm). The server's *system* Node (`/usr/bin/node`) is **v18.19.1**, though. Any manual script run with plain `node`, outside pm2, would need Node 20 or newer after an upgrade. |
| Behaviour change in sending | Low | The message output is identical, and the API surface used is unchanged. |
| Auth flow change (OAuth2 token refresh, STARTTLS) | Low to medium | Can't be checked offline. A real send must be tested in a staging-like environment. |
| Lockfile churn | Low | One package. 10.x has no runtime dependencies. |

## 7. Recommendation and upgrade plan (when approved)

1. **Production Node version:** confirmed on 2026-11-30. The pm2 process runs Node v25.9.0, which meets the 20+ requirement. Re-check with `pm2 describe review-desk-backend` before upgrading. The system `/usr/bin/node` is v18, so don't use it to run the app.
2. `cd backend && npm install nodemailer@^10.6.2`, which changes `package.json` and the lockfile only. No code changes are expected.
3. Run `npm test`, `npm run test:api` and `npm run test:seo`, plus the compatibility script, which should show identical MIME output.
4. Send one **real** welcome e-mail and one comment notification from a staging or local setup using the production transport type (Gmail OAuth2 or SMTP), and check that they arrive with correct formatting.
5. Deploy the backend through the manual workflow (dry run first), then watch the `[MAIL]` log lines for the first notifications.
6. Rollback: revert the commit, which restores 9.1.1, and redeploy.

Until then, 9.1.1 is acceptable given the low exposure shown above. The optional e-mail validation in §3 removes the main remaining input path.
