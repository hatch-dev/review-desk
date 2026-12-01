import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useSelectors } from "../hooks/useSelectors";
import { isEmailType, isSocialType, withSlug } from "../utils/helpers";
import Icon from "./Icon";
import ProjectModalFields from "./modals/ProjectModalFields";
import ClientModalFields from "./modals/ClientModalFields";
import TypeModalFields from "./modals/TypeModalFields";
import PromotionModalFields from "./modals/PromotionModalFields";
import VersionModalFields from "./modals/VersionModalFields";
import CampaignModalFields from "./modals/CampaignModalFields";
import PrototypeModalFields from "./modals/PrototypeModalFields";
import PrototypeVersionModalFields from "./modals/PrototypeVersionModalFields";
import SeoProjectModalFields from "./modals/SeoProjectModalFields";
import { successAlert, createdAlert } from "../utils/alerts";
import { superAdminAPI, prototypesAPI } from "../services/api";


const IMAGE_MAX_MB = 10;
const VIDEO_MAX_MB = 30;
const PDF_MAX_MB = 100; 
const OTHER_MAX_MB = 20;
const PROTOTYPE_FILE_MAX_MB = 10;

const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp", ".heic", ".heif", ".tiff", ".tif"];
const VIDEO_EXTS = [".mp4", ".mov", ".webm", ".ogg", ".ogv", ".avi", ".mkv", ".m4v", ".3gp"];

function classifyFileType(name) {
  const ext = "." + (name.split(".").pop() || "").toLowerCase();
  if (ext === ".pdf") return { key: "pdf", label: "PDF", maxMb: PDF_MAX_MB };
  if (VIDEO_EXTS.includes(ext)) return { key: "video", label: "Video", maxMb: VIDEO_MAX_MB };
  if (IMAGE_EXTS.includes(ext)) return { key: "image", label: "Image", maxMb: IMAGE_MAX_MB };
  return { key: "file", label: "File", maxMb: OTHER_MAX_MB };
}

// Returns a friendly error string if any file is over its type's limit, else null.
function findOversizedFile(files) {
  for (const f of files) {
    const { label, maxMb } = classifyFileType(f.name);
    if (f.size > maxMb * 1024 * 1024) {
      const sizeMb = (f.size / (1024 * 1024)).toFixed(1);
      return `"${f.name}" is ${sizeMb} MB — ${label} uploads are limited to ${maxMb} MB.`;
    }
  }
  return null;
}

// Validate supported creative image formats
const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg"];

// Validate image files are JPEG only
function findInvalidImageFile(files) {
  for (const f of files) {
    const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
    if (IMAGE_EXTS.includes(ext) && !ALLOWED_IMAGE_EXTS.includes(ext)) {
      return `"${f.name}" is a ${ext.slice(1).toUpperCase()} image — only JPG or JPEG images are accepted (Instagram requires JPEG for publishing). Please convert it and try again.`;
    }
  }
  return null;
}

export default function Modal({ type, context = {}, onClose }) {
  const {
    state,
    loadTypes, loadClients,
    createProject, updateProject,
    createPromotion, updatePromotion,
    uploadVersions, updateVersion,
    createClient, updateClient,
    createType, updateType,
    createCampaign, updateCampaign,
    loadCampaigns,
    createPrototype, updatePrototype,
    loadProjects,
    createSeoProject, updateSeoProject,
    linkSeoClients,
  } = useApp();
  const { getProject, getProjectCampaigns, getVisibleProjects } = useSelectors();
  const navigate = useNavigate();
  const formRef = useRef(null);
  const mouseDownOnBackdrop = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [adminOptions, setAdminOptions] = useState([]);

  const isEdit = Boolean(context.id) || Boolean(context.editVersion);
  const isSuperAdmin = state.session?.role === "super_admin";
  const titles = {
    project: "Project",
    promotion: "Promotion",
    version: "Creative Options",
    type: "Promotion Type",
    client: "Client",
    campaign: "Campaign",
    prototype: "Prototype",
    prototypeVersion: "Version",
    seoProject: "SEO Project",
  };

  // Load types and clients only if not already loaded
  useEffect(() => {
    if (!state.promotionTypes?.length) loadTypes().catch(() => { });
    if (!state.clients?.length) loadClients().catch(() => { });
    if (type === "promotion" || type === "campaign") {
      const projectId = context.projectId || state.selectedProjectId;
      if (projectId) loadCampaigns(projectId).catch(() => { });
    }
    if (type === "client" && isSuperAdmin) {
      superAdminAPI.listAdmins().then(setAdminOptions).catch(() => { });
    }
    if (type === "project" && isSuperAdmin) {
      superAdminAPI.listAdmins().then(setAdminOptions).catch(() => { });
    }
    if (type === "prototype" && isSuperAdmin) {
      superAdminAPI.listAdmins().then(setAdminOptions).catch(() => { });
    }
  }, []);

  // Escape key closes
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onClose]);

  // ── Pre-fill ───────────────────────────────────────
  useEffect(() => {
    if (!formRef.current) return;
    const form = formRef.current;

    const fill = (name, value) => {
      const el = form.elements[name];
      if (!el) return;
      if (el.tagName === "SELECT" && el.multiple) {
        Array.from(el.options).forEach((o) => { o.selected = value?.includes(o.value); });
      } else {
        el.value = value ?? "";
      }
    };

    const doFill = () => {
      if (!formRef.current) return;

      if (type === "project" && context.id) {
        const p = state.projects.find((x) => x.id === context.id);
        if (!p) return;
        fill("name", p.name);
        fill("description", p.description);
      }

      if (type === "promotion" && context.id) {
        const p = state.promotions.find((x) => x.id === context.id);
        if (!p) return;
        fill("title", p.title);
        fill("type", p.type);
        fill("scheduledDate", p.scheduledDate?.slice(0, 10));
        fill("status", p.status);
        fill("description", p.description);
        fill("campaignId", p.campaignId ?? "");
      }

      if (type === "campaign" && context.id) {
        const c = state.campaigns.find((x) => x.id === context.id);
        if (!c) return;
        fill("name", c.name);
        fill("description", c.description);
        fill("objective", c.objective || "");
        fill("status", c.status);
        fill("startDate", c.startDate?.slice(0, 10));
        fill("endDate", c.endDate?.slice(0, 10));
        fill("budget", c.budget ?? "");
        fill("tags", (c.tags || []).join(", "));
      }

      if (type === "prototype" && context.id) {
        const proto = state.prototypes.find((x) => x.id === context.id);
        if (!proto) return;
        fill("name", proto.name);
        fill("description", proto.description);
      }

      if (type === "client" && context.id) {
        const c = state.clients.find((x) => x.id === context.id);
        if (!c) return;
        fill("name", c.name);
        fill("email", c.email);
        fill("company", c.company);
      }

      if (type === "type" && context.id) {
        const t = state.promotionTypes.find((x) => x.id === context.id);
        if (!t) return;
        fill("name", t.name);
        fill("description", t.description);
      }
    };

    doFill();
    const t1 = setTimeout(doFill, 100);
    const t2 = setTimeout(doFill, 350);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [type, context.id, state.projects, state.promotions, state.clients, state.promotionTypes, state.campaigns, state.prototypes]);

  // ── Submit ──────────────

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    const fd = new FormData(e.currentTarget);

    try {
      if (type === "project") {
        const clientIds = fd.getAll("clientIds").map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x));
        if (!clientIds.length) { setError("Please select at least one client for this project."); setSaving(false); return; }

        const uploadFD = new FormData();
        uploadFD.append("name", fd.get("name").trim());
        clientIds.forEach((id) => uploadFD.append("clientIds", id));
        uploadFD.append("description", fd.get("description")?.trim() || "");
        if (isSuperAdmin) {
          const pickedAdminIds = fd.getAll("adminIds").map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x));
          pickedAdminIds.forEach((id) => uploadFD.append("adminIds", id));
        }
        // Project's own logo — optional. A new file overrides the client's
        // logo for this project only; "removeLogo" clears a previously-set
        // one so the project falls back to the client's logo again.
        const logoFile = fd.get("logo");
        if (logoFile && logoFile.size > 0) uploadFD.append("logo", logoFile);
        if (fd.get("removeLogo") === "true") uploadFD.append("removeLogo", "true");

        const name = uploadFD.get("name");
        if (context.id) {
          await updateProject(context.id, uploadFD, true);
          successAlert("Project updated!", `"${name}" has been updated.`);
        } else {
          await createProject(uploadFD, true);
          successAlert("Project created!", `"${name}" has been added.`);
        }
        onClose();
        return;
      }

      if (type === "client") {
        const uploadFD = new FormData();
        uploadFD.append("name", fd.get("name").trim());
        uploadFD.append("email", fd.get("email").trim().toLowerCase());
        uploadFD.append("password", fd.get("password") || "");
        uploadFD.append("company", fd.get("company")?.trim() || "");
        const logoFile = fd.get("logo");
        if (logoFile && logoFile.size > 0) uploadFD.append("logo", logoFile);
        if (isSuperAdmin) {
          const pickedAdminIds = fd.getAll("adminIds");
          if (pickedAdminIds.length) {
            pickedAdminIds.forEach((id) => uploadFD.append("adminIds", id));
          } else {
            uploadFD.append("adminIds", "");
          }
        }

        if (context.id) {
          await updateClient(context.id, uploadFD, true);
          successAlert("Client updated!", `"${uploadFD.get("name")}" has been updated.`);
        } else {
          const client = await createClient(uploadFD, true);
          // "Add New Client" from the SEO Dashboard: the new client's Type
          // is SEO — establish that immediately by linking it to the SEO
          // Dashboard, same as if it had been picked via "Add Existing
          // Client". It's still a real client and also shows up in the
          // normal Clients dashboard.
          if (context.seoClient && client?.id) {
            await linkSeoClients([client.id]);
          }
          successAlert("Client created!", `"${uploadFD.get("name")}" has been added and a welcome email was sent.`);
        }
        onClose();
        return;
      }

      if (type === "type") {
        const data = {
          name: fd.get("name").trim(),
          description: fd.get("description")?.trim() || "",
        };
        if (context.id) {
          await updateType(context.id, data);
          successAlert("Type updated!", `"${data.name}" has been updated.`);
        } else {
          await createType(data);
          successAlert("Type created!", `"${data.name}" has been added.`);
        }
        onClose();
        return;
      }

      if (type === "promotion") {
        const promoType = fd.get("type");
        const emailPromo = isEmailType(promoType, state.promotionTypes);
        const data = {
          title: fd.get("title").trim(),
          type: promoType,
          scheduledDate: fd.get("scheduledDate"),
          status: fd.get("status"),
          description: fd.get("description")?.trim() || "",
          mainContent: fd.get("mainContent")?.trim() || "",
          subjectLine: emailPromo ? (fd.get("subjectLine")?.trim() || "") : "",
          contactList: emailPromo ? (fd.get("contactList")?.trim() || "") : "",
          // E-mail-only fields (as on live); social promotions never send them.
          ...(emailPromo
            ? {
                previewText: fd.get("previewText")?.trim() || "",
                senderName: fd.get("senderName")?.trim() || "",
                senderEmail: fd.get("senderEmail")?.trim() || "",
                scheduledTime: fd.get("scheduledTime") || "",
              }
            : {}),
          captions: fd.getAll("captions").map((c) => c.trim()).filter(Boolean),
          campaignId: fd.get("campaignId") ? Number(fd.get("campaignId")) : null,
          linkedInPageUrn: fd.get("linkedInPageUrn")?.trim() || null,
        };
        if (emailPromo) {
          if (!data.subjectLine) { setError("Email Subject is required."); setSaving(false); return; }
          if (!context.id && !data.mainContent) { setError("Email Body is required."); setSaving(false); return; }
        }
        // Zip files with their per-platform captions, aligned by row order
        const rawFiles = fd.getAll("files");
        const rawCapsFacebook = fd.getAll("slideCaptionsFacebook");
        const rawCapsInstagram = fd.getAll("slideCaptionsInstagram");
        const rawCapsTwitter = fd.getAll("slideCaptionsTwitter");
        const rawCapsLinkedin = fd.getAll("slideCaptionsLinkedin");
        const filePairs = rawFiles
          .map((f, i) => ({
            file: f,
            captions: {
              facebook: rawCapsFacebook[i] ?? "",
              instagram: rawCapsInstagram[i] ?? "",
              twitter: rawCapsTwitter[i] ?? "",
              linkedin: rawCapsLinkedin[i] ?? "",
            },
          }))
          .filter((p) => p.file.size > 0);
        const files = filePairs.map((p) => p.file);
        const sizeError = files.length ? findOversizedFile(files) : null;
        if (sizeError) { setError(sizeError); setSaving(false); return; }
        const imageTypeError = files.length ? findInvalidImageFile(files) : null;
        if (imageTypeError) { setError(imageTypeError); setSaving(false); return; }

        let promo;
        const wasEdit = Boolean(context.id);
        if (context.id) promo = await updatePromotion(context.id, data);
        else promo = await createPromotion(data);

        if (files.length) {
          const uploadFD = new FormData();
          uploadFD.append("promotionId", promo.id);
          uploadFD.append("label", data.title);
          uploadFD.append("notes", fd.get("notes")?.trim() || "Uploaded with promotion");
          filePairs.forEach((p) => {
            uploadFD.append("files", p.file);
            uploadFD.append("slideCaptionsFacebook", p.captions.facebook);
            uploadFD.append("slideCaptionsInstagram", p.captions.instagram);
            uploadFD.append("slideCaptionsTwitter", p.captions.twitter);
            uploadFD.append("slideCaptionsLinkedin", p.captions.linkedin);
          });
          await uploadVersions(uploadFD);
        }
        if (wasEdit) {
          successAlert("Promotion updated!", `"${data.title}" has been updated.`);
          onClose();
        } else {
          onClose();
          createdAlert(
            "Promotion created!",
            `"${data.title}" has been added.`,
            () => navigate(`/promotions/${withSlug(promo.id, promo.title)}`)
          );
        }
        return;
      }

      if (type === "version") {
        if (context.editVersion) {
          const label = fd.get("label")?.trim() || context.editVersion.label;
          const notes = fd.get("notes")?.trim() || "";
          const isPastedHtml = context.editVersion.fileType === "html" && !context.editVersion.url;
          let payload;
          if (isPastedHtml) {
            // Legacy pasted-HTML version — this single field is raw HTML source, not a social caption
            const caption = fd.get("slideCaptions") ?? "";
            payload = { label, notes, caption, htmlCode: caption };
          } else {
            payload = {
              label,
              notes,
              captionFacebook: fd.get("slideCaptionsFacebook") ?? "",
              captionInstagram: fd.get("slideCaptionsInstagram") ?? "",
              captionTwitter: fd.get("slideCaptionsTwitter") ?? "",
              captionLinkedin: fd.get("slideCaptionsLinkedin") ?? "",
            };
          }
          // If the person picked a replacement file (image/video/pdf), swap
          // it in the same request instead of forcing a whole new promotion.
          const replaceFile = fd.get("replaceFile");
          const hasReplaceFile = replaceFile instanceof File && replaceFile.size > 0;
          if (hasReplaceFile) {
            const sizeError = findOversizedFile([replaceFile]);
            if (sizeError) { setError(sizeError); setSaving(false); return; }
            const imageTypeError = findInvalidImageFile([replaceFile]);
            if (imageTypeError) { setError(imageTypeError); setSaving(false); return; }

            const updateFD = new FormData();
            Object.entries(payload).forEach(([k, v]) => updateFD.append(k, v ?? ""));
            updateFD.append("replaceFile", replaceFile);
            await updateVersion(context.editVersion.id, updateFD, true);
          } else {
            await updateVersion(context.editVersion.id, payload);
          }

          successAlert("Creative option updated!", "Your changes have been saved.");
          onClose();
          return;
        }

        const rawFiles = fd.getAll("files");
        const rawCapsFacebook = fd.getAll("slideCaptionsFacebook");
        const rawCapsInstagram = fd.getAll("slideCaptionsInstagram");
        const rawCapsTwitter = fd.getAll("slideCaptionsTwitter");
        const rawCapsLinkedin = fd.getAll("slideCaptionsLinkedin");
        const filePairs = rawFiles
          .map((f, i) => ({
            file: f,
            captions: {
              facebook: rawCapsFacebook[i] ?? "",
              instagram: rawCapsInstagram[i] ?? "",
              twitter: rawCapsTwitter[i] ?? "",
              linkedin: rawCapsLinkedin[i] ?? "",
            },
          }))
          .filter((p) => p.file.size > 0);
        if (!filePairs.length) { setError("Please select at least one file."); setSaving(false); return; }
        const sizeError = findOversizedFile(filePairs.map((p) => p.file));
        if (sizeError) { setError(sizeError); setSaving(false); return; }
        const imageTypeError = findInvalidImageFile(filePairs.map((p) => p.file));
        if (imageTypeError) { setError(imageTypeError); setSaving(false); return; }
        const uploadFD = new FormData();
        uploadFD.append("promotionId", context.promotionId);
        uploadFD.append("label", fd.get("label")?.trim() || "Creative option");
        uploadFD.append("notes", fd.get("notes")?.trim() || "");
        filePairs.forEach((p) => {
          uploadFD.append("files", p.file);
          uploadFD.append("slideCaptionsFacebook", p.captions.facebook);
          uploadFD.append("slideCaptionsInstagram", p.captions.instagram);
          uploadFD.append("slideCaptionsTwitter", p.captions.twitter);
          uploadFD.append("slideCaptionsLinkedin", p.captions.linkedin);
        });
        await uploadVersions(uploadFD);
        successAlert("Creative option uploaded!", "Your file(s) have been added.");
        onClose();
        return;
      }

      if (type === "campaign") {
        const existingCampaign = context.id ? state.campaigns.find((c) => c.id === context.id) : null;
        const data = {
          projectId: context.projectId || existingCampaign?.projectId || state.selectedProjectId,
          name: fd.get("name").trim(),
          description: fd.get("description")?.trim() || "",
          objective: fd.get("objective") || undefined,
          status: fd.get("status") || "Draft",
          startDate: fd.get("startDate") || "",
          endDate: fd.get("endDate") || "",
          budget: fd.get("budget") || "",
          channels: fd.getAll("channels"),
          tags: fd.get("tags")
            ? fd.get("tags").split(",").map((t) => t.trim()).filter(Boolean)
            : [],
        };
        if (!data.projectId) { setError("No project selected for this campaign."); setSaving(false); return; }
        if (context.id) {
          await updateCampaign(context.id, data);
          successAlert("Campaign updated!", `"${data.name}" has been updated.`);
          onClose();
        } else {
          const campaign = await createCampaign(data);
          onClose();
          createdAlert(
            "Campaign created!",
            `"${data.name}" has been added.`,
            () => navigate(`/campaigns/${withSlug(campaign.id, campaign.name)}`)
          );
        }
        return;
      }

      if (type === "prototype") {
        // Prototype stores client, name, and description only
        const data = {
          name: fd.get("name").trim(),
          description: fd.get("description")?.trim() || "",
        };

        if (context.id) {
          await updatePrototype(context.id, data);
          successAlert("Prototype updated!", `"${data.name}" has been updated.`);
          onClose();
        } else {
          let clientId = fd.get("clientId");

          // "+ Add New Client" was picked — create client here, same as the Clients page
          if (clientId === "__new__") {
            const newClientName = fd.get("newClientName")?.trim();
            const newClientEmail = fd.get("newClientEmail")?.trim();
            const newClientPassword = fd.get("newClientPassword");
            if (!newClientName) { setError("Please enter a name for the new client."); setSaving(false); return; }
            if (!newClientEmail) { setError("Please enter an email for the new client."); setSaving(false); return; }
            if (!newClientPassword) { setError("Please set a password for the new client."); setSaving(false); return; }

            const newClientFD = new FormData();
            newClientFD.append("name", newClientName);
            newClientFD.append("email", newClientEmail.toLowerCase());
            newClientFD.append("password", newClientPassword);
            newClientFD.append("company", fd.get("newClientCompany")?.trim() || "");
            const newClientLogo = fd.get("newClientLogo");
            if (newClientLogo && newClientLogo.size > 0) newClientFD.append("logo", newClientLogo);
            if (isSuperAdmin) {
              const pickedAdminIds = fd.getAll("newClientAdminIds");
              if (pickedAdminIds.length) {
                pickedAdminIds.forEach((id) => newClientFD.append("adminIds", id));
              } else {
                newClientFD.append("adminIds", "");
              }
            }

            const newClient = await createClient(newClientFD, true);
            clientId = newClient.id;
          }

          if (!clientId) { setError("Please select a client for this prototype."); setSaving(false); return; }
          data.clientId = parseInt(clientId, 10);
          // Provides valid defaults before real prototype content exists.
          data.type = "HTML";
          data.status = "Draft";
          data.htmlCode = "";
          await createPrototype(data);
          onClose();
          successAlert("Prototype created!", `"${data.name}" has been added. Now add its first version.`);
        }
        return;
      }

      if (type === "seoProject") {
        const websiteUrl = fd.get("websiteUrl")?.trim() || "";
        const location = fd.get("location")?.trim() || "";
        if (!websiteUrl) { setError("Project Website URL is required."); setSaving(false); return; }
        if (!location) { setError("Location is required."); setSaving(false); return; }

        const data = {
          name: fd.get("name").trim(),
          websiteUrl,
          location,
          status: fd.get("status") || "Active",
        };

        if (context.id) {
          await updateSeoProject(context.id, data);
          successAlert("SEO project updated!", `"${data.name}" has been updated.`);
        } else {
          data.clientId = context.clientId;
          if (!data.clientId) { setError("No client selected for this SEO project."); setSaving(false); return; }
          await createSeoProject(data);
          successAlert("SEO project created!", `"${data.name}" has been added.`);
        }
        onClose();
        return;
      }

      if (type === "prototypeVersion") {
        // Adds version content while preserving prototype details.
        const proto = state.prototypes.find((p) => p.id === context.prototypeId);
        if (!proto) { setError("Prototype not found."); setSaving(false); return; }

        const versionType = fd.get("type") || proto.type || "HTML";
        const data = {
          versionLabel: fd.get("versionLabel")?.trim() || "",
          type: versionType,
          status: proto.status && proto.status !== "Draft" ? proto.status : "InReview",
        };

        if (versionType === "HTML") {
          data.htmlCode = fd.get("htmlCode") || "";
        } else if (versionType === "URL") {
          data.externalUrl = fd.get("externalUrl") || "";
        } else if (versionType === "IMAGE" || versionType === "PDF") {
          let fileUrl = fd.get("fileUrl") || "";
          const contentFile = fd.get("contentFile");
          if (contentFile && contentFile.size > 0) {
            if (contentFile.size > PROTOTYPE_FILE_MAX_MB * 1024 * 1024) {
              setError(`File is too large. Maximum allowed size is ${PROTOTYPE_FILE_MAX_MB} MB.`);
              setSaving(false);
              return;
            }
            const uploadFD = new FormData();
            uploadFD.append("file", contentFile);
            const { url } = await prototypesAPI.uploadImage(uploadFD);
            fileUrl = url;
          }
          data.fileUrl = fileUrl;
        }

        await updatePrototype(proto.id, data);
        onClose();
        successAlert("Version added!", `A new version of "${proto.name}" has been saved.`);
        return;
      }
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  // ── Body ────────────────────────────────────────────────────────────────────
  const renderBody = () => {
    if (type === "project") {
      const p = context.id ? state.projects.find((x) => x.id === context.id) : null;
      const initialClientIds = p ? (p.clientIds?.length ? p.clientIds : (p.clientId ? [p.clientId] : [])) : [];
      const initialAdminIds = p ? (p.adminIds?.length ? p.adminIds : (p.adminId ? [p.adminId] : [])) : [];
      return (
        <ProjectModalFields
          state={state}
          admins={isSuperAdmin ? adminOptions : null}
          initialClientIds={initialClientIds}
          initialAdminIds={initialAdminIds}
          currentLogoUrl={p?.logo || ""}
          currentCompanyLogoUrl={p?.companyLogo || ""}
        />
      );
    }
    if (type === "version") {
      const promo = state.promotions.find((p) => p.id === (context.promotionId || context.id));
      const isSocial = promo ? isSocialType(promo.type, state.promotionTypes) : false;
      return <VersionModalFields isSocial={isSocial} editVersion={context.editVersion} />;
    }
    if (type === "client") {
      const c = context.id ? state.clients.find((x) => x.id === context.id) : null;
      const initialAdminIds = c ? (c.adminIds?.length ? c.adminIds : (c.adminId ? [c.adminId] : [])) : [];
      return (
        <ClientModalFields
          isEdit={isEdit}
          showAdminAssign={isSuperAdmin}
          admins={adminOptions}
          initialAdminIds={initialAdminIds}
          currentLogoUrl={c?.logo || ""}
          seoType={Boolean(context.seoClient)}
        />
      );
    }
    if (type === "type") {
      return <TypeModalFields />;
    }
    if (type === "promotion") {
      const promo = state.promotions.find((p) => p.id === context.id);
      const projectId = promo?.projectId || context.projectId || state.selectedProjectId;
      const project = getProject(projectId);
      return (
        <PromotionModalFields
          promoType={promo?.type}
          project={project}
          clients={state.clients || []}
          promotionTypes={state.promotionTypes || []}
          campaigns={getProjectCampaigns(projectId)}
          initialCampaignId={promo?.campaignId ?? context.campaignId ?? ""}
          initialCaptions={promo?.captions || []}
          initialSubjectLine={promo?.subjectLine || ""}
          initialContactList={promo?.contactList || ""}
          initialMainContent={promo?.mainContent || ""}
          initialPreviewText={promo?.previewText || ""}
          initialSenderName={promo?.senderName || ""}
          initialSenderEmail={promo?.senderEmail || ""}
          initialScheduledTime={promo?.scheduledTime || ""}
          initialLinkedInPageUrn={promo?.linkedInPageUrn || ""}
        />
      );
    }
    if (type === "campaign") {
      const campaign = state.campaigns.find((c) => c.id === context.id);
      return (
        <CampaignModalFields
          initialChannels={campaign?.channels || []}
          initialTags={campaign?.tags || []}
        />
      );
    }
    if (type === "prototype") {
      const proto = context.id ? state.prototypes.find((p) => p.id === context.id) : null;
      return (
        <PrototypeModalFields
          clients={state.clients || []}
          initialClientId={proto?.clientId ?? context.clientId ?? ""}
          initialName={proto?.name || ""}
          initialDescription={proto?.description || ""}
          isEdit={Boolean(context.id)}
          showAdminAssign={isSuperAdmin}
          admins={adminOptions}
        />
      );
    }
    if (type === "prototypeVersion") {
      const proto = state.prototypes.find((p) => p.id === context.prototypeId);
      return <PrototypeVersionModalFields prototype={proto} />;
    }
    if (type === "seoProject") {
      const sp = context.id ? state.seoProjects.find((x) => x.id === context.id) : null;
      return (
        <SeoProjectModalFields
          initialName={sp?.name || ""}
          initialWebsiteUrl={sp?.websiteUrl || ""}
          initialLocation={sp?.location || ""}
          initialStatus={sp?.status || "Active"}
        />
      );
    }
    return null;
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        mouseDownOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && mouseDownOnBackdrop.current) {
          onClose();
        }
        mouseDownOnBackdrop.current = false;
      }}
    >
      <form className="modal" ref={formRef} onSubmit={handleSubmit}>
        <div className="modal-head">
          <h2>{isEdit ? "Edit" : "New"} {titles[type]}</h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="">{renderBody()}</div>
        {error && (
          <p style={{ color: "var(--danger)", padding: "0 24px 12px", fontSize: "14px" }}>{error}</p>
        )}
        <div className="modal-foot">
          <button className="btn secondary" type="button" onClick={onClose}>Cancel</button>
          <button className="btn" type="submit" disabled={saving}>
            <Icon name="check" /> {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}