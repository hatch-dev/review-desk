import { useEffect, useState } from "react";
import { FaLinkedin, FaInstagram, FaFacebook, FaXTwitter } from "react-icons/fa6";
import { MdOutlineVerifiedUser } from "react-icons/md";
import { linkedinAPI } from "../api/linkedinApi";
import { instagramAPI } from "../api/instagramApi";
import { facebookAPI } from "../api/facebookApi";
import { twitterAPI } from "../api/twitterApi";

// ── Platform config: icon, brand color, copy ──
// All four platforms are wired to real backends (see linkedinApi.js /
// instagramApi.js / facebookApi.js / twitterApi.js).
const PLATFORMS = [
  {
    key: "linkedin",
    name: "LinkedIn",
    description: "Connect your LinkedIn page to share professional updates.",
    icon: FaLinkedin,
    color: "#0a66c2",
    live: true,
  },
  {
    key: "instagram",
    name: "Instagram",
    description: "Connect your Instagram account to share photos and reels.",
    icon: FaInstagram,
    color: "#d6249f",
    gradient: "linear-gradient(45deg, #f9ce34, #ee2a7b, #6228d7)",
    live: true,
  },
  {
    key: "twitter",
    name: "Twitter (X)",
    description: "Connect your X (Twitter) account to share posts and updates.",
    icon: FaXTwitter,
    color: "#000000",
    live: true,
  },
  {
    key: "facebook",
    name: "Facebook",
    description: "Connect your Facebook Page to share posts and updates.",
    icon: FaFacebook,
    color: "#1877f2",
    live: true,
  },
];

export default function SocialConnectionsPanel({ clientId }) {
  // linkedin / instagram / facebook: real state loaded from their APIs
  const [linkedinAccounts, setLinkedinAccounts] = useState([]);
  const [linkedinLoading, setLinkedinLoading] = useState(true);
  const [instagramAccounts, setInstagramAccounts] = useState([]);
  const [instagramLoading, setInstagramLoading] = useState(true);
  const [facebookAccounts, setFacebookAccounts] = useState([]);
  const [facebookLoading, setFacebookLoading] = useState(true);
  const [twitterAccounts, setTwitterAccounts] = useState([]);
  const [twitterLoading, setTwitterLoading] = useState(true);
  const [connectingKey, setConnectingKey] = useState(null);
  const [error, setError] = useState("");

  async function loadLinkedin() {
    setLinkedinLoading(true);
    try {
      const data = await linkedinAPI.listAccounts(clientId);
      setLinkedinAccounts(data || []);
    } catch (err) {
      setError(err.message || "Failed to load LinkedIn connections");
    } finally {
      setLinkedinLoading(false);
    }
  }

  async function loadInstagram() {
    setInstagramLoading(true);
    try {
      const data = await instagramAPI.listAccounts(clientId);
      setInstagramAccounts(data || []);
    } catch (err) {
      setError(err.message || "Failed to load Instagram connections");
    } finally {
      setInstagramLoading(false);
    }
  }

  async function loadFacebook() {
    setFacebookLoading(true);
    try {
      const data = await facebookAPI.listAccounts(clientId);
      setFacebookAccounts(data || []);
    } catch (err) {
      setError(err.message || "Failed to load Facebook connections");
    } finally {
      setFacebookLoading(false);
    }
  }

  async function loadTwitter() {
    setTwitterLoading(true);
    try {
      const data = await twitterAPI.listAccounts(clientId);
      setTwitterAccounts(data || []);
    } catch (err) {
      setError(err.message || "Failed to load X (Twitter) connections");
    } finally {
      setTwitterLoading(false);
    }
  }

  useEffect(() => {
    loadLinkedin();
    loadInstagram();
    loadFacebook();
    loadTwitter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const isConnected = (platform) => {
    if (platform.key === "linkedin") return linkedinAccounts.length > 0;
    if (platform.key === "instagram") return instagramAccounts.length > 0;
    if (platform.key === "facebook") return facebookAccounts.length > 0;
    if (platform.key === "twitter") return twitterAccounts.length > 0;
    return false;
  };

  async function handleConnect(platform) {
    setError("");
    if (platform.key === "linkedin") {
      setConnectingKey("linkedin");
      try {
        const { authorizeUrl } = await linkedinAPI.getConnectUrl(clientId);
        window.location.href = authorizeUrl;
      } catch (err) {
        setError(err.message || "Could not start LinkedIn connect");
        setConnectingKey(null);
      }
      return;
    }
    if (platform.key === "instagram") {
      setConnectingKey("instagram");
      try {
        const { authorizeUrl } = await instagramAPI.getConnectUrl(clientId);
        window.location.href = authorizeUrl;
      } catch (err) {
        setError(err.message || "Could not start Instagram connect");
        setConnectingKey(null);
      }
      return;
    }
    if (platform.key === "facebook") {
      setConnectingKey("facebook");
      try {
        const { authorizeUrl } = await facebookAPI.getConnectUrl(clientId);
        window.location.href = authorizeUrl;
      } catch (err) {
        setError(err.message || "Could not start Facebook connect");
        setConnectingKey(null);
      }
      return;
    }
    if (platform.key === "twitter") {
      setConnectingKey("twitter");
      try {
        const { authorizeUrl } = await twitterAPI.getConnectUrl(clientId);
        window.location.href = authorizeUrl;
      } catch (err) {
        setError(err.message || "Could not start X (Twitter) connect");
        setConnectingKey(null);
      }
      return;
    }
  }

  async function handleDisconnect(platform) {
    if (platform.key === "linkedin") {
      const account = linkedinAccounts[0];
      if (!account) return;
      if (!window.confirm("Disconnect this LinkedIn account? Its pages will no longer be postable.")) return;
      try {
        await linkedinAPI.disconnect(account.id);
        await loadLinkedin();
      } catch (err) {
        setError(err.message || "Failed to disconnect");
      }
      return;
    }
    if (platform.key === "instagram") {
      const account = instagramAccounts[0];
      if (!account) return;
      if (!window.confirm("Disconnect this Instagram account? It will no longer be postable.")) return;
      try {
        await instagramAPI.disconnect(account.id);
        await loadInstagram();
      } catch (err) {
        setError(err.message || "Failed to disconnect");
      }
      return;
    }
    if (platform.key === "facebook") {
      const account = facebookAccounts[0];
      if (!account) return;
      if (!window.confirm("Disconnect this Facebook account? Its Pages will no longer be postable.")) return;
      try {
        await facebookAPI.disconnect(account.id);
        await loadFacebook();
      } catch (err) {
        setError(err.message || "Failed to disconnect");
      }
      return;
    }
    if (platform.key === "twitter") {
      const account = twitterAccounts[0];
      if (!account) return;
      if (!window.confirm("Disconnect this X (Twitter) account?")) return;
      try {
        await twitterAPI.disconnect(account.id);
        await loadTwitter();
      } catch (err) {
        setError(err.message || "Failed to disconnect");
      }
      return;
    }
  }

  return (
    <section className="panel seo-panel social-connections">
      <div className="social-connections-heading">
        <h2>Social Media Connections</h2>
        <p className="muted">Connect your social media accounts to manage and publish content seamlessly.</p>
        <span className="social-connections-underline" />
      </div>

      {error && <p className="social-connections-error">{error}</p>}

      <div className="social-connections-grid">
        {PLATFORMS.map((platform) => {
          const connected = isConnected(platform);
          const busy = connectingKey === platform.key;
          const Icon = platform.icon;
          return (
            <div key={platform.key} className="social-connection-card">
              <span
                className="social-connection-icon"
                style={{ background: platform.gradient || platform.color }}
              >
                <Icon size={26} />
              </span>

              <h3>{platform.name}</h3>
              <p className="muted">{platform.description}</p>

              {connected ? (
                <button
                  type="button"
                  className="social-connect-btn connected"
                  onClick={() => handleDisconnect(platform)}
                  title="Click to disconnect"
                >
                  <MdOutlineVerifiedUser size={15} />
                  Connected
                </button>
              ) : (
                <button
                  type="button"
                  className="social-connect-btn"
                  style={{ "--brand-color": platform.color }}
                  onClick={() => handleConnect(platform)}
                  disabled={
                    busy ||
                    (platform.key === "linkedin" && linkedinLoading) ||
                    (platform.key === "instagram" && instagramLoading) ||
                    (platform.key === "facebook" && facebookLoading) ||
                    (platform.key === "twitter" && twitterLoading)
                  }
                >
                  {busy ? "Redirecting…" : `Connect ${platform.name}`}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="social-connections-footer">
        <MdOutlineVerifiedUser size={16} />
        <span>We respect your privacy. Your connections are secure and used only to publish content with your permission.</span>
      </div>
    </section>
  );
}
