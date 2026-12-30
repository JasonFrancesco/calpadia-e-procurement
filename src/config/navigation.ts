import type { UserRoleCode } from "@/types/common";

export type NavIconKey =
  | "dashboard"
  | "approvals"
  | "budgeting"
  | "catalog"
  | "pr"
  | "hps"
  | "procurement"
  | "vendors"
  | "admin"
  | "profile"
  | "notifications";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: NavIconKey;
  roles: UserRoleCode[];
  phaseStatus?: "active" | "coming_soon";
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const INTERNAL_NAV_GROUPS: NavGroup[] = [
  {
    id: "utama",
    label: "Utama",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        href: "/dashboard",
        icon: "dashboard",
        roles: [
          "SUPER_ADMIN",
          "FINANCE_TEAM",
          "FINANCE_HEAD",
          "REQUESTOR",
          "APPROVER",
          "EPROC_TEAM",
          "PROCUREMENT_OFFICER",
          "HPS_QS",
        ],
      },
      {
        id: "approvals",
        label: "List Approval",
        href: "/approvals",
        icon: "approvals",
        roles: ["SUPER_ADMIN", "FINANCE_HEAD", "APPROVER", "REQUESTOR"],
      },
    ],
  },
  {
    id: "perencanaan",
    label: "Repositori & Perencanaan",
    items: [
      {
        id: "budgeting",
        label: "Repository Budgeting",
        href: "/budgeting",
        icon: "budgeting",
        roles: ["SUPER_ADMIN", "FINANCE_TEAM", "FINANCE_HEAD", "REQUESTOR"],
      },
      {
        id: "catalog",
        label: "Repository Katalog",
        href: "/catalog",
        icon: "catalog",
        roles: ["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS"],
      },
      {
        id: "pr",
        label: "Purchase Requisition",
        href: "/pr",
        icon: "pr",
        roles: ["SUPER_ADMIN", "REQUESTOR", "APPROVER", "EPROC_TEAM"],
      },
      {
        id: "hps",
        label: "Repository HPS",
        href: "/hps",
        icon: "hps",
        roles: ["SUPER_ADMIN", "EPROC_TEAM", "HPS_QS", "APPROVER"],
      },
      {
        id: "procurement",
        label: "Modul Pengadaan",
        href: "/procurement",
        icon: "procurement",
        roles: ["SUPER_ADMIN", "EPROC_TEAM", "PROCUREMENT_OFFICER", "REQUESTOR", "APPROVER"],
      },
    ],
  },
  {
    id: "pengelolaan",
    label: "Pengelolaan",
    items: [
      {
        id: "vendors",
        label: "Vendor Management",
        href: "/vendors",
        icon: "vendors",
        roles: ["SUPER_ADMIN", "EPROC_TEAM"],
      },
      {
        id: "admin",
        label: "Administrasi Sistem",
        href: "/admin",
        icon: "admin",
        roles: ["SUPER_ADMIN"],
      },
    ],
  },
];

export const VENDOR_NAV_GROUPS: NavGroup[] = [
  {
    id: "vendor-main",
    label: "Portal Penyedia",
    items: [
      {
        id: "vendor-profile",
        label: "Profil & Legalitas",
        href: "/vendor/profile",
        icon: "profile",
        roles: ["VENDOR"],
      },
      {
        id: "vendor-notifications",
        label: "Notifikasi",
        href: "/vendor/notifications",
        icon: "notifications",
        roles: ["VENDOR"],
      },
    ],
  },
];

export function filterNavGroupsByRoles(
  groups: NavGroup[],
  roles: UserRoleCode[],
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.roles.some((allowed) => roles.includes(allowed)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}
