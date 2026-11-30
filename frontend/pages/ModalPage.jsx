/**
 * ModalPage.jsx
 *
 * A dedicated "page" that renders a Modal overlay on top of a blank layout.
 * Accessible via its own URL, e.g.:
 *   /modal/promotion/new
 *   /modal/promotion/edit/:id
 *   /modal/project/new
 *   /modal/project/edit/:id
 *   /modal/client/new
 *   /modal/client/edit/:id
 *   /modal/type/new
 *   /modal/type/edit/:id
 *   /modal/version/new?promotionId=xxx
 *
 * On close (Cancel or Save), it navigates back to the previous page.
 */
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import Modal from "../components/Modal";

export default function ModalPage() {
  const { modalType, action, id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Build context from URL params
  const context = {};
  if (action === "edit" && id) {
    context.id = id;
  }
  // Support ?projectId=xxx and ?promotionId=xxx from query string
  const projectId = searchParams.get("projectId");
  const promotionId = searchParams.get("promotionId");
  if (projectId) context.projectId = projectId;
  if (promotionId) context.promotionId = promotionId;

  const handleClose = () => {
    // Go back to previous page, or fall back to "/"
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  if (!modalType) return null;

  return (
    <Modal
      type={modalType}
      context={context}
      onClose={handleClose}
    />
  );
}
