"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

export function RouteProgressBar() {
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(null);
  const [activeKey, setActiveKey] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (prevPathRef.current === null) {
      prevPathRef.current = pathname;
      return;
    }
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;

    setVisible(true);
    setActiveKey((k) => k + 1);
    const timer = window.setTimeout(() => setVisible(false), 520);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  if (!visible) return null;

  return (
    <div
      key={activeKey}
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-[2.5px] overflow-hidden"
    >
      <div className="calpadia-route-bar h-full w-full bg-gradient-to-r from-[#0D66AB] via-[#52AEF0] to-[#FB9C0E] shadow-[0_0_8px_rgba(82,174,240,0.6)]" />
    </div>
  );
}
