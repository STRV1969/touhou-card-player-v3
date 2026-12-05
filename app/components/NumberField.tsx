"use client";

import { useRef, useState } from "react";
import { TextField } from "@mui/material";
import { MonospaceFontFamily } from "./Theme";

export type NumberFieldProps = {
  value: number;
  format: (value: number) => string;
  /** Returns the clamped value, or null when the text is not a number. */
  parse: (text: string) => number | null;
  onCommit: (value: number) => void;
  label: string;
  testId: string;
  width?: string;
};

/**
 * A small readout that is also an input: the field keeps the text being typed in local state and
 * commits on Enter or blur. A number outside the supported range is clamped by `parse`; text that
 * is not a number leaves the value untouched; Escape cancels the edit.
 */
export default function NumberField({
  value, format, parse, onCommit, label, testId, width = "5.6rem",
}: NumberFieldProps) {
  // null means "show the current value": the field only keeps text while it is being edited,
  // so a moving slider needs no effect to stay in sync.
  const [draft, setDraft] = useState<string | null>(null);
  const cancelRef = useRef<boolean>(false);
  const text = draft ?? format(value);

  const commit = () => {
    const parsed = parse(text);
    setDraft(null);
    if (parsed === null) { return; }
    onCommit(parsed);
  };

  return (
    <TextField
      value={text}
      variant="standard"
      size="small"
      aria-label={label}
      sx={{ width, flexShrink: 0 }}
      slotProps={{
        htmlInput: {
          style: { fontFamily: MonospaceFontFamily, textAlign: "right" },
          "data-testid": testId,
          onFocus: () => { setDraft(format(value)); },
          onBlur: () => {
            if (cancelRef.current) {
              cancelRef.current = false;
              setDraft(null);
              return;
            }
            commit();
          },
          onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              cancelRef.current = true;
              event.currentTarget.blur();
            }
          },
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            setDraft(event.target.value);
          },
        },
      }}
    />
  );
}
