// Central place for "which clients / projects can this admin see" logic.
// A super_admin sees everything. A regular admin only sees the clients they
// own (client.adminId === admin.id) and, transitively, that client's
// projects/campaigns/promotions.

function isFullAccess(role) {
  return role === "admin" || role === "super_admin";
}

// Prisma `where` fragment for the Client model.
// A regular admin sees a client if they're the primary admin (adminId) OR
// one of the additional managers in the client_admins join table — a client
// can now be managed by multiple admins.
function clientScope(user) {
  if (user.role === "super_admin") return {};
  if (user.role === "admin") {
    return {
      OR: [
        { adminId: user.id },
        { clientAdmins: { some: { adminId: user.id } } },
      ],
    };
  }
  return { id: -1 }; // clients never query clients directly
}

// Prisma `where` fragment for the Project model.
function projectScope(user) {
  if (user.role === "super_admin") return {};
  if (user.role === "admin") {
    return {
      OR: [
        { adminId: user.id },
        { projectAdmins: { some: { adminId: user.id } } },
        { clientRef: { adminId: user.id } },
        { clientRef: { clientAdmins: { some: { adminId: user.id } } } },
      ],
    };
  }
  return {
    OR: [
      { clientUsers: { has: user.email } },
      { projectClients: { some: { client: { email: user.email } } } },
    ],
  };
}

// Prisma `where` fragment to nest under `project: {...}` for models that
// only have a projectId (Campaign, Promotion).
function projectRelationScope(user) {
  if (user.role === "super_admin") return {};
  if (user.role === "admin") {
    return {
      OR: [
        { adminId: user.id },
        { projectAdmins: { some: { adminId: user.id } } },
        { clientRef: { adminId: user.id } },
        { clientRef: { clientAdmins: { some: { adminId: user.id } } } },
      ],
    };
  }
  return {
    OR: [
      { clientUsers: { has: user.email } },
      { projectClients: { some: { client: { email: user.email } } } },
    ],
  };
}

// Throws-free ownership check: returns true if this admin/super_admin is
// allowed to touch the given projectId. A regular admin may either own the
// project's client directly, or be one of the project's assigned admins.
async function canAccessProject(prisma, user, projectId) {
  if (user.role === "super_admin") return true;
  if (user.role !== "admin") return false;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      adminId: true,
      clientRef: { select: { adminId: true, clientAdmins: { select: { adminId: true } } } },
      projectAdmins: { select: { adminId: true } },
    },
  });
  if (!project) return false;
  if (project.adminId === user.id) return true;
  if (project.clientRef && project.clientRef.adminId === user.id) return true;
  if (project.clientRef && project.clientRef.clientAdmins.some((ca) => ca.adminId === user.id)) return true;
  return project.projectAdmins.some((pa) => pa.adminId === user.id);
}

// Prisma `where` fragment to nest under `client: {...}` for models that
// belong directly to a Client (e.g. Prototype.clientId) instead of a Project.
// For an admin/super_admin this is the same "which clients do I manage"
// rule as clientScope() above. It must NOT reuse clientScope()'s `client`
// branch as-is, though: clientScope() deliberately returns `{ id: -1 }` for
// a client account because that function gates the Client model's own
// top-level list (a client should never enumerate every client). Here we're
// scoping someone else's records (e.g. Prototype) by their `client`
// relation, so a client account needs to resolve to "the Client record that
// IS this account" — matched by email, same as projectRelationScope's
// client branch and canViewPrototype() in routes/prototypes.js.
function clientRelationScope(user) {
  if (user.role === "admin" || user.role === "super_admin") return clientScope(user);
  return { email: user.email };
}

// Throws-free ownership check: returns true if this admin/super_admin is
// allowed to touch the given clientId. A regular admin may either be the
// client's primary admin, or one of its additional managers.
async function canAccessClient(prisma, user, clientId) {
  if (user.role === "super_admin") return true;
  if (user.role !== "admin") return false;
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { adminId: true, clientAdmins: { select: { adminId: true } } },
  });
  if (!client) return false;
  if (client.adminId === user.id) return true;
  return client.clientAdmins.some((ca) => ca.adminId === user.id);
}

// Throws-free check: can this user see the given promotion? Uses the same
// project rule as projectRelationScope (super_admin: all; admin: projects
// they manage; client: their own projects). Used to guard data that hangs off
// a promotion (comments, versions) so it can't be read across clients.
async function canAccessPromotion(prisma, user, promotionId) {
  if (!user || !Number.isInteger(promotionId)) return false;
  const promotion = await prisma.promotion.findFirst({
    where: { id: promotionId, project: projectRelationScope(user) },
    select: { id: true },
  });
  return Boolean(promotion);
}

module.exports = {
  isFullAccess, clientScope, projectScope, projectRelationScope, canAccessProject,
  clientRelationScope, canAccessClient, canAccessPromotion,
};
