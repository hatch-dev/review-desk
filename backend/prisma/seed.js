const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding database...");

  // Password hashes
  const superAdminHash = await bcrypt.hash("superadmin123", 10);
  const adminHash = await bcrypt.hash("password", 10);
  const clientHash = await bcrypt.hash("password", 10);

  // USERS
  const superAdmin = await prisma.user.upsert({
    where: { email: "superadmin@rd.local" },
    update: {},
    create: {
      name: "Super Admin",
      email: "superadmin@rd.local",
      password: superAdminHash,
      role: "super_admin",
    },
  });

  const adminUser = await prisma.user.upsert({
    where: { email: "admin@rd.local" },
    update: {},
    create: {
      name: "Admin Team",
      email: "admin@rd.local",
      password: adminHash,
      role: "admin",
    },
  });

  const clientUser1 = await prisma.user.upsert({
    where: { email: "client@cognesense.com" },
    update: {},
    create: {
      name: "Cognesense Client",
      email: "client@cognesense.com",
      password: clientHash,
      role: "client",
      company: "Cognesense",
    },
  });

  const clientUser2 = await prisma.user.upsert({
    where: { email: "marketing@northstar.example" },
    update: {},
    create: {
      name: "Northstar Marketing",
      email: "marketing@northstar.example",
      password: clientHash,
      role: "client",
      company: "Northstar Labs",
    },
  });

  // PROMOTION TYPES
  const socialType = await prisma.promotionType.create({
    data: {
      name: "Social Media Campaign",
      description: "Banners, captions",
    },
  });

  const emailType = await prisma.promotionType.create({
    data: {
      name: "Email Campaign",
      description: "Email previews",
    },
  });

  // CLIENT TABLE — owned by the seeded admin
  await prisma.client.createMany({
    data: [
      {
        name: "Cognesense Client",
        email: "client@cognesense.com",
        company: "Cognesense",
        password: clientHash,
        adminId: adminUser.id,
      },
      {
        name: "Northstar Marketing",
        email: "marketing@northstar.example",
        company: "Northstar Labs",
        password: clientHash,
        adminId: adminUser.id,
      },
    ],
    skipDuplicates: true,
  });

  const cognesenseClient = await prisma.client.findUnique({ where: { email: "client@cognesense.com" } });
  const northstarClient  = await prisma.client.findUnique({ where: { email: "marketing@northstar.example" } });

  // PROJECTS
  const project1 = await prisma.project.create({
    data: {
      name: "Cognesense Projects",
      client: "Cognesense",
      clientId: cognesenseClient.id,
      owner: "Growth Team",
      description: "Marketing approvals",
      clientUsers: ["client@cognesense.com"],
      adminId: adminUser.id,
    },
  });

  const project2 = await prisma.project.create({
    data: {
      name: "Northstar Product Rollout",
      client: "Northstar Labs",
      clientId: northstarClient.id,
      owner: "Growth Team",
      description: "Launch promotions",
      clientUsers: ["marketing@northstar.example"],
      adminId: adminUser.id,
    },
  });

  // CAMPAIGNS
  const campaign1 = await prisma.campaign.create({
    data: {
      projectId: project1.id,
      name: "Q2 Product Launch",
      description: "Launch push across social + email for the new AI workflow feature.",
      objective: "LeadGen",
      status: "Active",
      startDate: new Date("2026-04-01"),
      endDate: new Date("2026-06-30"),
      channels: ["Instagram", "Email"],
      createdById: adminUser.id,
    },
  });

  // PROMOTIONS
  const promo1 = await prisma.promotion.create({
    data: {
      projectId: project1.id,
      campaignId: campaign1.id,
      typeId: socialType.id,
      title: "AI Workflow Launch",
      scheduledDate: new Date("2026-04-25"),
      status: "Pending_Approval",
    },
  });

  const promo2 = await prisma.promotion.create({
    data: {
      projectId: project1.id,
      campaignId: campaign1.id,
      typeId: emailType.id,
      title: "April Newsletter",
      scheduledDate: new Date("2026-04-28"),
      status: "Revision_Required",
    },
  });

  // POSTS
  const ver1 = await prisma.version.create({
    data: {
      promotionId: promo1.id,
      version: 1,
      label: "Initial banner",
      fileName: "file.png",
      fileType: "image",
      uploadedBy: "Admin",
    },
  });

  const ver2 = await prisma.version.create({
    data: {
      promotionId: promo1.id,
      version: 2,
      label: "Updated CTA",
      fileName: "file2.png",
      fileType: "image",
      uploadedBy: "Admin",
    },
  });

  // LINK CURRENT VERSION
  await prisma.promotion.update({
    where: { id: promo1.id },
    data: { currentVersionId: ver2.id },
  });

  // COMMENTS
  await prisma.comment.createMany({
    data: [
      {
        promotionId: promo1.id,
        authorId: clientUser1.id,
        author: "Client",
        role: "client",
        body: "Looks good",
      },
      {
        promotionId: promo1.id,
        authorId: adminUser.id,
        author: "Admin",
        role: "admin",
        body: "Updated CTA",
      },
    ],
  });

  console.log("Seed completed successfully");
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

// const { PrismaClient } = require("@prisma/client");
// const bcrypt = require("bcryptjs");
// const prisma = new PrismaClient();

// async function main() {
//   console.log("Seeding database...");

//   // Users - super_admin, admin, and clients
//   const superAdminHash = await bcrypt.hash("superadmin123", 10);
//   const adminHash = await bcrypt.hash("password", 10);
//   const clientHash = await bcrypt.hash("password", 10);

//   const superAdmin = await prisma.user.upsert({
//     where: { email: "superadmin@review-desk.local" },
//     update: {},
//     create: {
//       name: "Super Admin",
//       email: "superadmin@review-desk.local",
//       password: superAdminHash,
//       role: "super_admin",
//     },
//   });

//   await prisma.user.upsert({
//     where: { email: "admin@review-desk.local" },
//     update: {},
//     create: {
//       name: "Admin Team",
//       email: "admin@review-desk.local",
//       password: adminHash,
//       role: "admin",
//     },
//   });

//   const clientUser1 = await prisma.user.upsert({
//     where: { email: "client@cognesense.com" },
//     update: {},
//     create: {
//       name: "Cognesense Client",
//       email: "client@cognesense.com",
//       password: clientHash,
//       role: "client",
//       company: "Cognesense",
//     },
//   });

//   await prisma.user.upsert({
//     where: { email: "marketing@northstar.example" },
//     update: {},
//     create: {
//       name: "Northstar Marketing",
//       email: "marketing@northstar.example",
//       password: clientHash,
//       role: "client",
//       company: "Northstar Labs",
//     },
//   });

//   // Promotion Types
//   const socialType = await prisma.promotionType.upsert({
//     where: { id: 1 },
//     update: {},
//     create: { id: 1, name: "Social Media Campaign", description: "Banners, captions, and post creatives." },
//   });

//   const emailType = await prisma.promotionType.upsert({
//     where: { id: 2 },
//     update: {},
//     create: { id: 2, name: "Email Campaign", description: "PDF or image previews for email blasts." },
//   });

//   // Clients table
//   await prisma.client.upsert({
//     where: { email: "client@cognesense.com" },
//     update: {},
//     create: {
//       name: "Cognesense Client",
//       email: "client@cognesense.com",
//       company: "Cognesense",
//       password: clientHash,
//     },
//   });

//   await prisma.client.upsert({
//     where: { email: "marketing@northstar.example" },
//     update: {},
//     create: {
//       name: "Northstar Marketing",
//       email: "marketing@northstar.example",
//       company: "Northstar Labs",
//       password: clientHash,
//     },
//   });

//   // Projects
//   const project1 = await prisma.project.upsert({
//     where: { id: 1 },
//     update: {},
//     create: {
//       id: 1,
//       name: "Cognesense Projects",
//       client: "Cognesense",
//       owner: "Growth Team",
//       description: "Marketing approvals for social media and email campaigns.",
//       clientUsers: ["client@cognesense.com"],
//       createdAt: new Date("2026-04-10T09:30:00Z"),
//     },
//   });

//   const project2 = await prisma.project.upsert({
//     where: { id: 2 },
//     update: {},
//     create: {
//       id: 2,
//       name: "Northstar Product Rollout",
//       client: "Northstar Labs",
//       owner: "Growth Team",
//       description: "Launch promotions and lifecycle email assets.",
//       clientUsers: ["marketing@northstar.example"],
//       createdAt: new Date("2026-04-12T11:00:00Z"),
//     },
//   });

//   // Promotions
//   const promo1 = await prisma.promotion.upsert({
//     where: { id: 1 },
//     update: {},
//     create: {
//       id: 1,
//       projectId: project1.id,
//       title: "AI Workflow Launch",
//       typeId: socialType.id,
//       scheduledDate: new Date("2026-04-25"),
//       status: "Pending_Approval",
//       description: "LinkedIn launch campaign for the new workflow automation feature.",
//       captions: [
//         "Cognesense teams can now review complex project signals in one streamlined approval workspace.",
//         "Launch faster with one place for context, comments, versions, and final sign-off.",
//       ],
//       createdAt: new Date("2026-04-17T10:30:00Z"),
//     },
//   });

//   const promo2 = await prisma.promotion.upsert({
//     where: { id: 2 },
//     update: {},
//     create: {
//       id: 2,
//       projectId: project1.id,
//       title: "April Product Newsletter",
//       typeId: emailType.id,
//       scheduledDate: new Date("2026-04-28"),
//       status: "Revision_Required",
//       description: "Monthly product update email with customer story and feature highlights.",
//       subjectLine: "April product updates from Cognesense",
//       contactList: "Cognesense newsletter subscribers",
//       createdAt: new Date("2026-04-18T12:15:00Z"),
//     },
//   });

//   const promo3 = await prisma.promotion.upsert({
//     where: { id: 3 },
//     update: {},
//     create: {
//       id: 3,
//       projectId: project1.id,
//       title: "Customer Webinar Reminder",
//       typeId: socialType.id,
//       scheduledDate: new Date("2026-05-02"),
//       status: "Draft",
//       description: "Reminder banner and short caption set for the upcoming webinar.",
//       captions: ["Reserve your seat for Cognesense Live: practical strategies for faster project approvals."],
//       createdAt: new Date("2026-04-19T08:30:00Z"),
//     },
//   });

//   const promo4 = await prisma.promotion.upsert({
//     where: { id: 4 },
//     update: {},
//     create: {
//       id: 4,
//       projectId: project2.id,
//       title: "Beta Invite Drip",
//       typeId: emailType.id,
//       scheduledDate: new Date("2026-04-30"),
//       status: "Approved",
//       description: "Three-part beta invitation sequence.",
//       subjectLine: "Your Northstar beta invitation",
//       contactList: "Northstar beta waitlist",
//       createdAt: new Date("2026-04-14T15:45:00Z"),
//     },
//   });

//   // Versions
//   const ver1 = await prisma.version.upsert({
//     where: { id: 1 },
//     update: {},
//     create: { id: 1, promotionId: promo1.id, version: 1, label: "Initial banner concept", fileName: "launch-banner-v1.png", fileType: "image", uploadedBy: "Admin", uploadedAt: new Date("2026-04-17T10:45:00Z"), url: "/uploads/placeholder.png", notes: "First layout with launch headline." },
//   });
//   const ver2 = await prisma.version.upsert({
//     where: { id: 2 },
//     update: {},
//     create: { id: 2, promotionId: promo1.id, version: 2, label: "Updated CTA", fileName: "launch-banner-v2.png", fileType: "image", uploadedBy: "Admin", uploadedAt: new Date("2026-04-19T16:10:00Z"), url: "/uploads/placeholder.png", notes: "Adjusted CTA and typography." },
//   });
//   const ver3 = await prisma.version.upsert({
//     where: { id: 3 },
//     update: {},
//     create: { id: 3, promotionId: promo2.id, version: 1, label: "PDF email preview", fileName: "april-newsletter-preview.pdf", fileType: "pdf", uploadedBy: "Admin", uploadedAt: new Date("2026-04-18T12:40:00Z"), url: "/uploads/placeholder.pdf", notes: "Email design exported as PDF." },
//   });
//   const ver4 = await prisma.version.upsert({
//     where: { id: 4 },
//     update: {},
//     create: { id: 4, promotionId: promo3.id, version: 1, label: "Draft creative", fileName: "webinar-reminder.png", fileType: "image", uploadedBy: "Admin", uploadedAt: new Date("2026-04-19T09:00:00Z"), url: "/uploads/placeholder.png", notes: "Draft for internal review." },
//   });
//   const ver5 = await prisma.version.upsert({
//     where: { id: 5 },
//     update: {},
//     create: { id: 5, promotionId: promo4.id, version: 1, label: "Approved PDF", fileName: "beta-invite.pdf", fileType: "pdf", uploadedBy: "Admin", uploadedAt: new Date("2026-04-15T11:00:00Z"), url: "/uploads/placeholder.pdf", notes: "Client approved." },
//   });

//   // Set currentVersionId
//   await prisma.promotion.update({ where: { id: promo1.id }, data: { currentVersionId: ver2.id } });
//   await prisma.promotion.update({ where: { id: promo2.id }, data: { currentVersionId: ver3.id } });
//   await prisma.promotion.update({ where: { id: promo3.id }, data: { currentVersionId: ver4.id } });
//   await prisma.promotion.update({ where: { id: promo4.id }, data: { currentVersionId: ver5.id } });

//   // Comments (with authorId)
//   const adminUser = await prisma.user.findFirst({ where: { email: "admin@review-desk.local" } });

//   await prisma.comment.upsert({
//     where: { id: 1 },
//     update: {},
//     create: { id: 1, promotionId: promo1.id, authorId: clientUser1.id, author: "Cognesense Client", role: "client", body: "The layout works. Can we make the CTA feel more action-oriented?", createdAt: new Date("2026-04-19T09:22:00Z") },
//   });
//   await prisma.comment.upsert({
//     where: { id: 2 },
//     update: {},
//     create: { id: 2, promotionId: promo1.id, authorId: adminUser?.id || null, author: "Admin Team", role: "admin", body: "Updated in version 2 with a stronger CTA and cleaner hierarchy.", createdAt: new Date("2026-04-19T16:12:00Z") },
//   });
//   await prisma.comment.upsert({
//     where: { id: 3 },
//     update: {},
//     create: { id: 3, promotionId: promo2.id, authorId: clientUser1.id, author: "Cognesense Client", role: "client", body: "Please move the customer quote higher and shorten the intro paragraph.", createdAt: new Date("2026-04-20T13:04:00Z") },
//   });

//   console.log("✅ Seed complete!");
//   console.log("Credentials:");
//   console.log("  Super Admin: superadmin@review-desk.local / superadmin123");
//   console.log("  Admin:       admin@review-desk.local / password");
//   console.log("  Client:      client@cognesense.com / password");
// }

// main()
//   .catch((e) => { console.error(e); process.exit(1); })
//   .finally(() => prisma.$disconnect());