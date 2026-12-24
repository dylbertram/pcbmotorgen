import type { PreconditionLevel } from "../../types/kicad";

const FIELD_LABELS: Record<string, string> = {
  num_layers: "Copper layers",
  active_area_length_m: "Active length",
  board_width_m: "Board width",
  design_rules: "Design rules",
  trace_width_mm: "Trace width",
};

export function warningClasses(level: PreconditionLevel): string {
  switch (level) {
    case "error":
      return "border-rose-500/60 bg-rose-500/10 text-rose-200";
    case "warning":
      return "border-amber-500/60 bg-amber-500/10 text-amber-200";
    case "info":
      return "border-sky-500/40 bg-sky-500/10 text-sky-200";
  }
}

export function warningPillClasses(level: PreconditionLevel): string {
  switch (level) {
    case "error":
      return "border-rose-500/40 bg-rose-500/15 text-rose-200";
    case "warning":
      return "border-amber-500/40 bg-amber-500/15 text-amber-200";
    case "info":
      return "border-sky-500/40 bg-sky-500/15 text-sky-200";
  }
}

export function warningLabel(level: PreconditionLevel): string {
  switch (level) {
    case "error":
      return "Error";
    case "warning":
      return "Warning";
    case "info":
      return "Info";
  }
}

export function warningFieldLabel(field: string | null | undefined): string | null {
  if (!field) return null;
  const known = FIELD_LABELS[field];
  if (known) return known;
  const plain = field.replaceAll("_", " ").trim();
  return plain ? plain[0].toUpperCase() + plain.slice(1) : null;
}
