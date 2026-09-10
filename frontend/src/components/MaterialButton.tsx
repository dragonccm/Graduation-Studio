import { createElement, type ButtonHTMLAttributes, type ReactNode } from "react";

export type MaterialButtonVariant = "filled" | "tonal" | "outlined" | "text";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
  children: ReactNode;
  className?: string;
  variant?: MaterialButtonVariant;
};

const tagByVariant: Record<MaterialButtonVariant, string> = {
  filled: "md-filled-button",
  tonal: "md-filled-tonal-button",
  outlined: "md-outlined-button",
  text: "md-text-button",
};

/** React-friendly gateway to the official Material Web button elements. */
export function MaterialButton({ children, className, variant = "filled", ...props }: Props) {
  const inferredVariant = className?.includes("secondary-button")
    ? "outlined"
    : className?.includes("icon-text-button") || className?.includes("dismiss")
      ? "text"
      : variant;
  return createElement(tagByVariant[inferredVariant], { ...props, className }, children);
}
