"use client";

import { Moon, Sun } from "@phosphor-icons/react";
import { useTheme } from "./theme-provider";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Ubah ke mode terang" : "Ubah ke mode gelap"}
      aria-pressed={isDark}
      className="inline-flex h-9 items-center gap-2 rounded-[6px] border border-border bg-panel px-3 text-xs font-medium text-ink transition-colors duration-150 hover:border-border-strong hover:bg-subtle active:bg-border"
    >
      {isDark ? (
        <Sun size={16} weight="regular" aria-hidden="true" className="text-accent" />
      ) : (
        <Moon size={16} weight="regular" aria-hidden="true" className="text-ink-secondary" />
      )}
      <span>{isDark ? "Mode Terang" : "Mode Gelap"}</span>
    </button>
  );
}
