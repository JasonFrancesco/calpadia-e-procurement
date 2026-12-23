"use client";

import type { InputHTMLAttributes } from "react";

export function formatThousandID(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  const cleaned = digits.replace(/^0+(?=\d)/, "");
  return cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function parseThousandID(display: string): string {
  const digits = display.replace(/\D/g, "");
  if (!digits) return "";
  return digits.replace(/^0+(?=\d)/, "");
}

interface NominalInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string | number;
  onValueChange: (rawDigits: string) => void;
}

export function NominalInput({
  value,
  onValueChange,
  ...rest
}: NominalInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={formatThousandID(value)}
      onChange={(e) => onValueChange(parseThousandID(e.target.value))}
    />
  );
}
