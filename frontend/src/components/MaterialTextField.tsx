import { createElement, useEffect, useRef } from "react";

type Props = {
  name: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  supportingText?: string;
};

type MaterialFieldElement = HTMLElement & { value: string };

/** Controlled Material 3 text field for React forms. */
export function MaterialTextField({ value, onValueChange, ...props }: Props) {
  const ref = useRef<MaterialFieldElement | null>(null);
  useEffect(() => {
    if (ref.current && ref.current.value !== value) ref.current.value = value;
  }, [value]);
  return createElement("md-outlined-text-field", {
    ...props,
    ref,
    value,
    onInput: (event: Event) => onValueChange((event.currentTarget as MaterialFieldElement).value),
  });
}

