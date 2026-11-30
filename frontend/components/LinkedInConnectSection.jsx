import { useEffect, useState } from "react";
import { linkedinAPI } from "../api/linkedinApi";

// Drop this into ClientDetailPage (or wherever a client's LinkedIn
// connections should live). It only needs the client's id.
export default function LinkedInConnectSection({ clientId }) {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [syncingId, setSyncingId] = useState(null);

  async function loadAccounts() {
    setLoading(true);
    setError("");
    try {
      const data = await linkedinAPI.listAccounts(clientId);
      setAccounts(data);
    } catch (err) {
      setError(err.message || "Failed to load LinkedIn connections");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  async function handleConnect() {
    setConnecting(true);
    setError("");
    try {
      const { authorizeUrl } = await linkedinAPI.getConnectUrl(clientId);
      window.location.href = authorizeUrl; // full redirect — LinkedIn's own login/consent screen
    } catch (err) {
      setError(err.message || "Could not start LinkedIn connect");
      setConnecting(false);
    }
  }

  async function handleSyncPages(accountId) {
    setSyncingId(accountId);
    setError("");
    try {
      await linkedinAPI.syncPages(accountId);
      await loadAccounts();
    } catch (err) {
      setError(err.message || "Failed to refresh pages");
    } finally {
      setSyncingId(null);
    }
  }

  async function handleDisconnect(accountId) {
    if (!window.confirm("Disconnect this LinkedIn account? Its pages will no longer be postable.")) return;
    try {
      await linkedinAPI.disconnect(accountId);
      await loadAccounts();
    } catch (err) {
      setError(err.message || "Failed to disconnect");
    }
  }

  return (
    <div className="linkedin-connect-section">
      <div className="linkedin-connect-header">
        <h3>LinkedIn</h3>
        <button type="button" onClick={handleConnect} disabled={connecting}>
          {connecting ? "Redirecting…" : "Connect LinkedIn"}
        </button>
      </div>

      {error && <p className="linkedin-connect-error">{error}</p>}
      {loading ? (
        <p>Loading connections…</p>
      ) : accounts.length === 0 ? (
        <p className="linkedin-connect-empty">No LinkedIn account connected yet.</p>
      ) : (
        accounts.map((account) => (
          <div key={account.id} className="linkedin-account-card">
            <div className="linkedin-account-row">
              <strong>{account.memberName || "Connected member"}</strong>
              <div>
                <button type="button" onClick={() => handleSyncPages(account.id)} disabled={syncingId === account.id}>
                  {syncingId === account.id ? "Refreshing…" : "Refresh Pages"}
                </button>
                <button type="button" onClick={() => handleDisconnect(account.id)}>
                  Disconnect
                </button>
              </div>
            </div>

            {account.pages.length === 0 ? (
              <p className="linkedin-no-pages">No Company Pages found for this login.</p>
            ) : (
              <ul className="linkedin-page-list">
                {account.pages.map((page) => (
                  <li key={page.id}>
                    {page.logoUrl && <img src={page.logoUrl} alt="" width={20} height={20} />}
                    <span>{page.pageName}</span>
                    <span className="linkedin-page-role">{page.role}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))
      )}
    </div>
  );
}
