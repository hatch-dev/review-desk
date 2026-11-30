import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import PrototypePage from "./PrototypePage";

// The sidebar's "Prototype" link always points at the plain "/prototype"
// route, for every role. For admin/super_admin that's correct — it's the
// "every client's prototypes" list. But a client account has no business
// (and no permission) seeing that list; they only have their own client
// record's prototypes, which live at "/prototype/client/:clientId".
//
// Previously the "/prototype" route rendered PrototypePage for every role,
// which for a client tried to load admin-only data and failed with a 404
// ("Route not found"). This wrapper resolves the logged-in client's own
// Client record and forwards them straight to their scoped prototypes page,
// while admins/super_admins keep seeing the normal PrototypePage.
export default function PrototypeEntryPage() {
  const { state, loadClients } = useApp();
  const role = state.session?.role;

  useEffect(() => {
    if (role === "client") loadClients();
  }, [role]);

  if (role === "client") {
    const myClient = state.clients.find((c) => c.email === state.session.email);
    if (!myClient) return <div className="empty">Loading prototypes…</div>;
    return <Navigate to={`/prototype/client/${myClient.id}`} replace />;
  }

  return <PrototypePage />;
}
