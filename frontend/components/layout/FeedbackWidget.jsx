import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import { useSelectors } from "../../hooks/useSelectors";
import { formatDateTime, withSlug } from "../../utils/helpers";
import { commentToPlainText } from "../../utils/richComment";
import { IoClose, IoChatbubblesOutline } from "react-icons/io5";

export function FeedbackWidget() {
  const [open, setOpen] = useState(false);
  const { state } = useApp();
  const { getProjectPromotions } = useSelectors();
  const navigate = useNavigate();

  // Widget only makes sense once someone is logged in (dashboard/app pages).
  if (!state.session) return null;

  const notifications = state.notifications || [];
  const feedbackUnread = notifications.filter((n) => !n.isRead && n.type === "comment_added").length;

  const promotions = getProjectPromotions(null);
  const feedback = state.comments
    .filter((c) => promotions.some((p) => p.id === c.promotionId))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const handleItemClick = (comment) => {
    const promo = state.promotions.find((p) => p.id === comment.promotionId);
    if (!promo) return;
    setOpen(false);
    navigate(`/promotions/${withSlug(promo.id, promo.title)}`);
  };

  return (
    <>
      {open && (
        <div className="feedback-popup">
          <div className="feedback-popup-head">
            <strong>Recent Feedback</strong>
            <button className="feedback-popup-close" onClick={() => setOpen(false)} aria-label="Close">
              <IoClose />
            </button>
          </div>
          <p className="muted feedback-subtitle">Latest feedback from projects and campaigns.</p>
          <div className="feedback-popup-body">
            {feedback.length ? (
              feedback.map((comment) => {
                const promo = state.promotions.find((p) => p.id === comment.promotionId);
                if (!promo) return null;
                return (
                  <div
                    key={comment.id}
                    className="activity-item feedback-popup-item"
                    onClick={() => handleItemClick(comment)}
                  >
                    <strong>{comment.author} on {promo.title}</strong>
                    <div className="muted comment-preview">{commentToPlainText(comment.body)}</div>
                    <small className="muted">{formatDateTime(comment.createdAt)}</small>
                  </div>
                );
              })
            ) : (
              <div className="feedback-empty">
                <span className="feedback-empty-icon"><IoChatbubblesOutline size={100} /></span>
                <strong>No feedback yet</strong>
                <span className="muted">Feedback and comments will appear here.</span>
              </div>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        className="feedback-fab"
        onClick={() => setOpen((v) => !v)}
        aria-label="Feedback"
      >
        {open ? <IoClose /> : <IoChatbubblesOutline />}
        {!open && feedbackUnread > 0 && (
          <span className="notif-badge feedback-fab-badge">
            {feedbackUnread > 99 ? "99+" : feedbackUnread}
          </span>
        )}
      </button>
    </>
  );
}