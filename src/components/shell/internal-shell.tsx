"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CaretRight,
  List,
  SidebarSimple,
  SignOut,
  X,
} from "@phosphor-icons/react";
import {
  INTERNAL_NAV_GROUPS,
  filterNavGroupsByRoles,
  type NavGroup,
} from "@/config/navigation";
import type { UserRoleCode } from "@/types/common";
import { cn } from "@/lib/cn";
import { clearTabSessionToken } from "@/lib/tab-session";
import { BrandLogo } from "./brand-logo";
import { NavIcon } from "./nav-icon";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";

interface InternalShellProps {
  children: ReactNode;
  userRoles?: UserRoleCode[];
  userLabel?: string;
}

const ROUTE_TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/approvals": "List Approval",
  "/budgeting": "Repository Budgeting",
  "/catalog": "Repository Katalog",
  "/pr": "Purchase Requisition",
  "/procurement": "Modul Pengadaan",
  "/hps": "Repository HPS",
  "/vendors": "Vendor Management",
  "/admin": "Administrasi Sistem",
};

function getInitials(label: string): string {
  const clean = label.replace(/\(.*?\)/g, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "US";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function InternalShell({
  children,
  userRoles = [
    "SUPER_ADMIN",
    "FINANCE_TEAM",
    "FINANCE_HEAD",
    "REQUESTOR",
    "APPROVER",
    "EPROC_TEAM",
    "PROCUREMENT_OFFICER",
    "HPS_QS",
  ],
  userLabel = "Super Admin Sistem",
}: InternalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);

  const currentSectionTitle =
    Object.entries(ROUTE_TITLES).find(
      ([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )?.[1] ?? "Workspace";

  const initials = getInitials(userLabel);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      clearTabSessionToken();
      await fetch("/api/auth/logout", { method: "POST" });
      // Hard navigation agar Next.js Client Router Cache & state user sebelumnya 100% bersih
      window.location.assign("/login");
    } finally {
      setLoggingOut(false);
    }
  };

  const navGroups: NavGroup[] = filterNavGroupsByRoles(INTERNAL_NAV_GROUPS, userRoles);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        mobileTriggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const closeMobile = () => {
    setMobileOpen(false);
    mobileTriggerRef.current?.focus();
  };

  const renderNavLinks = (isCompact: boolean, onNavigate?: () => void) => (
    <nav
      aria-label="Navigasi utama E-Procurement"
      className="flex-1 overflow-x-hidden overflow-y-auto px-3 py-5"
    >
      <div className="space-y-6">
        {navGroups.map((group) => (
          <div key={group.id}>
            {!isCompact && (
              <p className="mb-2 px-3 text-[10px] font-semibold tracking-wider text-sidebar-muted uppercase">
                {group.label}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const isActive =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      title={isCompact ? item.label : undefined}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={isCompact ? item.label : undefined}
                      className={cn(
                        "group relative flex min-h-10 items-center gap-3 rounded-[9px] px-3 text-[13px] transition-all duration-150",
                        isCompact && "justify-center px-0",
                        isActive
                          ? "bg-sidebar-active-bg/95 font-semibold text-sidebar-active-text ring-1 ring-white/10 shadow-sm"
                          : "font-medium text-sidebar-text/90 hover:bg-sidebar-hover hover:text-white",
                      )}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="calpadia-sidebar-accent absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-sidebar-accent shadow-[0_0_8px_rgba(245,158,11,0.7)]"
                        />
                      )}
                      <span className="inline-flex shrink-0 transition-transform duration-150 group-hover:translate-x-0.5">
                        <NavIcon name={item.icon} active={isActive} />
                      </span>
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop Calpadia Executive Obsidian Sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col overflow-x-hidden border-r border-sidebar-border bg-sidebar bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.14),transparent_55%)] text-sidebar-text transition-[width] duration-150 lg:flex",
          collapsed ? "w-[74px]" : "w-[268px]",
        )}
      >
        <div
          className={cn(
            "flex h-16 items-center border-b border-sidebar-border px-4",
            collapsed ? "justify-center px-2" : "justify-between",
          )}
        >
          <Link href="/dashboard" aria-label="Beranda E-Procurement Calpadia">
            <BrandLogo compact={collapsed} onDarkSurface />
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-expanded={!collapsed}
              aria-label="Ciutkan sidebar navigasi"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-sidebar-muted transition-colors duration-150 hover:bg-sidebar-hover hover:text-white"
            >
              <SidebarSimple size={18} weight="regular" aria-hidden="true" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center border-b border-sidebar-border py-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-expanded={!collapsed}
              aria-label="Perluas sidebar navigasi"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-sidebar-muted transition-colors duration-150 hover:bg-sidebar-hover hover:text-white"
            >
              <SidebarSimple size={18} weight="regular" aria-hidden="true" />
            </button>
          </div>
        )}

        {renderNavLinks(collapsed)}

        {/* User Profile Footer + Logout (sticky/fixed at bottom of sidebar) */}
        <div className="mt-auto shrink-0 border-t border-sidebar-border bg-sidebar/90 p-3">
          {!collapsed && (
            <div className="mb-2 flex items-center gap-2.5 rounded-[10px] border border-white/8 bg-sidebar-hover/70 px-2.5 py-2">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-xs font-bold text-white ring-2 ring-white/15">
                {initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">{userLabel}</p>
                <p className="truncate text-[10px] text-sidebar-muted">
                  {userRoles.length} role aktif
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            title={collapsed ? "Keluar dari sesi" : undefined}
            aria-label={collapsed ? "Keluar dari sesi" : undefined}
            className={cn(
              "flex min-h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-xs font-medium text-sidebar-text transition-colors duration-150 hover:bg-sidebar-hover hover:text-white disabled:opacity-60",
              collapsed && "justify-center px-0",
            )}
          >
            <SignOut size={16} weight="regular" aria-hidden="true" />
            {!collapsed && <span>{loggingOut ? "Keluar..." : "Keluar"}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <div
            className="fixed inset-0 bg-black/55"
            onClick={closeMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex w-[280px] max-w-[85vw] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-text">
            <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
              <BrandLogo onDarkSurface />
              <button
                type="button"
                onClick={closeMobile}
                aria-label="Tutup menu navigasi"
                className="inline-flex h-10 w-10 items-center justify-center rounded-[6px] text-sidebar-text hover:bg-sidebar-hover hover:text-white"
              >
                <X size={20} weight="regular" aria-hidden="true" />
              </button>
            </div>
            {renderNavLinks(false, closeMobile)}
            <div className="mt-auto shrink-0 border-t border-sidebar-border bg-sidebar p-3">
              <div className="mb-2 flex items-center gap-2.5 rounded-[8px] bg-sidebar-hover/60 px-2.5 py-2">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-brand-fg">
                  {initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white">{userLabel}</p>
                  <p className="truncate text-[10px] text-sidebar-muted">
                    {userRoles.length} role aktif
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
                className="flex min-h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-xs font-medium text-sidebar-text transition-colors duration-150 hover:bg-sidebar-hover hover:text-white disabled:opacity-60"
              >
                <SignOut size={16} weight="regular" aria-hidden="true" />
                <span>{loggingOut ? "Keluar..." : "Keluar"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b border-border/80 bg-panel/85 px-4 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3">
            <button
              ref={mobileTriggerRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              aria-label="Buka menu navigasi"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[9px] border border-border text-ink hover:bg-subtle lg:hidden"
            >
              <List size={20} weight="regular" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm">
              <span className="rounded-[6px] bg-subtle px-2 py-0.5 text-xs font-medium text-ink-muted">
                E-Procurement
              </span>
              <CaretRight size={13} className="text-ink-muted" aria-hidden="true" />
              <span className="font-semibold tracking-tight text-ink">{currentSectionTitle}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <NotificationBell />
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <div key={pathname} className="calpadia-page-enter">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
