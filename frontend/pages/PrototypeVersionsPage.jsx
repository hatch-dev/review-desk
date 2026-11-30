import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { IoArrowBack, IoPlayCircleOutline, IoChatbubblesOutline, IoTimeOutline } from "react-icons/io5";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { prototypeVersionsAPI, prototypesAPI } from "../services/api";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import PrototypeReview from "./PrototypeReview";
import SharePrototypeModal from "../components/SharePrototypeModal";
import VersionActionsMenu from "../components/prototype/VersionActionsMenu";
import { PrototypeStatusBadge, PrototypeTypeBadge, openPrototype } from "../components/prototype/PrototypeCard";
import { confirmDelete, successAlert, promptInput } from "../utils/alerts";
import { formatDate, formatRelativeTime, idFromParam } from "../utils/helpers";

// Small, non-interactive preview of a version's actual content 
function VersionThumb({ v }) {
  if (v.type === "IMAGE" && v.fileUrl) {
    return <img src={v.fileUrl} alt={v.versionLabel || "Version"} loading="lazy" />;
  }
  if (v.type === "PDF" && v.fileUrl) {
    return (
      <div className="thumb-frame">
        <iframe src={v.fileUrl} title={v.versionLabel || "Version"} tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  if (v.type === "URL" && v.externalUrl) {
    return (
      <div className="thumb-frame">
        <iframe src={v.externalUrl} title={v.versionLabel || "Version"} tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  if (v.type === "HTML" && v.htmlCode) {
    return (
      <div className="thumb-frame">
        <iframe srcDoc={v.htmlCode} title={v.versionLabel || "Version"} tabIndex={-1} loading="lazy" />
      </div>
    );
  }
  return (
    <div className="thumb-placeholder">
      <Icon name="prototype" />
    </div>
  );
}

//  version card
function VersionCard({ v, isCurrent, onAddRevision, onRename, onShare, onDelete, onReview }) {
  return (
    <div className="proto-card">
      <div className="proto-card-thumb" onClick={() => openPrototype(v)}>
        <VersionThumb v={v} />

        <div className="proto-card-badges">
          <PrototypeTypeBadge type={v.type} />
          {isCurrent && <span className="badge approved">Current</span>}
        </div>

        <div className="proto-card-thumb-overlay">
          <button
            type="button"
            className="btn proto-live-btn"
            onClick={(e) => { e.stopPropagation(); openPrototype(v); }}
          >
            <IoPlayCircleOutline size={16} /> Live Preview
          </button>
        </div>
      </div>

      <div className="proto-card-body">
        <div className="proto-card-title-row">
          <span className="proto-card-title">
            {v.versionLabel || (isCurrent ? "Current version" : "Version")}
          </span>
          <span className="proto-card-title-actions">
            {v.status && <PrototypeStatusBadge status={v.status} />}
            <VersionActionsMenu
              onAddRevision={onAddRevision}
              onRename={onRename}
              onShare={onShare}
              onDelete={onDelete}
            />
          </span>
        </div>

        <div className="proto-card-project">
          <IoTimeOutline size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
          {v.createdAt ? formatRelativeTime(v.createdAt) : "—"}
        </div>

        <div className="proto-card-footer">
          <span className="proto-card-date">{v.createdAt ? formatDate(v.createdAt) : ""}</span>
        </div>

        <div className="proto-card-btn-row">
          <button type="button" className="btn proto-live-btn-full" onClick={() => openPrototype(v)}>
            <IoPlayCircleOutline size={16} /> Live Preview
          </button>
          {onReview && (
            <button type="button" className="btn secondary proto-review-btn-full" onClick={onReview}>
              <IoChatbubblesOutline size={16} /> Review
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PrototypeVersionsPage() {
  const { prototypeId: prototypeIdParam } = useParams();
  const prototypeId = idFromParam(prototypeIdParam);
  const navigate = useNavigate();

  const { state, loadClients, loadPrototypes, isAdminRole } = useApp();
  const { getPrototype, getClient } = useSelectors();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [sharing, setSharing] = useState(false);

  const isAdmin = isAdminRole(state.session?.role);
  const prototype = getPrototype(prototypeId);

  useEffect(() => {
    Promise.all([loadClients(), loadPrototypes()])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const loadHistory = () => {
    if (!prototypeId) return;
    setHistoryLoading(true);
    prototypeVersionsAPI
      .list(prototypeId)
      .then((data) => setHistory(Array.isArray(data) ? data : []))
      .catch(() => setHistory([]))
      .finally(() => setHistoryLoading(false));
  };

  useEffect(() => {
    loadHistory();
  }, [prototypeId]);

  const handleDeleteHistoryVersion = async (v) => {
    if (!(await confirmDelete(`Delete this version${v.versionLabel ? ` ("${v.versionLabel}")` : ""}? This cannot be undone.`))) return;
    try {
      await prototypeVersionsAPI.remove(prototypeId, v.id);
      successAlert("Version deleted!", "That version has been removed.");
      loadHistory();
    } catch (e) {
      alert(e.message);
    }
  };

  // Deletes the whole prototype (there's no separate "current version" row to
  // delete on its own — it lives on the Prototype itself), then goes back to
  // the list. Used both by the "Delete" item on the current-version card and
  // by the header's Delete button.
  const handleDeletePrototype = async () => {
    if (!(await confirmDelete(`Delete prototype "${prototype.name}"? This will remove it and all of its versions. This cannot be undone.`))) return;
    try {
      await prototypesAPI.remove(prototypeId);
      successAlert("Prototype deleted!", "It has been removed.");
      navigate("/prototype");
    } catch (e) {
      alert(e.message);
    }
  };

  // Rename the CURRENT version's label — lives on the prototype itself
  // (Prototype.currentVersionLabel), kept separate from historical version
  // labels so it doesn't interfere with the "add revision" snapshot flow.
  const handleRenameCurrent = async () => {
    const nextLabel = await promptInput("Rename current version", prototype.versionLabel || "", { placeholder: "e.g. Homepage redesign v3" });
    if (!nextLabel) return;
    try {
      await prototypeVersionsAPI.rename(prototypeId, "current", nextLabel);
      successAlert("Renamed!", "The current version's name has been updated.");
      loadPrototypes();
    } catch (e) {
      alert(e.message);
    }
  };

  // Rename a HISTORICAL version's label.
  const handleRenameHistoryVersion = async (v) => {
    const nextLabel = await promptInput("Rename version", v.versionLabel || "", { placeholder: "e.g. Homepage redesign v2" });
    if (!nextLabel) return;
    try {
      await prototypeVersionsAPI.rename(prototypeId, v.id, nextLabel);
      successAlert("Renamed!", "That version's name has been updated.");
      loadHistory();
    } catch (e) {
      alert(e.message);
    }
  };

  if (loading) return <div className="empty">Loading prototype…</div>;
  if (error) return <div className="empty" style={{ color: "var(--danger)" }}>{error}</div>;
  if (!prototype) return <div className="empty">Prototype not found.</div>;

  const clientName = getClient(prototype.clientId)?.name;
  const hasContent = Boolean(prototype.htmlCode || prototype.externalUrl || prototype.fileUrl);
  const allVersions = [
    ...(hasContent ? [{ ...prototype, __current: true }] : [])
  ];

  return (
    <>
      <section className="page-head">
        <div>
          <h1>{prototype.name}</h1>
          <p className="muted">
            {clientName ? `${clientName} — ` : ""}
            {prototype.description || "No description yet."}
          </p>
        </div>

        <div className="proto-versions-head-actions">
          <button type="button" className="btn secondary" onClick={() => navigate("/prototype")}>
            <IoArrowBack size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} /> Back to Prototypes
          </button>
          {isAdmin && (
            <button className="btn" onClick={() => setModal({ type: "prototypeVersion", context: { prototypeId } })}>
              <Icon name="plus" /> Add Version
            </button>
          )}
          {isAdmin && (
            <button className="btn secondary" onClick={() => setSharing(true)}>
              <Icon name="share" /> Share
            </button>
          )}
          {/* {isAdmin && (
            <button className="btn danger" onClick={handleDeletePrototype}>
              <Icon name="trash" /> Delete
            </button>
          )} */}
        </div>
      </section>

      <div className="panel proto-grid-wrap">
        {loading || historyLoading ? (
          <div className="empty">Loading versions…</div>
        ) : allVersions.length ? (
          <div className="proto-grid">
            {allVersions.map((v) => (
              <VersionCard
                key={v.__current ? "current" : v.id}
                v={v}
                isCurrent={Boolean(v.__current)}
                onAddRevision={isAdmin ? () => setModal({ type: "prototypeVersion", context: { prototypeId } }) : undefined}
                onRename={isAdmin ? () => (v.__current ? handleRenameCurrent() : handleRenameHistoryVersion(v)) : undefined}
                onShare={isAdmin ? () => setSharing(true) : undefined}
                onDelete={isAdmin ? () => (v.__current ? handleDeletePrototype() : handleDeleteHistoryVersion(v)) : undefined}
                onReview={v.__current ? () => setReviewing(true) : undefined}
              />
            ))}
          </div>
        ) : (
          <div className="empty">
            No content yet.{isAdmin ? ' Click "Add Version" to add the first one.' : ""}
          </div>
        )}
      </div>

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={() => {
            setModal(null);
            loadClients();
            loadPrototypes();
            loadHistory();
          }}
        />
      )}

      {reviewing && (
        <PrototypeReview prototype={prototype} onClose={() => setReviewing(false)} />
      )}

      {sharing && (
        <SharePrototypeModal prototype={prototype} onClose={() => setSharing(false)} />
      )}
    </>
  );
}