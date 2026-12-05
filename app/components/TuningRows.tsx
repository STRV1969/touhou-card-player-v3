"use client";

import { Slider, Stack, Switch, Typography } from "@mui/material";
import { MonospaceFontFamily, NoFontFamily } from "./Theme";

/** The small switch that heads a stage inside a tuning panel. */
export function StageSwitch({
  label, checked, testId, onChange,
}: {
  label: string; checked: boolean; testId: string; onChange: (checked: boolean) => void;
}) {
  return (
    <Stack direction="row" alignItems="center" spacing={0.5}>
      <Switch
        size="small"
        checked={checked}
        onChange={(event) => { onChange(event.target.checked); }}
        slotProps={{ input: { "aria-label": label } }}
        data-testid={testId}
      />
      <Typography variant="body2" fontFamily={NoFontFamily}>
        {label}
      </Typography>
    </Stack>
  );
}

/** One labelled slider with its value readout, dimmed and disabled when its stage is off. */
export function SliderRow({
  label, testId, value, min, max, step, disabled, format, onChange,
}: {
  label: string; testId: string; value: number; min: number; max: number; step: number;
  disabled: boolean; format: (value: number) => string; onChange: (value: number) => void;
}) {
  return (
    <Stack direction="row" alignItems="center" spacing={1.25} sx={{ opacity: disabled ? 0.45 : 1 }}>
      <Typography
        variant="body2"
        fontFamily={NoFontFamily}
        sx={{ width: "5.5rem", flexShrink: 0, paddingLeft: 1.5 }}
      >
        {label}
      </Typography>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        size="small"
        disabled={disabled}
        aria-label={label}
        getAriaValueText={() => format(value)}
        onChange={(_, next) => {
          onChange(Array.isArray(next) ? next[0] : next);
        }}
        sx={{ flex: 1 }}
        data-testid={testId}
      />
      <Typography
        variant="body2"
        fontFamily={MonospaceFontFamily}
        textAlign="right"
        sx={{ width: "5.2rem", flexShrink: 0 }}
        data-testid={`${testId}-value`}
      >
        {format(value)}
      </Typography>
    </Stack>
  );
}

/** The panel frame both tuning panels share. */
export function TuningPanel({ testId, children }: { testId: string; children: React.ReactNode }) {
  return (
    <Stack
      data-testid={testId}
      sx={{
        width: "100%",
        maxWidth: 560,
        border: "1px solid",
        borderColor: "divider",
        borderRadius: 2,
        paddingX: 2,
        paddingY: 1,
      }}
    >
      {children}
    </Stack>
  );
}

export function StageDivider() {
  return <Stack sx={{ borderTop: "1px solid", borderColor: "divider", marginTop: 1 }} />;
}

export function PanelHint({ text }: { text: string }) {
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      fontFamily={NoFontFamily}
      sx={{ display: "block" }}
    >
      {text}
    </Typography>
  );
}
