"use client";

import {
  Bell,
  Briefcase,
  Buildings,
  Calculator,
  CheckSquareOffset,
  ClipboardText,
  GearSix,
  Package,
  SquaresFour,
  UserCircle,
  Wallet,
} from "@phosphor-icons/react";
import type { NavIconKey } from "@/config/navigation";

interface NavIconProps {
  name: NavIconKey;
  active?: boolean;
  size?: number;
}

export function NavIcon({ name, active = false, size = 18 }: NavIconProps) {
  const weight: "fill" | "regular" = active ? "fill" : "regular";
  const common = { size, weight, "aria-hidden": true as const };

  switch (name) {
    case "dashboard":
      return <SquaresFour {...common} />;
    case "approvals":
      return <CheckSquareOffset {...common} />;
    case "budgeting":
      return <Wallet {...common} />;
    case "catalog":
      return <Package {...common} />;
    case "pr":
      return <ClipboardText {...common} />;
    case "hps":
      return <Calculator {...common} />;
    case "procurement":
      return <Briefcase {...common} />;
    case "vendors":
      return <Buildings {...common} />;
    case "admin":
      return <GearSix {...common} />;
    case "profile":
      return <UserCircle {...common} />;
    case "notifications":
      return <Bell {...common} />;
  }
}
