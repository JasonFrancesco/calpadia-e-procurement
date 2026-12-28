"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpRight, Bell, Checks } from "@phosphor-icons/react";
import { formatDateTimeID } from "@/lib/format";

interface WebNotificationItem {
  id: string;
  title: string;
  message: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationBell() {
  const pathname = usePathname();
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<WebNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const lastFetchRef = useRef<number>(0);

  const fetchNotifications = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastFetchRef.current < 10_000) return;
    lastFetchRef.current = now;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok: boolean;
        unreadCount?: number;
        items?: WebNotificationItem[];
      };
      if (!json.ok) return;
      setItems(json.items ?? []);
      setUnreadCount(json.unreadCount ?? 0);
    } catch {
      // Abaikan gangguan jaringan sementara pada polling header
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications, pathname]);

  useEffect(() => {
    const onFocus = () => {
      if (!document.hidden) void fetchNotifications();
    };
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => {
      if (!document.hidden) void fetchNotifications(true);
    }, 60_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleToggle = async () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      setLoading(true);
      await fetchNotifications(true);
      setLoading(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
      }
    } finally {
      setMarkingAll(false);
    }
  };

  const handleItemClick = async (item: WebNotificationItem) => {
    if (!item.isRead) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      void fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
    }
    setOpen(false);
    if (item.actionUrl && item.actionUrl.startsWith("/")) {
      router.push(item.actionUrl);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => void handleToggle()}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `Notifikasi (${unreadCount} belum dibaca)`
            : "Notifikasi"
        }
        className="relative inline-flex h-9 items-center gap-2 rounded-[8px] border border-border bg-panel px-3 text-xs font-medium text-ink transition-colors duration-150 hover:bg-subtle"
      >
        <Bell
          size={17}
          weight={unreadCount > 0 ? "fill" : "regular"}
          className={unreadCount > 0 ? "calpadia-bell-wiggle text-brand" : "text-ink-secondary"}
          aria-hidden="true"
        />
        <span className="hidden sm:inline">Notifikasi</span>
        {unreadCount > 0 && (
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Daftar Notifikasi Web"
          className="calpadia-toast-in absolute right-0 z-40 mt-2 w-[380px] max-w-[92vw] overflow-hidden rounded-[10px] border border-border bg-panel shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-border bg-subtle/70 px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-ink">Notifikasi</h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-brand-subtle px-2 py-0.5 font-mono text-[10px] font-semibold text-brand">
                  {unreadCount} baru
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline disabled:opacity-50"
              >
                <Checks size={14} aria-hidden="true" />
                <span>Tandai semua dibaca</span>
              </button>
            )}
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y divide-border">
            {loading && items.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-ink-secondary">
                Memuat notifikasi...
              </p>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Bell
                  size={28}
                  weight="duotone"
                  className="mx-auto text-ink-muted"
                  aria-hidden="true"
                />
                <p className="mt-2 text-xs font-semibold text-ink">
                  Belum ada notifikasi
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Notifikasi pengajuan, approval, dan status proses akan muncul di sini.
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleItemClick(item)}
                  className={`block w-full px-4 py-3 text-left transition-colors duration-150 hover:bg-subtle/80 ${
                    !item.isRead ? "bg-brand-subtle/35" : "bg-panel"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          !item.isRead ? "bg-brand" : "bg-transparent"
                        }`}
                      />
                      <p
                        className={`text-xs leading-snug ${
                          !item.isRead
                            ? "font-semibold text-ink"
                            : "font-medium text-ink-secondary"
                        }`}
                      >
                        {item.title}
                      </p>
                    </div>
                    {item.actionUrl && item.actionUrl.startsWith("/") && (
                      <ArrowUpRight
                        size={14}
                        className="mt-0.5 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p className="mt-1 pl-4 line-clamp-3 text-[11px] leading-relaxed text-ink-secondary">
                    {item.message}
                  </p>
                  <p className="mt-1.5 pl-4 font-mono text-[10px] text-ink-muted">
                    {formatDateTimeID(item.createdAt)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
