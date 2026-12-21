"use client";

import { cn } from "@/lib/cn";
import { useTheme } from "./theme-provider";

interface BrandLogoProps {
  compact?: boolean;
  onDarkSurface?: boolean;
  className?: string;
}

export function BrandLogo({
  compact = false,
  onDarkSurface = false,
  className,
}: BrandLogoProps) {
  const { theme } = useTheme();
  const needsLightPlaque = onDarkSurface || theme === "dark";

  if (compact) {
    return (
      <div
        className={cn(
          "inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-sidebar-accent/50 bg-brand text-xs font-bold tracking-tight text-brand-fg",
          className,
        )}
        aria-label="Calpadia E-Procurement"
      >
        EP
      </div>
    );
  }

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-[6px] transition-colors duration-150",
        needsLightPlaque && "bg-[#F8FAFC] px-2.5 py-1 shadow-xs",
        className,
      )}
    >
      <img
        src="/brand/calpadia-logo.png"
        alt="Logo Calpadia"
        width={136}
        height={50}
        fetchPriority="high"
        className="h-8 w-auto object-contain"
      />
    </div>
  );
}
