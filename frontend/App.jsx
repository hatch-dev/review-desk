import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AppProvider, useApp } from "./context/AppContext";
import { Layout } from "./components/Layout";

import LoginPage from "./pages/LoginPage";
import SuperAdminDashboardPage from "./pages/SuperAdminDashboardPage";
import AdminDashboardPage from "./pages/AdminDashboardPage";
import ClientDashboardPage from "./pages/ClientDashboardPage";
import ProjectsPage from "./pages/ProjectsPage";
import ProjectDetailPage from "./pages/ProjectDetailPage";
import CampaignsPage from "./pages/CampaignsPage";
import CampaignDetailPage from "./pages/CampaignDetailPage";
import PublicCampaignPage from "./pages/PublicCampaignPage";
import PublicPromotionPage from "./pages/PublicPromotionPage";
import PublicPrototypePage from "./pages/PublicPrototypePage";
import PromotionDetailPage from "./pages/PromotionDetailPage";
import CalendarPage from "./pages/CalendarPage";
import ClientsPage from "./pages/ClientsPage";
import ClientDetailPage from "./pages/ClientDetailPage";
import SeoClientsPage from "./pages/SeoClientsPage";
import SeoClientProjectsPage from "./pages/SeoClientProjectsPage";
import SeoProjectDashboardPage from "./pages/SeoProjectDashboardPage";
import SeoBacklinksPage from "./pages/SeoBacklinksPage";
import SeoContentPage from "./pages/SeoContentPage";
import SeoContentPageDetail from "./pages/SeoContentPageDetail";
import SeoTechnicalPage from "./pages/SeoTechnicalPage";
import SeoTechnicalUrlDetail from "./pages/SeoTechnicalUrlDetail";
import SeoAnalyticsPage from "./pages/SeoAnalyticsPage";
import SeoSearchConsolePage from "./pages/SeoSearchConsolePage";
import SeoWebsiteAuthorityPage from "./pages/SeoWebsiteAuthorityPage";
import SeoDocumentsPage from "./pages/SeoDocumentsPage";
import SeoReportsPage from "./pages/SeoReportsPage";
import TypesPage from "./pages/TypesPage";
import AdminsPage from "./pages/AdminsPage";
import ModalPage from "./pages/ModalPage";
import PrototypePage from './pages/PrototypePage';
import PrototypeEntryPage from './pages/PrototypeEntryPage';
import PrototypeVersionsPage from './pages/PrototypeVersionsPage';
import ProjectPrototypesPage from './pages/ProjectPrototypesPage';
import ClientPrototypesPage from './pages/ClientPrototypesPage';

// Wait for session check before rendering auth-protected routes
function RequireAuth({ children }) {
  const { state } = useApp();
  const location = useLocation();

  // Still loading session from token — show nothing (prevents flash redirect)
  if (state.sessionLoading) return null;

  if (!state.session) return <Navigate to="/login" state={{ from: location }} replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { state } = useApp();
  const role = state.session?.role;
  if (!["admin", "super_admin"].includes(role)) return <Navigate to="/" replace />;
  return children;
}

function RequireSuperAdmin({ children }) {
  const { state } = useApp();
  if (state.session?.role !== "super_admin") return <Navigate to="/" replace />;
  return children;
}

// Access levels (besides Developer) that are allowed to reach Prototype.
const PROTOTYPE_ACCESS_LEVELS = ["Developer", "Editor", "Designer"];

// Prototype is gated to admins whose Access Level is "Developer", "Editor"
// or "Designer" (set on the "Edit Admin" screen). super_admin and client roles pass
// straight through — this only restricts what a regular admin can reach.
function RequirePrototypeAccess({ children }) {
  const { state } = useApp();
  const { role, accessLevel } = state.session || {};
  if (role === "admin" && !PROTOTYPE_ACCESS_LEVELS.includes(accessLevel)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AppRoutes() {
  const { state } = useApp();

  const getRoleDashboard = () => {
    const role = state.session?.role;
    if (role === "super_admin") return <SuperAdminDashboardPage />;
    if (role === "admin") return <AdminDashboardPage />;
    return <ClientDashboardPage />;
  };

  // While session is loading, show nothing — avoids redirect to /login on refresh
  if (state.sessionLoading) return null;

  return (
    <Routes>
      <Route path="/login" element={state.session ? <Navigate to="/" replace /> : <LoginPage />} />

      {/* Public, no-login, view-only share links — no RequireAuth, no Layout/sidebar */}
      <Route path="/share/campaign/:token" element={<PublicCampaignPage />} />
      <Route path="/share/campaign/:token/promotions/:promotionId" element={<PublicPromotionPage />} />
      
      <Route path="/share/promotion/:shareToken" element={<PublicPromotionPage />} />

      <Route path="/share/prototype/:shareToken" element={<PublicPrototypePage />} />

      <Route path="/" element={<RequireAuth><Layout>{getRoleDashboard()}</Layout></RequireAuth>} />
      <Route path="/projects" element={
        <RequireAuth><Layout><ProjectsPage /></Layout></RequireAuth>
      } />
      <Route path="/projects/:projectId" element={
        <RequireAuth><Layout><ProjectDetailPage /></Layout></RequireAuth>
      } />
      <Route path="/campaigns" element={<RequireAuth><Layout><CampaignsPage /></Layout></RequireAuth>} />
      <Route path="/campaigns/:campaignId" element={<RequireAuth><Layout><CampaignDetailPage /></Layout></RequireAuth>} />
      <Route path="/promotions/:promotionId" element={<RequireAuth><Layout><PromotionDetailPage /></Layout></RequireAuth>} />
      <Route path="/calendar" element={<RequireAuth><Layout><CalendarPage /></Layout></RequireAuth>} />
      <Route path="/prototype" element={
        <RequireAuth><RequirePrototypeAccess><Layout><PrototypeEntryPage /></Layout></RequirePrototypeAccess></RequireAuth>
      } />
      {/* A single prototype's versions — reached via "View Version" on the list. */}
      <Route path="/prototype/:prototypeId/versions" element={
        <RequireAuth><RequirePrototypeAccess><Layout><PrototypeVersionsPage /></Layout></RequirePrototypeAccess></RequireAuth>
      } />
      {/* Prototypes are their own workstream now, grouped by Client. */}
      <Route path="/prototype/client/:clientId" element={
        <RequireAuth><RequirePrototypeAccess><Layout><ClientPrototypesPage /></Layout></RequirePrototypeAccess></RequireAuth>
      } />
      {/* Legacy route — still works for prototypes that were created back
          when they hung off a Project (projectId set, clientId null). */}
      <Route path="/prototype/:projectId" element={
        <RequireAuth><RequirePrototypeAccess><Layout><ProjectPrototypesPage /></Layout></RequirePrototypeAccess></RequireAuth>
      } />
      <Route path="/clients" element={
        <RequireAuth><RequireAdmin><Layout><ClientsPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/clients/:clientId" element={
        <RequireAuth><RequireAdmin><Layout><ClientDetailPage /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* SEO Dashboard — Clients list. */}
      <Route path="/seo/clients" element={
        <RequireAuth><RequireAdmin><Layout><SeoClientsPage /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* SEO Client → Projects — only this client's SEO projects. */}
      <Route path="/seo/clients/:clientId" element={
        <RequireAuth><RequireAdmin><Layout><SeoClientProjectsPage /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* SEO Project Dashboard — Tasks / To-Do / Keywords all live under
          here, scoped to this one project. Each section is its own route
          so it's linkable/bookmarkable, but all three (plus the overview)
          render through the same page component, which reads the active
          section from the URL. */}
      <Route path="/seo/clients/:clientId/projects/:projectId" element={
        <RequireAuth><RequireAdmin><Layout><SeoProjectDashboardPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/tasks" element={
        <RequireAuth><RequireAdmin><Layout><SeoProjectDashboardPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/todo" element={
        <RequireAuth><RequireAdmin><Layout><SeoProjectDashboardPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/keywords" element={
        <RequireAuth><RequireAdmin><Layout><SeoProjectDashboardPage /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* Backlinks — its own dedicated page/component, not rendered
          inside SeoProjectDashboardPage. Preserves client/project context
          via the same route params so isolation still holds. */}
      <Route path="/seo/clients/:clientId/projects/:projectId/backlinks" element={
        <RequireAuth><RequireAdmin><Layout><SeoBacklinksPage /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* for seo content section */}
      <Route path="/seo/clients/:clientId/projects/:projectId/content" element={
        <RequireAuth><RequireAdmin><Layout><SeoContentPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/content/:pageId" element={
        <RequireAuth><RequireAdmin><Layout><SeoContentPageDetail /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* for technical seo section */}
      <Route path="/seo/clients/:clientId/projects/:projectId/technical" element={
        <RequireAuth><RequireAdmin><Layout><SeoTechnicalPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/technical/:urlId" element={
        <RequireAuth><RequireAdmin><Layout><SeoTechnicalUrlDetail /></Layout></RequireAdmin></RequireAuth>
      } />
      {/* Restored from the live build: Analytics, Search Console, Website
          Authority, Documents and Reports (same wrappers as live). */}
      <Route path="/seo/clients/:clientId/projects/:projectId/analytics" element={
        <RequireAuth><RequireAdmin><Layout><SeoAnalyticsPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/search-console" element={
        <RequireAuth><RequireAdmin><Layout><SeoSearchConsolePage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/website-authority" element={
        <RequireAuth><RequireAdmin><Layout><SeoWebsiteAuthorityPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/documents" element={
        <RequireAuth><RequireAdmin><Layout><SeoDocumentsPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/seo/clients/:clientId/projects/:projectId/reports" element={
        <RequireAuth><RequireAdmin><Layout><SeoReportsPage /></Layout></RequireAdmin></RequireAuth>
      } />
      <Route path="/types" element={
        <RequireAuth><RequireAdmin><Layout><TypesPage /></Layout></RequireAdmin></RequireAuth>
      } />

      <Route path="/admins" element={
        <RequireAuth><RequireSuperAdmin><Layout><AdminsPage /></Layout></RequireSuperAdmin></RequireAuth>
      } />

      <Route path="/modal/:modalType/:action" element={
        <RequireAuth><Layout><ModalPage /></Layout></RequireAuth>
      } />
      <Route path="/modal/:modalType/:action/:id" element={
        <RequireAuth><Layout><ModalPage /></Layout></RequireAuth>
      } />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter basename="/review-desk">
        <AppRoutes />
      </BrowserRouter>
    </AppProvider>
  );
}