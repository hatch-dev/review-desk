import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import Icon from "../Icon";
import myImage from "../../assets/review-desk-black.svg";
import { IoIosNotifications } from "react-icons/io";
import { formatDateTime, notificationLabel, withSlug } from "../../utils/helpers";

export function Topbar({ setIsSidebarOpen }) {
  const { state, logout, markNotificationRead, markAllNotificationsRead, toggleNotifications } = useApp();
  const navigate = useNavigate();

  // State for dropdown open/close
  const [open, setOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [prefSaving, setPrefSaving] = useState(false);

  const notificationsEnabled = state.session?.notificationsEnabled !== false;

  const handleToggleNotifications = async (enabled) => {
    if (prefSaving || enabled === notificationsEnabled) return;
    setPrefSaving(true);
    try {
      await toggleNotifications(enabled);
    } catch (e) {
      console.error("Failed to update notification preference:", e);
    } finally {
      setPrefSaving(false);
    }
  };

  // Logout function
  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  // Role label
  const roleLabel = {
    super_admin: "Super Admin",
    admin: "Admin",
    client: "Client",
  }[state.session?.role] || state.session?.role;

  // Dynamic avatar (first letter of name)
  const avatarLabel =
    state.session?.name?.charAt(0)?.toUpperCase() || "U";

  const notifications = state.notifications || [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleNotificationClick = (n) => {
    if (!n.isRead) markNotificationRead(n.id);
    setNotifOpen(false);
    if (n.promotionId) {
      const promo = (state.promotions || []).find((p) => p.id === n.promotionId);
      navigate(`/promotions/${withSlug(n.promotionId, promo?.title)}`);
    }
  };

  return (
    <header className="topbar p-topbar">

      {/* Toggle button (controls sidebar) */}
      <button
        className="p-topbar-toggle"
        onClick={() => setIsSidebarOpen(prev => !prev)}
      >
        <Icon name="menu" />
      </button>

      {/* Logo center */}
      <div
        className="brand-lockup p-topbar-logo"
        onClick={() => navigate("/")}
      >
        <img src={myImage} alt="logo" width="100" height="40" />
      </div>

      {/* User section */}
      <div className="user-meta p-topbar-user">

        {/* Notification section */}

        <div className="notification-tab" onClick={() => { setNotifOpen(!notifOpen); setOpen(false); }}>
          <IoIosNotifications />
          {unreadCount > 0 && (
            <span className="notif-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
          )}
        </div>

        {notifOpen && (
          <div className="p-dropdown notif-dropdown">
            <div className="notif-dropdown-head">
              <strong>Notifications</strong>
              {unreadCount > 0 && (
                <button className="notif-mark-all" onClick={markAllNotificationsRead}>
                  Mark all read
                </button>
              )}
            </div>
            <div className="notif-list">
              {notifications.length ? (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`notif-item ${n.isRead ? "" : "unread"}`}
                    onClick={() => handleNotificationClick(n)}
                  >
                    <div className="notif-item-title">{notificationLabel(n.type)}</div>
                    <div className="notif-item-message">{n.title}</div>
                    <small className="muted">{formatDateTime(n.createdAt)}</small>
                  </div>
                ))
              ) : (
                <div className="empty">No notifications yet.</div>
              )}
            </div>
          </div>
        )}

        {/* Avatar click */}
        <div
          className="avatar p-avatar"
          onClick={() => { setOpen(!open); setNotifOpen(false); }}
        >
          {avatarLabel}
        </div>

        {/* Dropdown */}
        {open && (
          <div className="p-dropdown p-dropdown-profile">

            <div className="p-dropdown-user">
              <strong>{state.session?.name}</strong>
              <div className="muted">{state.session?.email}</div>
            </div>

            <div className="p-dropdown-pref">
              <span className="p-dropdown-pref-label">Notifications</span>
              <div
                className={`notif-toggle ${notificationsEnabled ? "is-on" : "is-off"} ${prefSaving ? "is-saving" : ""}`}
                role="group"
                aria-label="Email and in-app notifications"
              >
                <button
                  type="button"
                  className={`notif-toggle-opt ${notificationsEnabled ? "active" : ""}`}
                  onClick={() => handleToggleNotifications(true)}
                  disabled={prefSaving}
                >
                  ON
                </button>
                <button
                  type="button"
                  className={`notif-toggle-opt ${!notificationsEnabled ? "active" : ""}`}
                  onClick={() => handleToggleNotifications(false)}
                  disabled={prefSaving}
                >
                  OFF
                </button>
                <span className="notif-toggle-pill" aria-hidden="true" />
              </div>
            </div>

            <button
              className="p-dropdown-logout"
              onClick={handleLogout}
            >
              <Icon name="logout" /> Logout
            </button>

          </div>
        )}
      </div>
    </header>
  );
}