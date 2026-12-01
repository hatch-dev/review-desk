// SEO Documents — restored from the live build (Oct 27).
// Route: /seo/clients/:clientId/projects/:projectId/documents
// Store and manage SEO reports, audits and strategy documents per SEO project.
import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa6";
import { useApp } from "../context/AppContext";
import { useDocumentHead } from "../hooks/useDocumentHead";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { seoClientsAPI } from "../api/seoClientsApi";
import { seoDocumentsAPI } from "../api/seoDocumentsApi";
import { errorAlert, successAlert, confirmDelete } from "../utils/alerts";
import { formatDate, idFromParam } from "../utils/helpers";
import "../styles/seoDocuments.css";

const DOCUMENT_TYPES = [
  "Technical SEO Audit",
  "Keyword Report",
  "Content Audit",
  "Backlink Report",
  "Monthly SEO Report",
  "SEO Strategy",
  "Other",
];

const DOCUMENT_STATUSES = [
  { value: "draft", label: "Draft", badgeClass: "draft" },
  { value: "pending", label: "Pending Review", badgeClass: "pending" },
  { value: "approved", label: "Approved", badgeClass: "approved" },
  { value: "published", label: "Published", badgeClass: "published" },
  { value: "archived", label: "Archived", badgeClass: "unassigned" },
];

const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".doc", ".xlsx", ".xls", ".csv"];
const FILE_ACCEPT = [
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
].join(",");

// Matches the backend limit deployed on 2026-11-30 (DEF-009,
// backend/lib/seoDocumentFiles.js → DOCUMENT_MAX_MB = 50). The Oct 27 live
// build still checked 20 MB in the browser.
const MAX_UPLOAD_MB = 50;

// File types the browser can show inline; everything else is downloaded.
const PREVIEWABLE_EXTENSIONS = ["pdf", "csv"];

function StatusBadge({ value }) {
  const status = DOCUMENT_STATUSES.find((s) => s.value === value);
  if (!status) return <span className="muted">—</span>;
  return <span className={`badge ${status.badgeClass}`}>{status.label}</span>;
}

function infoAlert(title, text = "") {
  if (window.Swal) {
    window.Swal.fire({ icon: "info", title, text, confirmButtonColor: "#1155CC" });
  } else {
    window.alert(`${title}${text ? `\n${text}` : ""}`);
  }
}

// Returns an error message for an invalid file, or "" when it can be uploaded.
function validateFile(file) {
  if (!file) return "Please choose a file to upload.";
  const ext = "." + (file.name.split(".").pop() || "").toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return `"${file.name}" is not a supported file type — only PDF, DOCX, DOC, XLSX, XLS, and CSV files can be uploaded.`;
  }
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    const sizeMb = (file.size / 1048576).toFixed(1);
    return `"${file.name}" is ${sizeMb} MB — document uploads are limited to ${MAX_UPLOAD_MB} MB.`;
  }
  return "";
}

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName || "document";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function UploadDocumentModal({ onClose, clientId, projectId, onUploaded }) {
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState("");
  const [formError, setFormError] = useState("");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onFileChange = (e) => {
    const picked = e.target.files?.[0] || null;
    if (!picked) {
      setFile(null);
      setFileError("");
      return;
    }
    const problem = validateFile(picked);
    if (problem) {
      setFileError(problem);
      setFile(null);
      e.target.value = "";
      return;
    }
    setFileError("");
    setFile(picked);
  };

  const onSubmit = (e) => {
    e.preventDefault();
    setFormError("");
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Document name is required.");
      return;
    }
    if (!type) {
      setFormError("Please select a document type.");
      return;
    }
    if (!file) {
      setFormError("Please choose a file to upload.");
      return;
    }
    const problem = validateFile(file);
    if (problem) {
      setFormError(problem);
      return;
    }
    setUploading(true);
    seoDocumentsAPI
      .upload(projectId, clientId, { name: trimmedName, type, description: description.trim(), file })
      .then((doc) => {
        onUploaded(doc);
        onClose();
        successAlert("Document uploaded!", `"${doc.name}" has been added to this project.`);
      })
      .catch((err) => setFormError(err.message || "Upload failed. Please try again."))
      .finally(() => setUploading(false));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={onSubmit}>
        <div className="modal-head">
          <h2>
            <Icon name="upload" /> Upload Document
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="form-grid">
          <label className="field wide">
            <span>Document Name</span>
            <input
              type="text"
              placeholder="e.g. Q3 Technical SEO Audit"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>

          <label className="field wide">
            <span>Document Type</span>
            <select value={type} onChange={(e) => setType(e.target.value)} required>
              <option value="">Select a document type…</option>
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="field wide">
            <span>
              Description{" "}
              <span className="muted" style={{ fontWeight: 400 }}>
                (optional)
              </span>
            </span>
            <textarea
              placeholder="Add any notes about this document…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label className="field wide">
            <span>
              File{" "}
              <span className="muted" style={{ fontWeight: 400 }}>
                (PDF, DOCX, DOC, XLSX, XLS, CSV — up to {MAX_UPLOAD_MB} MB)
              </span>
            </span>
            <input type="file" accept={FILE_ACCEPT} onChange={onFileChange} />
            {file && !fileError && <small style={{ color: "#16a34a" }}>Selected: {file.name}</small>}
            {fileError && <small style={{ color: "var(--danger)" }}>{fileError}</small>}
          </label>
        </div>

        {formError && (
          <p style={{ color: "var(--danger)", padding: "0 20px 12px", fontSize: 14 }}>{formError}</p>
        )}

        <div className="modal-foot">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={uploading}>
            <Icon name="upload" /> {uploading ? "Uploading…" : "Upload"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function SeoDocumentsPage() {
  const { clientId: clientParam, projectId: projectParam } = useParams();
  const clientId = idFromParam(clientParam);
  const projectId = idFromParam(projectParam);
  const navigate = useNavigate();
  const { getSeoProjectForClient } = useApp();

  const [client, setClient] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [documents, setDocuments] = useState([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showUpload, setShowUpload] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setClient(null);
    setProject(null);
    setDocuments([]);
    Promise.all([
      seoClientsAPI.getOne(clientId),
      getSeoProjectForClient(clientId, projectId),
      seoDocumentsAPI.list(projectId, clientId),
    ])
      .then(([clientRow, projectRow, docs]) => {
        if (cancelled) return;
        setClient(clientRow);
        setProject(projectRow);
        setDocuments(Array.isArray(docs) ? docs : []);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Same dependencies as the live page (re-load when the ids change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, projectId]);

  useDocumentHead(
    project ? `${project.name} — Documents` : "Documents",
    project && client ? `SEO documents for ${project.name} (${client.name}).` : undefined
  );

  const basePath = `/seo/clients/${clientId}/projects/${projectId}`;

  const filteredDocuments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (typeFilter && doc.type !== typeFilter) return false;
      if (statusFilter && doc.status !== statusFilter) return false;
      if (term && !doc.name.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [documents, search, typeFilter, statusFilter]);

  const addUploaded = (doc) => setDocuments((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);

  const downloadDocument = async (doc) => {
    try {
      const blob = await seoDocumentsAPI.fetchFile(projectId, clientId, doc.id, "attachment");
      saveBlob(blob, doc.fileName);
    } catch (err) {
      errorAlert("Couldn't download document", err.message);
    }
  };

  const viewDocument = async (doc) => {
    const ext = (doc.fileExtension || "").toLowerCase();
    if (!PREVIEWABLE_EXTENSIONS.includes(ext)) {
      infoAlert(
        "Preview not available",
        `${ext.toUpperCase()} files can't be previewed in the browser, so "${doc.fileName}" will be downloaded instead.`
      );
      return downloadDocument(doc);
    }
    // Open the tab synchronously (inside the click) so pop-up blockers allow it.
    const previewWindow = window.open("", "_blank");
    try {
      const blob = await seoDocumentsAPI.fetchFile(projectId, clientId, doc.id, "inline");
      const viewable = ext === "csv" ? new Blob([blob], { type: "text/plain;charset=utf-8" }) : blob;
      const url = URL.createObjectURL(viewable);
      if (previewWindow) previewWindow.location.href = url;
      else window.open(url, "_blank");
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      if (previewWindow) previewWindow.close();
      errorAlert("Couldn't open document", err.message);
    }
  };

  const deleteDocument = async (doc) => {
    if (!(await confirmDelete(`Delete document "${doc.name}"? The file will be permanently removed.`))) return;
    try {
      await seoDocumentsAPI.remove(projectId, clientId, doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      successAlert("Document deleted!", `"${doc.name}" has been removed.`);
    } catch (err) {
      errorAlert("Couldn't delete document", err.message);
    }
  };

  const hasFilters = Boolean(search || typeFilter || statusFilter);
  const clearFilters = () => {
    setSearch("");
    setTypeFilter("");
    setStatusFilter("");
  };

  if (loading) return <div className="empty">Loading project…</div>;
  if (loadError) return <div className="empty" style={{ color: "var(--danger)" }}>{loadError}</div>;
  if (!client) return <div className="empty">Client not found.</div>;
  if (!project) return <div className="empty">Project not found for this client.</div>;

  const columns = [
    {
      key: "name",
      header: "Document Name",
      render: (doc) => (
        <span className="documents-name-cell">
          <Icon name="file" /> {doc.name}
        </span>
      ),
    },
    {
      key: "type",
      header: "Document Type",
      render: (doc) => <span className="badge type">{doc.type}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (doc) => <StatusBadge value={doc.status} />,
    },
    {
      key: "createdAt",
      header: "Created Date",
      render: (doc) => formatDate(doc.createdAt),
    },
    {
      key: "updatedAt",
      header: "Updated Date",
      render: (doc) => formatDate(doc.updatedAt),
    },
    {
      key: "actions",
      header: "Actions",
      render: (doc) => (
        <RowActionsMenu
          previewLabel="View"
          onPreview={() => viewDocument(doc)}
          extraItems={[{ key: "download", label: "Download", icon: "download", onClick: () => downloadDocument(doc) }]}
          onDelete={() => deleteDocument(doc)}
        />
      ),
    },
  ];

  return (
    <>
      <section className="page-head">
        <div>
          <button type="button" className="link-action" onClick={() => navigate(basePath)} style={{ marginBottom: 8 }}>
            <span style={{ marginRight: 4 }}>
              <FaArrowLeft />
            </span>{" "}
            Back to {project.name}
          </button>
          <p className="muted">
            Client: <strong>{client.name}</strong>
            {" · "}
            Project: <strong>{project.name}</strong>
          </p>
        </div>
      </section>

      <div className="documents-head">
        <div>
          <h1>Documents</h1>
          <p className="muted">Store and manage SEO reports, audits, and strategy documents for this project.</p>
        </div>
        <div className="toolbar">
          <button type="button" className="btn" onClick={() => setShowUpload(true)}>
            <Icon name="upload" /> Upload Document
          </button>
        </div>
      </div>

      <div className="documents-filters">
        <div className="documents-search">
          <Icon name="search" />
          <input
            type="text"
            placeholder="Search documents…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search documents"
          />
        </div>
        <select
          className="select-inline"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by document type"
        >
          <option value="">All document types</option>
          {DOCUMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          className="select-inline"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {DOCUMENT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        {hasFilters && (
          <button type="button" className="link-action" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>

      {documents.length === 0 ? (
        <article className="panel documents-empty-state">
          <div className="documents-empty-icon">
            <Icon name="file" />
          </div>
          <h3>No documents yet</h3>
          <p className="muted">
            Upload technical audits, keyword reports, and other SEO documents to keep them organized in one place.
          </p>
          <button type="button" className="btn" onClick={() => setShowUpload(true)}>
            <Icon name="upload" /> Upload Document
          </button>
        </article>
      ) : (
        <DataTable
          columns={columns}
          data={filteredDocuments}
          itemLabel="documents"
          pageSize={10}
          hideViewToggle
          emptyMessage="No documents match these filters."
        />
      )}

      {showUpload && (
        <UploadDocumentModal
          onClose={() => setShowUpload(false)}
          clientId={clientId}
          projectId={projectId}
          onUploaded={addUploaded}
        />
      )}
    </>
  );
}
