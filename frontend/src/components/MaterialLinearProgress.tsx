import { createElement } from "react";

/** React-friendly gateway to Material Web's M3 linear progress element. */
export function MaterialLinearProgress({ value, label }: { value: number; label: string }) {
  return createElement("md-linear-progress", {
    value,
    "aria-label": label,
  });
}
