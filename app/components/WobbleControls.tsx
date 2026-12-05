"use client";

import { IconButton, Slider, Stack, Tooltip, Typography } from "@mui/material";
import { ShuffleRounded } from "@mui/icons-material";
import {
  formatWobbleParam,
  formatWobbleParamInput,
  parseWobbleParamInput,
  WobbleBounds,
} from "../lib/wobble";
import type { WobbleParam, WobbleParamKind, WobbleSetting, WobbleState } from "../lib/wobble";
import { GetLocalizedString, Localization } from "../types/Localization";
import { MonospaceFontFamily, NoFontFamily } from "./Theme";
import NumberField from "./NumberField";
import { PanelHint, StageDivider, StageSwitch, TuningPanel } from "./TuningRows";

export type WobbleControlsProps = {
  setting: WobbleSetting;
  /** The values actually in use for the current track (a random draw when enabled). */
  active: WobbleState;
  onChange: (setting: WobbleSetting) => void;
};

const UnitByKind: Record<WobbleParamKind, string> = {
  period: "s",
  speedRange: "%",
  semitones: "st",
};

/**
 * One wobble value: a slider (fixed value), a readout of what the current track actually uses,
 * a shuffle button that switches the value to a per-track random draw, and — while random is on —
 * the interval that draw comes from.
 */
function WobbleRow({
  kind, label, param, activeValue, testId, disabled, onChange,
}: {
  kind: WobbleParamKind;
  label: string;
  param: WobbleParam;
  activeValue: number;
  testId: string;
  disabled: boolean;
  onChange: (param: WobbleParam) => void;
}) {
  const bounds = WobbleBounds[kind];
  const random = param.random;
  return (
    <Stack direction="column" spacing={0.25} sx={{ opacity: disabled ? 0.45 : 1 }}>
      <Stack direction="row" alignItems="center" spacing={1}>
        <Typography
          variant="body2"
          fontFamily={NoFontFamily}
          sx={{ width: "4.5rem", flexShrink: 0, paddingLeft: 1.5 }}
        >
          {label}
        </Typography>
        <Slider
          value={activeValue}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          size="small"
          disabled={disabled || random}
          aria-label={label}
          getAriaValueText={() => formatWobbleParam(kind, activeValue)}
          onChange={(_, next) => {
            const value = Array.isArray(next) ? next[0] : next;
            onChange({ ...param, value });
          }}
          sx={{ flex: 1 }}
          data-testid={`${testId}-slider`}
        />
        <Typography
          variant="body2"
          fontFamily={MonospaceFontFamily}
          textAlign="right"
          sx={{ width: "4.6rem", flexShrink: 0 }}
          data-testid={`${testId}-value`}
        >
          {formatWobbleParam(kind, activeValue)}
        </Typography>
        <Tooltip title={GetLocalizedString(Localization.PlayerTabWobbleRandom)}>
          <IconButton
            size="small"
            color={random ? "secondary" : "default"}
            aria-label={GetLocalizedString(Localization.PlayerTabWobbleRandom)}
            aria-pressed={random}
            disabled={disabled}
            onClick={() => { onChange({ ...param, random: !random }); }}
            data-testid={`${testId}-random`}
          >
            <ShuffleRounded fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
      {random && (
        <Stack direction="row" alignItems="center" spacing={0.75} sx={{ paddingLeft: 3 }}>
          <Typography variant="caption" color="text.secondary" fontFamily={NoFontFamily}>
            {GetLocalizedString(Localization.PlayerTabWobbleRandomRange)}
          </Typography>
          <NumberField
            value={param.min}
            format={(value) => formatWobbleParamInput(kind, value)}
            parse={(text) => parseWobbleParamInput(kind, text)}
            onCommit={(min) => { onChange({ ...param, min }); }}
            label={`${label} min`}
            testId={`${testId}-min`}
            width="3.6rem"
          />
          <Typography variant="caption" color="text.secondary" fontFamily={MonospaceFontFamily}>
            –
          </Typography>
          <NumberField
            value={param.max}
            format={(value) => formatWobbleParamInput(kind, value)}
            parse={(text) => parseWobbleParamInput(kind, text)}
            onCommit={(max) => { onChange({ ...param, max }); }}
            label={`${label} max`}
            testId={`${testId}-max`}
            width="3.6rem"
          />
          <Typography variant="caption" color="text.secondary" fontFamily={MonospaceFontFamily}>
            {UnitByKind[kind]}
          </Typography>
        </Stack>
      )}
    </Stack>
  );
}

/**
 * The panel behind the single Wobble toggle. Each stage has a switch, a period and a range, and
 * each of those four values can be fixed or drawn per track from its own interval.
 */
export default function WobbleControls({ setting, active, onChange }: WobbleControlsProps) {
  return (
    <TuningPanel testId="wobble-tuning">
      <StageSwitch
        label={GetLocalizedString(Localization.PlayerTabWobbleSpeed)}
        checked={setting.speedEnabled}
        testId="wobble-speed-switch"
        onChange={(speedEnabled) => { onChange({ ...setting, speedEnabled }); }}
      />
      <WobbleRow
        kind="period"
        label={GetLocalizedString(Localization.PlayerTabWobblePeriod)}
        param={setting.speedPeriod}
        activeValue={active.speedPeriod}
        testId="wobble-speed-period"
        disabled={!setting.speedEnabled}
        onChange={(speedPeriod) => { onChange({ ...setting, speedPeriod }); }}
      />
      <WobbleRow
        kind="speedRange"
        label={GetLocalizedString(Localization.PlayerTabWobbleRange)}
        param={setting.speedRange}
        activeValue={active.speedRange}
        testId="wobble-speed-range"
        disabled={!setting.speedEnabled}
        onChange={(speedRange) => { onChange({ ...setting, speedRange }); }}
      />

      <StageDivider />

      <StageSwitch
        label={GetLocalizedString(Localization.PlayerTabWobblePitch)}
        checked={setting.pitchEnabled}
        testId="wobble-pitch-switch"
        onChange={(pitchEnabled) => { onChange({ ...setting, pitchEnabled }); }}
      />
      <WobbleRow
        kind="period"
        label={GetLocalizedString(Localization.PlayerTabWobblePeriod)}
        param={setting.pitchPeriod}
        activeValue={active.pitchPeriod}
        testId="wobble-pitch-period"
        disabled={!setting.pitchEnabled}
        onChange={(pitchPeriod) => { onChange({ ...setting, pitchPeriod }); }}
      />
      <WobbleRow
        kind="semitones"
        label={GetLocalizedString(Localization.PlayerTabWobbleRange)}
        param={setting.pitchSemitones}
        activeValue={active.pitchSemitones}
        testId="wobble-pitch-range"
        disabled={!setting.pitchEnabled}
        onChange={(pitchSemitones) => { onChange({ ...setting, pitchSemitones }); }}
      />

      <PanelHint text={GetLocalizedString(Localization.PlayerTabWobbleHint)} />
    </TuningPanel>
  );
}
