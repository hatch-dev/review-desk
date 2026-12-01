import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { useDocumentHead } from "../hooks/useDocumentHead";
import { formatDate, formatDateTime, formatRelativeTime, isEmailType, isSocialType, idFromParam, withSlug } from "../utils/helpers";
import { StatusBadge, TypeBadge } from "../components/Badges";
import { imageUrl, versionsAPI } from "../services/api";
import Modal from "../components/Modal";
import SharePromotionModal from "../components/SharePromotionModal";
import Icon from "../components/Icon";
import PdfCarousel from "../components/PdfCarousel";
import EmailBody from "../components/EmailBody";
import { RichCommentEditor, RichCommentContent } from "../components/RichCommentEditor";
import { commentToPlainText } from "../utils/richComment";
import brandLogo from "../assets/review-desk-whitebg.svg";
import { FaCode } from "react-icons/fa";
import { RiDeleteBinLine } from "react-icons/ri";
import { RxCross2 } from "react-icons/rx";
import { FaArrowLeft } from "react-icons/fa";
import { confirmDelete, successAlert } from "../utils/alerts";
import { linkedinAPI } from "../api/linkedinApi";
import { instagramAPI } from "../api/instagramApi";
import { facebookAPI } from "../api/facebookApi";
import { twitterAPI } from "../api/twitterApi";
import { BsGlobeAmericas } from "react-icons/bs";
import { FaInstagram, FaFacebook, FaXTwitter } from "react-icons/fa6";
import {
  FiEdit2, FiInbox, FiStar, FiClock, FiSend, FiFileText,
  FiShoppingBag, FiTag, FiChevronDown, FiCornerUpLeft, FiCornerUpRight,
} from "react-icons/fi";
import { MdVerified } from "react-icons/md";
import { SlideContent, ExpandableText, SplitDescription, ClampedText } from "../components/RichCaption";

// LinkedIn stays first/default — matches the old single-caption preview
const CAPTION_PLATFORMS = [
  { key: "linkedin", label: "LinkedIn" },
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
  { key: "twitter", label: "X (Twitter)" },
];
const CAPTION_FIELD_BY_PLATFORM = {
  linkedin: "captionLinkedin", facebook: "captionFacebook", instagram: "captionInstagram", twitter: "captionTwitter",
};

// LinkedIn falls back to the legacy single "caption" so pre-existing content still shows
function getPlatformCaption(version, platform) {
  if (!version) return "";
  if (platform === "linkedin") return version.captionLinkedin || version.caption || "";
  return version[CAPTION_FIELD_BY_PLATFORM[platform]] || "";
}


function pickSoleTwitterAccount(accounts) {
  if (accounts && accounts.length === 1) return accounts[0];
  return null;
}

// Autoplays a video 
function AutoplayVideo({ src }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
      });
    }
  }, [src]);

  return (
    <video
      ref={videoRef}
      src={src}
      controls
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
    />
  );
}

function AutoHeightHtmlPreview({ htmlCode, url }) {
  const iframeRef = useRef(null);
  const [fetchedHtml, setFetchedHtml] = useState(null);
  const [loading, setLoading] = useState(!htmlCode && !!url);
  const [height, setHeight] = useState(300);

  useEffect(() => {
    let alive = true;
    if (!htmlCode && url) {
      setLoading(true);
      fetch(url)
        .then((res) => res.text())
        .then((text) => { if (alive) setFetchedHtml(text); })
        .catch(() => { if (alive) setFetchedHtml("<p>Could not load this HTML file.</p>"); })
        .finally(() => { if (alive) setLoading(false); });
    }
    return () => { alive = false; };
  }, [htmlCode, url]);

  const doc = htmlCode || fetchedHtml;

  const resizeToContent = () => {
    try {
      const win = iframeRef.current?.contentWindow;
      const contentHeight = Math.max(
        win?.document?.body?.scrollHeight || 0,
        win?.document?.documentElement?.scrollHeight || 0
      );
      if (contentHeight) setHeight(contentHeight);
    } catch {
      // Cross-origin content we couldn't inline (e.g. fetch blocked) — keep the fallback height.
    }
  };

  if (loading) {
    return <div className="preview"><div className="empty">Loading preview…</div></div>;
  }

  return (
    <div className="preview mail-html-preview">
      <iframe
        ref={iframeRef}
        title="HTML Preview"
        style={{ width: "100%", height, border: "none", background: "#fff", display: "block" }}
        sandbox="allow-scripts allow-same-origin"
        srcDoc={doc || ""}
        onLoad={resizeToContent}
      />
    </div>
  );
}

function CreativePreview({ version, promoType, isEmail = false }) {
  if (!version) return <div className="preview"><div className="empty">No creative uploaded.</div></div>;
  // A file-based version without a stored URL would render <img src=""> (broken
  // image + the browser re-requests the page) — show an empty state instead.
  if (["image", "video", "pdf"].includes(version.fileType) && !version.url) {
    return <div className="preview"><div className="empty">This file is not available.</div></div>;
  }
  if (version.fileType === "html") {
    return (
      <AutoHeightHtmlPreview
        htmlCode={version.htmlCode?.trim() || ""}
        url={!version.htmlCode?.trim() && version.url ? imageUrl(version.url) : null}
      />
    );
  }
  if (version.fileType === "image") {
    return (
      <div className="preview">
        <a href={imageUrl(version.url)} target="_blank" rel="noreferrer" title="Click to open full size">
          <img src={imageUrl(version.url)} alt={version.fileName} style={{ cursor: "zoom-in" }} />
        </a>
      </div>
    );
  }
  if (version.fileType === "video") {
    // Social/other creatives show the video at its natural aspect ratio;
    // the email preview keeps the fixed preview box (matches live).
    return (
      <div className={isEmail ? "preview" : "preview preview-video"}>
        <AutoplayVideo src={imageUrl(version.url)} />
      </div>
    );
  }
  if (version.fileType === "pdf") {
    return (
      <div className="preview pdf-preview-wrap">
        <PdfCarousel url={imageUrl(version.url)} fileName={version.fileName} />
      </div>
    );
  }
  return (
    <div className="preview">
      <svg viewBox="0 0 800 480" width="100%" height="100%" role="img" aria-label={version.fileName}>
        <rect width="800" height="480" fill={promoType === "social" ? "#153c34" : "#ffffff"} />
        <rect x="40" y="40" width="720" height="400" rx="8" fill={promoType === "social" ? "#e9f5ef" : "#f2f6fb"} />
        <circle cx="668" cy="122" r="48" fill={promoType === "social" ? "#1f8a70" : "#2d6cdf"} />
        <rect x="92" y="108" width="360" height="28" rx="4" fill="#17202a" />
        <rect x="92" y="156" width="520" height="18" rx="4" fill="#62707f" />
        <rect x="92" y="190" width="470" height="18" rx="4" fill="#8793a0" />
        <rect x="92" y="306" width="178" height="46" rx="8" fill={promoType === "social" ? "#1f8a70" : "#2d6cdf"} />
        <text x="92" y="404" fill="#62707f" fontSize="22" fontFamily="Arial">{version.fileName}</text>
      </svg>
    </div>
  );
}

function CommentItem({ comment, session, onEdit, onDelete }) {
  const isOwn = comment.authorId === session?.id;
  const isAdminRole = ["admin", "super_admin"].includes(session?.role);
  const canEdit = isOwn;
  const canDelete = isOwn || isAdminRole;

  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(comment.body);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!commentToPlainText(editBody).trim()) return;
    setSaving(true);
    try {
      await onEdit(comment.id, editBody.trim());
      setEditing(false);
    } catch (e) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="comment">
      <div className="comment-header">
        <strong className="comment-author">{comment.author}</strong>
        <div style={{ display: "flex", gap: 4 }}>
          {canEdit && !editing && (
            <button
              className="btn secondary small"
              style={{ padding: "2px 8px", fontSize: 11 }}
              onClick={() => { setEditBody(comment.body); setEditing(true); }}
            >
              Edit
            </button>
          )}
          {canDelete && (
            <button
              className="btn danger small"
              style={{ padding: "2px 8px", fontSize: 11 }}
              onClick={() => onDelete(comment.id)}
            >
              <RiDeleteBinLine />
            </button>
          )}
        </div>
      </div>
      {editing ? (
        <div style={{ marginTop: 6 }}>
          <div style={{ marginBottom: 6 }}>
            <RichCommentEditor initialValue={comment.body} onChange={setEditBody} minHeight={60} autoFocus />
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button className="btn small" onClick={handleSave} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            <button className="btn secondary small" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <RichCommentContent body={comment.body} />
      )}
      <small className="muted comment-date">{formatDateTime(comment.createdAt)}{comment.updatedAt !== comment.createdAt ? " (edited)" : ""}</small>
    </div>
  );
}

// Small wrapper so the SEO hook only runs once we actually have promotion data
function PromotionHead({ promo, project }) {
  useDocumentHead(
    promo.title,
    `${promo.title}${project?.name ? ` — ${project.name}` : ""} promotion creative, feedback, and approval status on Review Desk.`
  );
  return null;
}

export default function PromotionDetailPage() {
  const { promotionId } = useParams();
  const parsedPromotionId = idFromParam(promotionId);

  const [showHtmlEditor, setShowHtmlEditor] = useState(false);
  const [htmlCode, setHtmlCode] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");

  const navigate = useNavigate();
  const {
    state,
    loadProjects, loadPromotions, loadVersions, loadComments, loadTypes,
    updatePromotion, updatePromotionStatus, setPromotionVersion,
    createComment, updateComment, deleteComment,
    deleteVersion, uploadVersions, updateVersion,
    markNotificationsReadForPromotion,
  } = useApp();
  const { getProject, getVersions, getComments, getCampaign } = useSelectors();

  const [modal, setModal] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [linkedInPosting, setLinkedInPosting] = useState(false);
  const [linkedInError, setLinkedInError] = useState("");

  // Shows an inline page selector when no LinkedIn Page is selected.
  const [showPagePicker, setShowPagePicker] = useState(false);
  const [loadingPages, setLoadingPages] = useState(false);
  const [linkedInPages, setLinkedInPages] = useState([]);
  const [selectedPageUrn, setSelectedPageUrn] = useState("");

  const [instagramPosting, setInstagramPosting] = useState(false);
  const [instagramError, setInstagramError] = useState("");

  // Shows an inline account selector when this client has more than one
  // connected Instagram account (or none picked yet for this promotion).
  const [showAccountPicker, setShowAccountPicker] = useState(false);
  const [loadingIgAccounts, setLoadingIgAccounts] = useState(false);
  const [instagramAccounts, setInstagramAccounts] = useState([]);
  const [selectedInstagramAccountId, setSelectedInstagramAccountId] = useState("");

  const [facebookPosting, setFacebookPosting] = useState(false);
  const [facebookError, setFacebookError] = useState("");

  // Shows an inline page selector when this client has more than one
  // connected Facebook Page (mirrors the LinkedIn page picker above).
  const [showFacebookPagePicker, setShowFacebookPagePicker] = useState(false);
  const [loadingFacebookPages, setLoadingFacebookPages] = useState(false);
  const [facebookPages, setFacebookPages] = useState([]);
  const [selectedFacebookPageId, setSelectedFacebookPageId] = useState("");

  const [twitterPosting, setTwitterPosting] = useState(false);
  const [twitterError, setTwitterError] = useState("");

  // Shows an inline account selector when this client has more than one
  // connected X (Twitter) account (mirrors the Instagram account picker).
  const [showTwitterAccountPicker, setShowTwitterAccountPicker] = useState(false);
  const [loadingTwitterAccounts, setLoadingTwitterAccounts] = useState(false);
  const [twitterAccounts, setTwitterAccounts] = useState([]);
  const [selectedTwitterAccountId, setSelectedTwitterAccountId] = useState("");


  const [twitterConnectionState, setTwitterConnectionState] = useState(null);

  const commentRef = useRef(null);
  const [editingVersionId, setEditingVersionId] = useState(null);
  const [editingCaptionId, setEditingCaptionId] = useState(null);
  const [captionDraft, setCaptionDraft] = useState("");
  const [savingCaption, setSavingCaption] = useState(false);
  const [activePlatform, setActivePlatform] = useState("linkedin");

  // Ticks once a minute so the relative post timestamp ("5m", "2h"...) stays fresh
  // without requiring a page refresh while the preview is open.
  const [, setRelativeTimeTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setRelativeTimeTick((t) => t + 1), 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    Promise.all([
      loadProjects(),
      loadPromotions(null),
      loadVersions(parsedPromotionId),
      loadComments(parsedPromotionId),
      state.promotionTypes?.length ? null : loadTypes(),
    ])
      .catch(console.error)
      .finally(() => setLoading(false));
    markNotificationsReadForPromotion(parsedPromotionId);
  }, [promotionId]);

  const [searchParams, setSearchParams] = useSearchParams();
  
  const [resumeLinkedInPost, setResumeLinkedInPost] = useState(false);
  // Same idea for the Instagram connect flow.
  const [resumeInstagramPost, setResumeInstagramPost] = useState(false);
  // Same idea for the Facebook connect flow.
  const [resumeFacebookPost, setResumeFacebookPost] = useState(false);
  // Same idea for the Twitter/X connect flow.
  const [resumeTwitterPost, setResumeTwitterPost] = useState(false);

  useEffect(() => {
    const connected = searchParams.get("linkedin_connected");
    const oauthError = searchParams.get("linkedin_error");
    if (!connected && !oauthError) return;

    const next = new URLSearchParams(searchParams);
    next.delete("linkedin_connected");
    next.delete("linkedin_error");
    setSearchParams(next, { replace: true });

    if (oauthError) setLinkedInError(oauthError);
    if (connected) setResumeLinkedInPost(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Same round trip for the /api/instagram/connect/callback redirect.
  useEffect(() => {
    const connected = searchParams.get("instagram_connected");
    const oauthError = searchParams.get("instagram_error");
    if (!connected && !oauthError) return;

    const next = new URLSearchParams(searchParams);
    next.delete("instagram_connected");
    next.delete("instagram_error");
    setSearchParams(next, { replace: true });

    if (oauthError) setInstagramError(oauthError);
    if (connected) setResumeInstagramPost(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Same round trip for the /api/facebook/callback redirect.
  useEffect(() => {
    const connected = searchParams.get("facebook_connected");
    const oauthError = searchParams.get("facebook_error");
    if (!connected && !oauthError) return;

    const next = new URLSearchParams(searchParams);
    next.delete("facebook_connected");
    next.delete("facebook_error");
    setSearchParams(next, { replace: true });

    if (oauthError) setFacebookError(oauthError);
    if (connected) setResumeFacebookPost(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Same round trip for the /api/twitter/connect/callback redirect.
  useEffect(() => {
    const connected = searchParams.get("twitter_connected");
    const oauthError = searchParams.get("twitter_error");
    if (!connected && !oauthError) return;

    const next = new URLSearchParams(searchParams);
    next.delete("twitter_connected");
    next.delete("twitter_error");
    setSearchParams(next, { replace: true });

    if (oauthError) setTwitterError(oauthError);
    if (connected) setResumeTwitterPost(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  
  useEffect(() => {
    if (!resumeLinkedInPost || loading) return;
    const promoNow = state.promotions.find((p) => {
      if (state.session?.role === "client" && p.status === "Draft") return false;
      return p.id === parsedPromotionId;
    });
    if (!promoNow) return;
    setResumeLinkedInPost(false);
    handlePostToLinkedIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeLinkedInPost, loading, state.promotions]);

  // Same resume behavior once Instagram OAuth completes and lands back here.
  useEffect(() => {
    if (!resumeInstagramPost || loading) return;
    const promoNow = state.promotions.find((p) => {
      if (state.session?.role === "client" && p.status === "Draft") return false;
      return p.id === parsedPromotionId;
    });
    if (!promoNow) return;
    setResumeInstagramPost(false);
    handlePostToInstagram();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeInstagramPost, loading, state.promotions]);

  // Same resume behavior once Facebook OAuth completes and lands back here.
  useEffect(() => {
    if (!resumeFacebookPost || loading) return;
    const promoNow = state.promotions.find((p) => {
      if (state.session?.role === "client" && p.status === "Draft") return false;
      return p.id === parsedPromotionId;
    });
    if (!promoNow) return;
    setResumeFacebookPost(false);
    handlePostToFacebook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeFacebookPost, loading, state.promotions]);

  // Same resume behavior once Twitter/X OAuth completes and lands back here.
  useEffect(() => {
    if (!resumeTwitterPost || loading) return;
    const promoNow = state.promotions.find((p) => {
      if (state.session?.role === "client" && p.status === "Draft") return false;
      return p.id === parsedPromotionId;
    });
    if (!promoNow) return;
    setResumeTwitterPost(false);
    handlePostToTwitter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeTwitterPost, loading, state.promotions]);

  // Proactively checks this client's X (Twitter) connection status as soon
  // as the X (Twitter) caption tab is opened
 
  useEffect(() => {
    if (activePlatform !== "twitter" || loading) return;
    const promoNow = state.promotions.find((p) => p.id === parsedPromotionId);
    if (!promoNow) return;
    const projectNow = getProject(promoNow.projectId);
    const clientId = projectNow?.clientId || projectNow?.clientIds?.[0] || null;
    if (!clientId) {
      setTwitterConnectionState("none");
      return;
    }

    let cancelled = false;
    twitterAPI
      .listAccounts(clientId)
      .then((accounts) => {
        if (cancelled) return;
        setTwitterAccounts(accounts || []);
        if (!accounts || !accounts.length) {
          setTwitterConnectionState("none");
          return;
        }
        const sole = pickSoleTwitterAccount(accounts);
        setTwitterConnectionState(sole ? sole.connectionStatus : "multiple");
      })
      .catch(() => {
        if (!cancelled) setTwitterConnectionState(null); // unknown — button falls back to its default label
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlatform, loading, state.promotions, parsedPromotionId]);

  const promo = state.promotions.find((p) => {
    if (state.session?.role === "client" && p.status === "Draft") return false;
    return p.id === parsedPromotionId;
  });

  if (loading) return <div className="empty">Loading promotion…</div>;
  if (!promo) {
    return (
      <div className="empty">
        {state.session?.role === "client"
          ? "This promotion is not available."
          : "Promotion not found."}
      </div>
    );
  }

  const project = getProject(promo.projectId);
  const campaign = promo.campaignId ? getCampaign(promo.campaignId) : null;
  const versions = getVersions(promo.id);
  const currentVersion = versions.find((v) => v.id === promo.currentVersionId) || versions[0];
  const comments = getComments(promo.id);
  const emailType = isEmailType(promo.type, state.promotionTypes);
  const isSocial = isSocialType(promo.type, state.promotionTypes);
  const isAdminRole = ["admin", "super_admin"].includes(state.session?.role);
  const activePlatformLabel = CAPTION_PLATFORMS.find((p) => p.key === activePlatform)?.label || "LinkedIn";
  const activeCaptionText = getPlatformCaption(currentVersion, activePlatform);

  // Company identity for the LinkedIn-style preview
  const companyName = project?.name || campaign?.name || "Your Company";
  const companyLogoSrc = (project?.logo || project?.companyLogo) ? imageUrl(project.logo || project.companyLogo) : brandLogo;

  // E-mail preview identity (same fallbacks as the live build)
  const emailSender = promo.senderName?.trim() || companyName;
  const emailAddress = promo.senderEmail?.trim() || `no-reply@${companyName.toLowerCase().replace(/[^a-z0-9]+/g, "")}.com`;
  const emailSubject = promo.subjectLine?.trim() || promo.title;
  const emailBody = promo.mainContent?.trim() || "";

  // Post timestamp for the social preview: prefer when the current creative was
  // uploaded (closest to "post" time), falling back to when the promotion was
  // created, and finally its scheduled date.
  const postTimestampValue = currentVersion?.uploadedAt || promo.createdAt || promo.scheduledDate;
  const postTimestampLabel = formatRelativeTime(postTimestampValue);

  const handleViewVersion = (version) => {
    if (version.fileType === "html") {
      const newWindow = window.open("", "_blank");
      if (!newWindow) { alert("Popup blocked. Please allow popups."); return; }
      newWindow.document.open();
      newWindow.document.write(version.htmlCode || "<h1>No HTML content</h1>");
      newWindow.document.close();
      return;
    }
    if (version.url) window.open(imageUrl(version.url), "_blank");
  };

  const handleEditVersion = (versionId) => {
    const version = versions.find(v => v.id === versionId);
    if (!version) return;
 
    setModal({
      type: "version",
      context: { promotionId: promo.id, editVersion: version }
    });
  };

  const handlePostToLinkedIn = async () => {
    setLinkedInError("");

    // No page saved on this promotion yet 
    if (!promo.linkedInPageUrn) {
      setLoadingPages(true);
      try {
        const clientId = project?.clientId || project?.clientIds?.[0] || null;
        if (!clientId) {
          setLinkedInError("This promotion's project has no client to load LinkedIn pages from.");
          return;
        }
        const accounts = await linkedinAPI.listAccounts(clientId);
        const pages = (accounts || []).flatMap((a) => a.pages || []);
        setLinkedInPages(pages);

        if (pages.length) {
          // Company Page(s) connected 
          setSelectedPageUrn("");
          setShowPagePicker(true);
          return;
        }

        if ((accounts || []).length) {
          // Publishes to the member's personal LinkedIn profile when no Company Page is available.
          await publishToLinkedIn();
          return;
        }

        // No LinkedIn account connected for this client 
        await startLinkedInConnect(clientId);
      } catch (e) {
        setLinkedInError(e.message || "Failed to load LinkedIn pages");
      } finally {
        setLoadingPages(false);
      }
      return;
    }

    await publishToLinkedIn();
  };


  const startLinkedInConnect = async (clientId) => {
    setLinkedInError("");
    try {
      const { authorizeUrl } = await linkedinAPI.getConnectUrl(clientId, promo.id);
      window.location.href = authorizeUrl; // full redirect to LinkedIn's own consent screen
    } catch (e) {
      setLinkedInError(e.message || "Could not start connecting LinkedIn");
    }
  };

  // Actually calls the publish endpoint.
  const publishToLinkedIn = async () => {
    setLinkedInError("");
    setLinkedInPosting(true);
    try {
      await linkedinAPI.publishPromotion(promo.id);
      await loadPromotions(null);
      successAlert("Posted to LinkedIn!", `"${promo.title}" has been published.`);
    } catch (e) {
      setLinkedInError(e.message || "Failed to post to LinkedIn");
    } finally {
      setLinkedInPosting(false);
    }
  };

  // Saves the selected LinkedIn Page and immediately publishes without overwriting existing promotion data.
  const handleConfirmPageAndPost = async () => {
    if (!selectedPageUrn) {
      setLinkedInError("Please select a page first.");
      return;
    }
    setLinkedInError("");
    setLinkedInPosting(true);
    try {
      await updatePromotion(promo.id, {
        title: promo.title,
        type: promo.type,
        scheduledDate: promo.scheduledDate,
        status: promo.status,
        description: promo.description,
        subjectLine: promo.subjectLine,
        contactList: promo.contactList,
        captions: promo.captions,
        currentVersionId: promo.currentVersionId,
        linkedInPageUrn: selectedPageUrn,
      });
      setShowPagePicker(false);
      await linkedinAPI.publishPromotion(promo.id);
      await loadPromotions(null);
      successAlert("Posted to LinkedIn!", `"${promo.title}" has been published.`);
    } catch (e) {
      setLinkedInError(e.message || "Failed to post to LinkedIn");
    } finally {
      setLinkedInPosting(false);
    }
  };

  const handleCancelPagePicker = () => {
    setShowPagePicker(false);
    setLinkedInError("");
  };

  const handlePostToInstagram = async () => {
    setInstagramError("");
    
    if (currentVersion && !["image", "video"].includes(currentVersion.fileType)) {
      setInstagramError("Instagram only supports image or video posts — this creative's file type isn't supported.");
      return;
    }
    setLoadingIgAccounts(true);
    try {
      const clientId = project?.clientId || project?.clientIds?.[0] || null;
      if (!clientId) {
        setInstagramError("This promotion's project has no client to load Instagram accounts from.");
        return;
      }
      const accounts = await instagramAPI.listAccounts(clientId);
      setInstagramAccounts(accounts || []);

      if (!accounts || !accounts.length) {
        // No Instagram account connected for this client 
        await startInstagramConnect(clientId);
        return;
      }

      if (accounts.length === 1) {
        // Only one account to choose from — post to it directly.
        await publishToInstagram(accounts[0].id);
        return;
      }

      // Multiple accounts connected — let the user pick which one to post to.
      setSelectedInstagramAccountId(promo.instagramAccountId ? String(promo.instagramAccountId) : "");
      setShowAccountPicker(true);
    } catch (e) {
      setInstagramError(e.message || "Failed to load Instagram accounts");
    } finally {
      setLoadingIgAccounts(false);
    }
  };

  const startInstagramConnect = async (clientId) => {
    setInstagramError("");
    try {
      const { authorizeUrl } = await instagramAPI.getConnectUrl(clientId, promo.id);
      window.location.href = authorizeUrl; // full redirect to Instagram's own consent screen
    } catch (e) {
      setInstagramError(e.message || "Could not start connecting Instagram");
    }
  };

  // Actually calls the publish endpoint for the given account.
  const publishToInstagram = async (accountId) => {
    setInstagramError("");
    setInstagramPosting(true);
    try {
      await instagramAPI.publishPromotion(promo.id, accountId);
      setShowAccountPicker(false);
      await loadPromotions(null);
      successAlert("Posted to Instagram!", `"${promo.title}" has been published.`);
    } catch (e) {
      setInstagramError(e.message || "Failed to post to Instagram");
    } finally {
      setInstagramPosting(false);
    }
  };

  const handleConfirmAccountAndPost = async () => {
    if (!selectedInstagramAccountId) {
      setInstagramError("Please select an account first.");
      return;
    }
    await publishToInstagram(parseInt(selectedInstagramAccountId, 10));
  };

  const handleCancelAccountPicker = () => {
    setShowAccountPicker(false);
    setInstagramError("");
  };

  const handlePostToFacebook = async () => {
    setFacebookError("");

    // No page saved on this promotion 
    if (!promo.facebookPageId) {
      setLoadingFacebookPages(true);
      try {
        const clientId = project?.clientId || project?.clientIds?.[0] || null;
        if (!clientId) {
          setFacebookError("This promotion's project has no client to load Facebook pages from.");
          return;
        }
        const accounts = await facebookAPI.listAccounts(clientId);
        const pages = (accounts || []).flatMap((a) => a.pages || []);
        setFacebookPages(pages);

        if (pages.length === 1) {
          // Only one Page connected — post to it directly.
          await publishToFacebook();
          return;
        }

        if (pages.length > 1) {
          // More than one Page connected — let the user pick which one.
          setSelectedFacebookPageId("");
          setShowFacebookPagePicker(true);
          return;
        }

        // No Facebook Page connected for this client
        await startFacebookConnect(clientId);
      } catch (e) {
        setFacebookError(e.message || "Failed to load Facebook pages");
      } finally {
        setLoadingFacebookPages(false);
      }
      return;
    }

    await publishToFacebook();
  };

  // Kicks off the existing Facebook OAuth connect flow, carrying this
  // promotion's id through the signed OAuth state so the callback can send
  // the user straight back here once a Page is connected.
  const startFacebookConnect = async (clientId) => {
    setFacebookError("");
    try {
      const { authorizeUrl } = await facebookAPI.getConnectUrl(clientId, promo.id);
      window.location.href = authorizeUrl; // full redirect to Facebook's own consent screen
    } catch (e) {
      setFacebookError(e.message || "Could not start connecting Facebook");
    }
  };

  // Actually calls the publish endpoint.
  const publishToFacebook = async () => {
    setFacebookError("");
    setFacebookPosting(true);
    try {
      await facebookAPI.publishPromotion(promo.id);
      await loadPromotions(null);
      successAlert("Posted to Facebook!", `"${promo.title}" has been published.`);
    } catch (e) {
      setFacebookError(e.message || "Failed to post to Facebook");
    } finally {
      setFacebookPosting(false);
    }
  };

  // Saves the selected Facebook Page and immediately publishes without overwriting existing promotion data.
  const handleConfirmFacebookPageAndPost = async () => {
    if (!selectedFacebookPageId) {
      setFacebookError("Please select a page first.");
      return;
    }
    setFacebookError("");
    setFacebookPosting(true);
    try {
      await updatePromotion(promo.id, {
        title: promo.title,
        type: promo.type,
        scheduledDate: promo.scheduledDate,
        status: promo.status,
        description: promo.description,
        subjectLine: promo.subjectLine,
        contactList: promo.contactList,
        captions: promo.captions,
        currentVersionId: promo.currentVersionId,
        facebookPageId: selectedFacebookPageId,
      });
      setShowFacebookPagePicker(false);
      await facebookAPI.publishPromotion(promo.id);
      await loadPromotions(null);
      successAlert("Posted to Facebook!", `"${promo.title}" has been published.`);
    } catch (e) {
      setFacebookError(e.message || "Failed to post to Facebook");
    } finally {
      setFacebookPosting(false);
    }
  };

  const handleCancelFacebookPagePicker = () => {
    setShowFacebookPagePicker(false);
    setFacebookError("");
  };

  const handlePostToTwitter = async () => {
    setTwitterError("");
    setLoadingTwitterAccounts(true);
    try {
      const clientId = project?.clientId || project?.clientIds?.[0] || null;
      if (!clientId) {
        setTwitterError("This promotion's project has no client to load X (Twitter) accounts from.");
        return;
      }
      // Always re-check status fresh right before deciding what to do
      const accounts = await twitterAPI.listAccounts(clientId);
      setTwitterAccounts(accounts || []);

      if (!accounts || !accounts.length) {
        // No X account connected for this client yet.
        setTwitterConnectionState("none");
        await startTwitterConnect(clientId);
        return;
      }

      const sole = pickSoleTwitterAccount(accounts);

      if (!sole) {
        // More than one account connected
        setTwitterConnectionState("multiple");
        setSelectedTwitterAccountId(promo.twitterAccountId ? String(promo.twitterAccountId) : "");
        setShowTwitterAccountPicker(true);
        return;
      }

      setTwitterConnectionState(sole.connectionStatus);

      if (sole.connectionStatus !== "connected") {
        // Known-bad connection (expired, revoked, or missing posting
        // permission) 
        await startTwitterConnect(clientId);
        return;
      }

      // Single, valid, connected account — post to it directly.
      await publishToTwitter(sole.id);
    } catch (e) {
      setTwitterError(e.message || "Failed to load X (Twitter) accounts");
    } finally {
      setLoadingTwitterAccounts(false);
    }
  };

  // Kicks off the Twitter/X OAuth connect flow, carrying this promotion's id
  // through the signed OAuth state so the callback can send the user
  // straight back here once the account is connected.
  const startTwitterConnect = async (clientId) => {
    setTwitterError("");
    try {
      const { authorizeUrl } = await twitterAPI.getConnectUrl(clientId, promo.id);
      window.location.href = authorizeUrl; // full redirect to X's own consent screen
    } catch (e) {
      setTwitterError(e.message || "Could not start connecting X (Twitter)");
    }
  };

  // Error codes from POST /api/twitter/promotions/:id/publish (see
  // lib/twitterPublish.js's classifyTwitterError / resolveAccount) that mean
  // the connection itself is the problem, not the post content — the retry
  // path for these is "reconnect", not "try again".
  const TWITTER_RECONNECT_ERROR_CODES = ["AUTHORIZATION_ERROR", "FORBIDDEN_ACCOUNT"];

  // Actually calls the publish endpoint for the given account.
  const publishToTwitter = async (accountId) => {
    setTwitterError("");
    setTwitterPosting(true);
    try {
      await twitterAPI.publishPromotion(promo.id, accountId);
      setShowTwitterAccountPicker(false);
      await loadPromotions(null);
      setTwitterConnectionState("connected");
      successAlert("Posted to X (Twitter)!", `"${promo.title}" has been published.`);
    } catch (e) {
      setTwitterError(e.message || "Failed to post to X (Twitter)");
      if (TWITTER_RECONNECT_ERROR_CODES.includes(e.code)) {
        // The server already re-validated the connection and rejected it —
        // reflect that in the button immediately instead of waiting for the
        // next status check, and let the error banner offer Reconnect.
        setTwitterConnectionState("needs_reconnect");
      }
    } finally {
      setTwitterPosting(false);
    }
  };

  const handleConfirmTwitterAccountAndPost = async () => {
    if (!selectedTwitterAccountId) {
      setTwitterError("Please select an account first.");
      return;
    }
    const accountId = parseInt(selectedTwitterAccountId, 10);
    const chosen = twitterAccounts.find((a) => a.id === accountId);
    if (chosen && chosen.connectionStatus !== "connected") {
      // Never call the publish endpoint against an account we already know
      // is expired/revoked/under-permissioned — reconnect it instead.
      const clientId = project?.clientId || project?.clientIds?.[0] || null;
      if (!clientId) {
        setTwitterError("This promotion's project has no client to reconnect X (Twitter) for.");
        return;
      }
      await startTwitterConnect(clientId);
      return;
    }
    await publishToTwitter(accountId);
  };

  const handleCancelTwitterAccountPicker = () => {
    setShowTwitterAccountPicker(false);
    setTwitterError("");
  };

  const handleStatusUpdate = async (status) => {
    try {
      await updatePromotionStatus(promo.id, status);

      if (status === "Revision Required") {
   
        if (commentRef.current) {
          commentRef.current.value = "Marked this promotion as needing changes.";
          commentRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
          commentRef.current.focus();
        }
        return;
      }

      // Approve (client) / Send for Approval / Mark Published (admin) — post straight
      // to the Feedback list automatically.
      const autoNote = {
        Approved: "Approved this promotion.",
        "Pending Approval": "Sent this promotion for approval.",
        Published: "Marked this promotion as published.",
      }[status];

      if (autoNote) {
        await createComment(promo.id, autoNote, { silent: true });
        await loadComments(parsedPromotionId);
      }
    } catch (e) {
      alert(e.message);
    }
  };

  const handleSelectVersion = async (versionId) => {
    try {
      await setPromotionVersion(promo.id, versionId);
    } catch (e) {
      alert(e.message);
    }
  };

  // ── Per-slide content (one caption per platform, tied to one image/video/pdf) ──
  const startEditCaption = (version) => {
    setEditingCaptionId(version.id);
    setCaptionDraft(getPlatformCaption(version, activePlatform));
  };

  const cancelEditCaption = () => {
    setEditingCaptionId(null);
    setCaptionDraft("");
  };

  const saveCaption = async (versionId) => {
    setSavingCaption(true);
    try {
      const field = CAPTION_FIELD_BY_PLATFORM[activePlatform];
      const payload = { [field]: captionDraft };
      if (activePlatform === "linkedin") payload.caption = captionDraft; // keep legacy field mirrored
      await updateVersion(versionId, payload);
      cancelEditCaption();
    } catch (e) {
      alert(e.message);
    } finally {
      setSavingCaption(false);
    }
  };

  const deleteCaption = async (version) => {
    if (!(await confirmDelete(`Delete the ${activePlatformLabel} content for this ${version.fileType}?`))) return;
    try {
      const field = CAPTION_FIELD_BY_PLATFORM[activePlatform];
      const payload = { [field]: "" };
      if (activePlatform === "linkedin") payload.caption = "";
      await updateVersion(version.id, payload);
      if (editingCaptionId === version.id) cancelEditCaption();
      successAlert("Content deleted!");
    } catch (e) {
      alert(e.message);
    }
  };

  const handleDeleteVersion = async (versionId) => {
    if (!(await confirmDelete("Delete this creative version?"))) return;
    try {
      await deleteVersion(versionId);
      successAlert("Version deleted!");
    } catch (e) {
      alert(e.message);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    const body = commentRef.current?.value?.trim();
    if (!body) {
      // contentEditable can't use `required`, so just send focus back to it
      commentRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await createComment(promo.id, body);
      if (commentRef.current) commentRef.current.value = "";
      await loadComments(parsedPromotionId);
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditComment = async (id, body) => {
    await updateComment(id, body);
  };

  const handleDeleteComment = async (id) => {
    if (!(await confirmDelete("Delete this comment?"))) return;
    try {
      await deleteComment(id);
      successAlert("Comment deleted!");
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <>
      <PromotionHead promo={promo} project={project} />
      <section className="page-head">
        <div>
          <h1>{promo.title}</h1>
          <p className="muted">{project?.name} · {formatDate(promo.scheduledDate)}</p>
          <div className="meta-line" style={{ marginTop: "10px" }}>
            <TypeBadge type={promo.type} />
            <StatusBadge status={promo.status} />
          </div>
          {emailType && (
            <div className="meta-line" style={{ marginTop: "8px" }}>
              <span className="subjectline">Subject: {promo.subjectLine || "Not set"}</span>
              <span className="contactList">List: {promo.contactList || "Not set"}</span>
            </div>
          )}
          {promo.description && (
            <SplitDescription
              text={promo.description}
              style={{ marginTop: "10px", color: "#374151", fontSize: "14px" }}
            />
          )}
        </div>

        <div className="toolbar">
          <button
            className="btn secondary"
            onClick={() => navigate(campaign ? `/campaigns/${withSlug(campaign.id, campaign.name)}` : `/projects/${withSlug(project?.id, project?.name)}`)}
          >
            <span><FaArrowLeft /></span> {campaign ? "Campaign" : "Project"}
          </button>
          {isAdminRole && (
            <>
              <button className="btn secondary" onClick={() => setModal({ type: "promotion", context: { id: promo.id } })}>
                <Icon name="edit" /> Edit
              </button>
              <button className="btn secondary" onClick={() => setShareOpen(true)}>
                <Icon name="share" /> Share
              </button>
            </>
          )}
        </div>
      </section>

      <section className="detail-layout">
        <div>
          <article className="panel">
            <h2>Promotion Preview</h2>
            <div className="options-container">
              {versions.length > 0 && (
                <div className="option-strip" aria-label="Creative options">
                  {[...versions].reverse().map((v) => (
                    <button
                      key={v.id}
                      className={`option-chip ${v.id === promo.currentVersionId ? "active" : ""}`}
                      onClick={() => handleSelectVersion(v.id)}
                      type="button"
                    >
                      Option {v.version}
                      {/* <span>{v.fileType === "html" ? "HTML Version" : v.fileName}</span> */}
                    </button>
                  ))}
                </div>
              )}
     
              {isAdminRole && (
                <div className="upload-btn-wrapper">
                  <button className="btn secondary" onClick={() => setModal({ type: "version" })}>
                    <Icon name="upload" /> Upload
                  </button>

                </div>
              )}
            </div>

            {/* Sidebar + main view — Gmail-style chrome for email campaigns, LinkedIn-style for social */}
            <div className={`promo-preview${emailType ? " email-preview" : ""}`}>
              {emailType ? (
                <div className="sidebar-view mail-sidebar">
                  <div className="mail-brand">
                    <span className="mail-hamburger"><Icon name="menu" /></span>
                    <span className="mail-wordmark">Mail</span>
                  </div>
                  <button type="button" className="mail-compose-btn" tabIndex={-1}>
                    <FiEdit2 /> Compose
                  </button>
                  <nav className="mail-nav">
                    <div className="mail-nav-item active"><FiInbox /> <span>Inbox</span> <span className="mail-nav-count">1</span></div>
                    <div className="mail-nav-item"><FiStar /> <span>Starred</span></div>
                    <div className="mail-nav-item"><FiClock /> <span>Snoozed</span></div>
                    <div className="mail-nav-item"><FiSend /> <span>Sent</span></div>
                    <div className="mail-nav-item"><FiFileText /> <span>Drafts</span></div>
                    <div className="mail-nav-item"><FiShoppingBag /> <span>Purchases</span></div>
                    <div className="mail-nav-item"><FiTag /> <span>Bills</span></div>
                    <div className="mail-nav-item"><FiChevronDown /> <span>More</span></div>
                  </nav>
                  <div className="mail-labels-row">
                    <span>Labels</span>
                    <span className="mail-labels-add"><Icon name="plus" /></span>
                  </div>
                </div>
              ) : (
                <div className="sidebar-view">
                  <div className="info-card">
                    <div className="company-logo">
                      <img src={companyLogoSrc} alt={companyName} />
                    </div>
                    <div className="company-name">
                      <h2>{companyName}</h2>
                    </div>
                    <div className="followers">
                      <p>xxx followers</p>
                    </div>
                  </div>
                  {currentVersion && isAdminRole && (
                    <div className="caption-platform-picker">
                      <div className="caption-platform-heading">Captions</div>
                      {CAPTION_PLATFORMS.map((p) => (
                        <button
                          key={p.key}
                          type="button"
                          className={`caption-platform-btn${activePlatform === p.key ? " active" : ""}`}
                          onClick={() => setActivePlatform(p.key)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className={`main-view${emailType ? " mail-main" : ""}`}>
                {emailType ? (
                  <div className="mail-header">
                    <h3 className="mail-subject">
                      {emailSubject}
                      <span className="mail-inbox-tag">Inbox <RxCross2 /></span>
                    </h3>
                    <div className="mail-meta-row">
                      <div className="mail-avatar" style={{ background: `url(${companyLogoSrc}) center/cover, #2d6cdf` }} />
                      <div className="mail-from">
                        <div className="mail-from-line">
                          <strong>{emailSender}</strong>
                          <MdVerified className="mail-verified" title="Verified sender" />
                          <span className="muted">&lt;{emailAddress}&gt;</span>
                        </div>
                        <div className="muted mail-to-me">to me <FiChevronDown size={12} /></div>
                      </div>
                      <div className="mail-header-right">
                        <a className="mail-unsubscribe" href="#" onClick={(e) => e.preventDefault()}>Unsubscribe</a>
                        <span className="mail-date muted" title={formatDateTime(promo.scheduledDate)}>
                          {formatDate(promo.scheduledDate)}{promo.scheduledTime ? ` · ${promo.scheduledTime}` : ""}
                        </span>
                      </div>
                    </div>
                    {promo.previewText && (
                      <div className="mail-preview-text muted" title="Preview text">{promo.previewText}</div>
                    )}
                  </div>
                ) : (
                  <div className="info-card-main">
                    <div className="company-logo">
                      <img src={companyLogoSrc} alt={companyName} />
                    </div>
                    <div className="company-name">
                      <h2>{companyName}</h2>
                      <p className="followers-count">xxx followers</p>
                      <div className="subtext-company-name">
                        <p className="Post-TimeStamp" title={formatDateTime(postTimestampValue)}>
                          {postTimestampLabel}
                        </p>
                        <BsGlobeAmericas />
                      </div>
                    </div>
                  </div>
                )}

                {currentVersion && !emailType && (
                  <div className="preview-caption">
                    {editingCaptionId === currentVersion.id ? (
                      <div style={{ width: "100%" }}>
                        <textarea
                          value={captionDraft}
                          onChange={(e) => setCaptionDraft(e.target.value)}
                          placeholder={`Write the ${activePlatformLabel} content for this ${currentVersion.fileType}...`}
                          style={{ width: "100%", minHeight: 80, whiteSpace: "pre-wrap" }}
                          autoFocus
                        />
                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                          <button className="btn small" onClick={() => saveCaption(currentVersion.id)} disabled={savingCaption}>
                            {savingCaption ? "Saving…" : "Save"}
                          </button>
                          <button className="btn secondary small" onClick={cancelEditCaption}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                        {activeCaptionText ? (
                          <ExpandableText text={activeCaptionText} clampLines={2} style={{ flex: 1 }} />
                        ) : (
                          <p className="muted" style={{ margin: 0, fontSize: 13 }}>No {activePlatformLabel} content added for this {currentVersion.fileType} yet.</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {emailType && emailBody && (
                  <div className="mail-main-content">
                    <EmailBody content={emailBody} />
                  </div>
                )}

                {(!emailType || currentVersion || previewHtml || !emailBody) && (
                  <div className={emailType ? "mail-body" : undefined}>
                    {previewHtml ? (
                      <div className="preview">
                        <iframe title="HTML Preview" style={{ width: "100%", height: "100%" }} sandbox="allow-scripts" srcDoc={previewHtml} />
                      </div>
                    ) : (
                      <CreativePreview version={currentVersion} promoType={promo.type} isEmail={emailType} />
                    )}
                  </div>
                )}

                {emailType && (
                  <div className="mail-actions">
                    <button type="button" className="mail-action-btn" tabIndex={-1}><FiCornerUpLeft /> Reply</button>
                    <button type="button" className="mail-action-btn" tabIndex={-1}><FiCornerUpRight /> Forward</button>
                  </div>
                )}
              </div>
            </div>

            <div className="split-actions">
              {state.session?.role === "client" ? (
                <>
                  <button className="btn" onClick={() => handleStatusUpdate("Approved")}>
                    <Icon name="check" /> Approve
                  </button>
                  <button className="btn danger" onClick={() => handleStatusUpdate("Revision Required")}>
                    <Icon name="edit" /> Needs Changes
                  </button>
                </>
              ) : (
                <>
                  <button className="approval-btn" onClick={() => handleStatusUpdate("Pending Approval")}>
                    Send for Approval
                  </button>
                  <button className="published-btn" onClick={() => handleStatusUpdate("Published")}>
                    <Icon name="check" /> Mark Published
                  </button>
                  {/* Only the posting button for the currently active caption
                      platform is shown  */}
                  {activePlatform === "linkedin" && (
                    <button className="btn secondary" onClick={handlePostToLinkedIn} disabled={linkedInPosting}>
                      <Icon name="share" />{" "}
                      {linkedInPosting
                        ? "Posting…"
                        : promo.linkedInPostStatus === "Posted"
                        ? "Re-post on LinkedIn"
                        : "Post on LinkedIn"}
                    </button>
                  )}
                  {activePlatform === "instagram" && (
                    <button className="btn secondary" onClick={handlePostToInstagram} disabled={instagramPosting}>
                      <FaInstagram />{" "}
                      {instagramPosting
                        ? "Posting…"
                        : promo.instagramPostStatus === "Posted"
                        ? "Re-post on Instagram"
                        : "Post on Instagram"}
                    </button>
                  )}
                  {activePlatform === "facebook" && (
                    <button className="btn secondary" onClick={handlePostToFacebook} disabled={facebookPosting}>
                      <FaFacebook />{" "}
                      {facebookPosting
                        ? "Posting…"
                        : promo.facebookPostStatus === "Posted"
                        ? "Re-post on Facebook"
                        : "Post on Facebook"}
                    </button>
                  )}
                  {activePlatform === "twitter" && (
                    <button
                      className="btn secondary"
                      onClick={handlePostToTwitter}
                      disabled={twitterPosting || loadingTwitterAccounts}
                    >
                      <FaXTwitter />{" "}
                      {twitterPosting
                        ? "Posting…"
                        : loadingTwitterAccounts
                        ? "Checking connection…"
                        : twitterConnectionState === "none"
                        ? "Connect X (Twitter)"
                        : twitterConnectionState === "needs_reconnect" || twitterConnectionState === "insufficient_scope"
                        ? "Reconnect X (Twitter)"
                        : promo.twitterPostStatus === "Posted"
                        ? "Re-post on X (Twitter)"
                        : "Post on X (Twitter)"}
                    </button>
                  )}
                </>
              )}
            </div>

            {showPagePicker && (
              <div className="panel" style={{ marginTop: 10, padding: 12, background: "var(--bg-subtle, #f7f7f8)" }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Pick a LinkedIn page to post to</div>
                {loadingPages ? (
                  <div className="muted">Loading connected pages…</div>
                ) : linkedInPages.length ? (
                  <>
                    <select
                      value={selectedPageUrn}
                      onChange={(e) => setSelectedPageUrn(e.target.value)}
                      style={{ width: "100%", marginBottom: 10 }}
                    >
                      <option value="">— Select a page —</option>
                      {linkedInPages.map((page) => (
                        <option key={page.id} value={page.organizationUrn}>{page.pageName}</option>
                      ))}
                    </select>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="btn"
                        onClick={handleConfirmPageAndPost}
                        disabled={linkedInPosting || !selectedPageUrn}
                      >
                        {linkedInPosting ? "Posting…" : "Confirm & Post"}
                      </button>
                      <button className="btn secondary" onClick={handleCancelPagePicker} disabled={linkedInPosting}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  // Defensive fallback only 
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="muted">No pages available.</span>
                    <button className="btn secondary" onClick={handleCancelPagePicker}>Close</button>
                  </div>
                )}
              </div>
            )}

            {(promo.linkedInPostStatus || linkedInError) && (
              <div style={{ marginTop: 10 }}>
                {promo.linkedInPostStatus && (
                  <span
                    className={`badge ${
                      promo.linkedInPostStatus === "Posted"
                        ? "approved"
                        : promo.linkedInPostStatus === "Failed"
                        ? "revision"
                        : "draft"
                    }`}
                    style={{ marginRight: 8 }}
                  >
                    LinkedIn: {promo.linkedInPostStatus}
                  </span>
                )}
                {linkedInError && (
                  <span className="muted" style={{ color: "var(--danger)" }}>{linkedInError}</span>
                )}
              </div>
            )}

            {showAccountPicker && (
              <div className="panel" style={{ marginTop: 10, padding: 12, background: "var(--bg-subtle, #f7f7f8)" }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Pick an Instagram account to post to</div>
                {loadingIgAccounts ? (
                  <div className="muted">Loading connected accounts…</div>
                ) : instagramAccounts.length ? (
                  <>
                    <select
                      value={selectedInstagramAccountId}
                      onChange={(e) => setSelectedInstagramAccountId(e.target.value)}
                      style={{ width: "100%", marginBottom: 10 }}
                    >
                      <option value="">— Select an account —</option>
                      {instagramAccounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.username ? `@${account.username}` : account.accountName || "Connected account"}
                        </option>
                      ))}
                    </select>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="btn"
                        onClick={handleConfirmAccountAndPost}
                        disabled={instagramPosting || !selectedInstagramAccountId}
                      >
                        {instagramPosting ? "Posting…" : "Confirm & Post"}
                      </button>
                      <button className="btn secondary" onClick={handleCancelAccountPicker} disabled={instagramPosting}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  // Defensive fallback only 
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="muted">No accounts available.</span>
                    <button className="btn secondary" onClick={handleCancelAccountPicker}>Close</button>
                  </div>
                )}
              </div>
            )}

            {(promo.instagramPostStatus || instagramError) && (
              <div style={{ marginTop: 10 }}>
                {promo.instagramPostStatus && (
                  <span
                    className={`badge ${
                      promo.instagramPostStatus === "Posted"
                        ? "approved"
                        : promo.instagramPostStatus === "Failed"
                        ? "revision"
                        : "draft"
                    }`}
                    style={{ marginRight: 8 }}
                  >
                    Instagram: {promo.instagramPostStatus}
                  </span>
                )}
                {instagramError && (
                  <span className="muted" style={{ color: "var(--danger)" }}>{instagramError}</span>
                )}
              </div>
            )}

            {showFacebookPagePicker && (
              <div className="panel" style={{ marginTop: 10, padding: 12, background: "var(--bg-subtle, #f7f7f8)" }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Pick a Facebook Page to post to</div>
                {loadingFacebookPages ? (
                  <div className="muted">Loading connected pages…</div>
                ) : facebookPages.length ? (
                  <>
                    <select
                      value={selectedFacebookPageId}
                      onChange={(e) => setSelectedFacebookPageId(e.target.value)}
                      style={{ width: "100%", marginBottom: 10 }}
                    >
                      <option value="">— Select a page —</option>
                      {facebookPages.map((page) => (
                        <option key={page.id} value={page.pageId}>{page.pageName}</option>
                      ))}
                    </select>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="btn"
                        onClick={handleConfirmFacebookPageAndPost}
                        disabled={facebookPosting || !selectedFacebookPageId}
                      >
                        {facebookPosting ? "Posting…" : "Confirm & Post"}
                      </button>
                      <button className="btn secondary" onClick={handleCancelFacebookPagePicker} disabled={facebookPosting}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  // Defensive fallback only 
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="muted">No pages available.</span>
                    <button className="btn secondary" onClick={handleCancelFacebookPagePicker}>Close</button>
                  </div>
                )}
              </div>
            )}

            {(promo.facebookPostStatus || facebookError) && (
              <div style={{ marginTop: 10 }}>
                {promo.facebookPostStatus && (
                  <span
                    className={`badge ${
                      promo.facebookPostStatus === "Posted"
                        ? "approved"
                        : promo.facebookPostStatus === "Failed"
                        ? "revision"
                        : "draft"
                    }`}
                    style={{ marginRight: 8 }}
                  >
                    Facebook: {promo.facebookPostStatus}
                  </span>
                )}
                {facebookError && (
                  <span className="muted" style={{ color: "var(--danger)" }}>{facebookError}</span>
                )}
              </div>
            )}

            {showTwitterAccountPicker && (
              <div className="panel" style={{ marginTop: 10, padding: 12, background: "var(--bg-subtle, #f7f7f8)" }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Pick an X (Twitter) account to post to</div>
                {loadingTwitterAccounts ? (
                  <div className="muted">Loading connected accounts…</div>
                ) : twitterAccounts.length ? (
                  <>
                    <select
                      value={selectedTwitterAccountId}
                      onChange={(e) => setSelectedTwitterAccountId(e.target.value)}
                      style={{ width: "100%", marginBottom: 10 }}
                    >
                      <option value="">— Select an account —</option>
                      {twitterAccounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.username ? `@${account.username}` : account.name || "Connected account"}
                          {account.connectionStatus !== "connected" ? " — needs reconnecting" : ""}
                        </option>
                      ))}
                    </select>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="btn"
                        onClick={handleConfirmTwitterAccountAndPost}
                        disabled={twitterPosting || !selectedTwitterAccountId}
                      >
                        {twitterPosting
                          ? "Posting…"
                          : twitterAccounts.find((a) => String(a.id) === selectedTwitterAccountId)?.connectionStatus &&
                            twitterAccounts.find((a) => String(a.id) === selectedTwitterAccountId)?.connectionStatus !== "connected"
                          ? "Reconnect X (Twitter)"
                          : "Confirm & Post"}
                      </button>
                      <button className="btn secondary" onClick={handleCancelTwitterAccountPicker} disabled={twitterPosting}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  // Defensive fallback only 
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="muted">No accounts available.</span>
                    <button className="btn secondary" onClick={handleCancelTwitterAccountPicker}>Close</button>
                  </div>
                )}
              </div>
            )}

            {(promo.twitterPostStatus || twitterError) && (
              <div style={{ marginTop: 10 }}>
                {promo.twitterPostStatus && (
                  <span
                    className={`badge ${
                      promo.twitterPostStatus === "Posted"
                        ? "approved"
                        : promo.twitterPostStatus === "Failed"
                        ? "revision"
                        : "draft"
                    }`}
                    style={{ marginRight: 8 }}
                  >
                    X (Twitter): {promo.twitterPostStatus}
                  </span>
                )}
                {twitterError && (
                  <>
                    <span className="muted" style={{ color: "var(--danger)" }}>{twitterError}</span>
                    {(twitterConnectionState === "needs_reconnect" || twitterConnectionState === "insufficient_scope") && (
                      <button
                        className="btn secondary"
                        style={{ marginLeft: 8, padding: "2px 10px" }}
                        onClick={handlePostToTwitter}
                        disabled={twitterPosting || loadingTwitterAccounts}
                      >
                        Reconnect X (Twitter)
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </article>

          <article className="panel" style={{ marginTop: "18px" }}>
            <h2>Creative Options</h2>
            {versions.length
              ? versions.map((v) => (
                <div key={v.id} className="version-item">
                  <div className="version-item-head">
                    <div className="version-item-meta">
                      <strong>Option {v.version} · {v.label}</strong>
                      <div className="muted">{v.uploadedBy} · {formatDateTime(v.uploadedAt)}
                      </div>
                      {v.notes && <div className="muted" style={{ whiteSpace: "pre-wrap" }}>{v.notes}</div>}
                    </div>
                    <div className="toolbar version-item-actions">
                      {/* <button className="btn secondary small" onClick={() => handleViewVersion(v)}>View</button> */}
                      {isAdminRole && (
                        <>
                          <button className="btn secondary small" onClick={() => handleEditVersion(v.id)}>Edit</button>
                          <button className="btn danger small" onClick={() => handleDeleteVersion(v.id)}>Delete</button>
                        </>
                      )}
                    </div>
                  </div>

                  {editingCaptionId === v.id ? (
                    <div style={{ marginTop: 8 }}>
                      <textarea
                        value={captionDraft}
                        onChange={(e) => setCaptionDraft(e.target.value)}
                        placeholder={`Write the ${activePlatformLabel} content for this ${v.fileType}...`}
                        style={{ width: "100%", minHeight: 70, whiteSpace: "pre-wrap" }}
                        autoFocus
                      />
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        <button className="btn small" onClick={() => saveCaption(v.id)} disabled={savingCaption}>
                          {savingCaption ? "Saving…" : "Save"}
                        </button>
                        <button className="btn secondary small" onClick={cancelEditCaption}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div className="version-item-caption">
                      {getPlatformCaption(v, activePlatform)
                        ? <ClampedText text={getPlatformCaption(v, activePlatform)} lines={3} style={{ fontSize: 13, color: "#374151" }} />
                        : <span className="muted" style={{ fontSize: 12 }}>No {activePlatformLabel} content for this {v.fileType} yet.</span>}

                    </div>
                  )}
                </div>
              ))
              : <div className="empty">No versions uploaded yet.</div>}
          </article>
        </div>

        <div className="detail-aside">

          <aside className="panel">
            <h2>Feedback</h2>
            <div id="comments">
              {comments.length
                ? comments.map((c) => (
                  <CommentItem
                    key={c.id}
                    comment={c}
                    session={state.session}
                    onEdit={handleEditComment}
                    onDelete={handleDeleteComment}
                  />
                ))
                : <div className="empty">No comments yet.</div>}
            </div>
            <form onSubmit={handleAddComment} style={{ marginTop: "14px" }}>
              {/* Not a <label>: clicking inside a label moves focus to its first
                  focusable child (the Bold button), so typed text was lost.
                  Not ".field" either: its global `.field span { font-weight: 600 }`
                  makes Chrome treat the text as already bold, so Bold did nothing. */}
              <div className="comment-field">
                <span id="comment-editor-label" className="comment-field-label">Comment</span>
                <RichCommentEditor ref={commentRef} placeholder="Add feedback or context" labelledBy="comment-editor-label" />
              </div>
              <button className="btn" type="submit" style={{ marginTop: "12px" }} disabled={submitting}>
                <Icon name="plus" /> {submitting ? "Posting…" : "Add Comment"}
              </button>
            </form>
          </aside>
        </div>
      </section>

      {modal && (
        <Modal
          type={modal.type}
          context={{ ...modal.context, promotionId: promo.id, projectId: promo.projectId }}
          onClose={() => {
            setModal(null);
            loadVersions(parsedPromotionId);
          }}
        />
      )}

      {shareOpen && (
        <SharePromotionModal promotion={promo} onClose={() => setShareOpen(false)} />
      )}

      {showHtmlEditor && (
        <div className="modal-backdrop">
          <div className="modal" style={{ width: "800px", maxWidth: "100%" }}>
            <div className="modal-head">
              <h2>HTML Editor</h2>
              <button onClick={() => setShowHtmlEditor(false)}><RxCross2 /></button>
            </div>
            <div className="modal-body">
              <textarea
                style={{ width: "100%", height: "250px" }}
                placeholder="Paste your HTML here..."
                value={htmlCode}
                onChange={(e) => setHtmlCode(e.target.value)}
              />
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={() => { setPreviewHtml(htmlCode); setShowHtmlEditor(false); }}>
                Preview
              </button>
              <button
                className="btn secondary"
                onClick={async () => {
                  if (!htmlCode.trim()) { alert("Please paste some HTML before saving."); return; }
                  try {
                    const payload = { promotionId: promo.id, label: "HTML Version", notes: "HTML creative", htmlCode };
                    if (editingVersionId) {
                      await versionsAPI.updateHtml(editingVersionId, payload);
                    } else {
                      await versionsAPI.uploadHtml(payload);
                    }
                    setShowHtmlEditor(false);
                    setHtmlCode("");
                    setPreviewHtml("");
                    setEditingVersionId(null);
                    await loadVersions(parsedPromotionId);
                  } catch (err) {
                    alert("Failed to save: " + err.message);
                  }
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}