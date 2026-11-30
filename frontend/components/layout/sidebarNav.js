const PROTOTYPE_ACCESS_LEVELS = ["Developer", "Editor", "Designer"];

export function getSidebarNav(role, accessLevel, pathname = "") {

  const canSeePrototype =
    role !== "admin" || PROTOTYPE_ACCESS_LEVELS.includes(accessLevel);

  return [
    { path: "/", label: "Dashboard", icon: "dashboard" },
    {
      path: "/projects",
      label: "Marketing Projects",
      icon: "projects",
      children: [
        { path: "/campaigns", label: "Campaigns", icon: "campaigns" },
        { path: "/calendar", label: "Calendar", icon: "calendar" },
         { path: "/types", label: "Promotion Types", icon: "edit" },
      ],
    },
    

    ...((role === "admin" || role === "super_admin")
      ? [
        {
          path: "/seo/clients",
          label: "SEO Dashboard",
          icon: "target",
          expandable: true,
          children: [
            { path: "/seo/clients", label: "SEO Clients", icon: "users" },
          ],
        },
      ]
      : []),

      ...((role === "admin" || role === "super_admin")
      ? [
        { path: "/clients", label: "Clients", icon: "projects" },
       
      ]
      : []),
    ...(role === "super_admin"
      ? [{ path: "/admins", label: "Admins", icon: "dashboard" }]
      : []),
    ...(canSeePrototype
      ? [{ path: "/prototype", label: "Prototype", icon: "prototype" }]
      : []),
  ];
}