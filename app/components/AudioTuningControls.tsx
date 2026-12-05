"use client";

import { Box, Button, Slider, Stack, Typography } from "@mui/material";
import { RestartAltRounded as ResetIcon } from "@mui/icons-material";
import {
  formatPitchSemitones,
  formatTempo,
  MaxPitchSemitones,
  MaxTempo,
  MinPitchSemitones,
  MinTempo,
  parsePitchInput,
  parseTempoInput,
  PitchStep,
  pitchSemitonesToRatio,
  TempoStep,
} from "../lib/audioTuning";
import { GetLocalizedString, Localization } from "../types/Localization";
import { MonospaceFontFamily, NoFontFamily } from "./Theme";
import NumberField from "./NumberField";

export type AudioTuningControlsProps = {
  tempo: number;
  pitchSemitones: number;
  errorMessage?: string;
  onTempoChange: (tempo: number) => void;
  onPitchChange: (semitones: number) => void;
  onReset: () => void;
};

/**
 * Two deliberately separate controls: tempo drives the source rate, pitch drives the
 * SoundTouch AudioParam. Neither slider writes the other one's value, and both accept a typed
 * value in the readout field.
 */
export default function AudioTuningControls({
  tempo,
  pitchSemitones,
  errorMessage,
  onTempoChange,
  onPitchChange,
  onReset,
}: AudioTuningControlsProps) {
  const pitchRatio = pitchSemitonesToRatio(pitchSemitones);
  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 560,
        border: "1px solid",
        borderColor: "divider",
        borderRadius: 2,
        paddingX: 2,
        paddingY: 1,
      }}
      data-testid="audio-tuning"
    >
      <Stack direction="row" alignItems="center" spacing={1.25}>
        <Typography
          variant="body2"
          fontFamily={NoFontFamily}
          sx={{ width: "3.8rem", flexShrink: 0 }}
        >
          {GetLocalizedString(Localization.PlayerTabTempo)}
        </Typography>
        <Slider
          value={tempo}
          min={MinTempo}
          max={MaxTempo}
          step={TempoStep}
          size="small"
          aria-label={GetLocalizedString(Localization.PlayerTabTempo)}
          getAriaValueText={() => formatTempo(tempo)}
          onChange={(_, value) => {
            onTempoChange(Array.isArray(value) ? value[0] : value);
          }}
          sx={{ flex: 1 }}
          data-testid="tempo-slider"
        />
        <NumberField
          value={tempo}
          format={formatTempo}
          parse={parseTempoInput}
          onCommit={onTempoChange}
          label={GetLocalizedString(Localization.PlayerTabTempoValue)}
          testId="tempo-input"
        />
      </Stack>

      <Stack direction="row" alignItems="center" spacing={1.25} paddingTop={0.25}>
        <Typography
          variant="body2"
          fontFamily={NoFontFamily}
          sx={{ width: "3.8rem", flexShrink: 0 }}
        >
          {GetLocalizedString(Localization.PlayerTabPitch)}
        </Typography>
        <Slider
          value={pitchSemitones}
          min={MinPitchSemitones}
          max={MaxPitchSemitones}
          step={PitchStep}
          size="small"
          aria-label={GetLocalizedString(Localization.PlayerTabPitch)}
          getAriaValueText={() => formatPitchSemitones(pitchSemitones)}
          onChange={(_, value) => {
            onPitchChange(Array.isArray(value) ? value[0] : value);
          }}
          sx={{ flex: 1 }}
          data-testid="pitch-slider"
        />
        <NumberField
          value={pitchSemitones}
          format={formatPitchSemitones}
          parse={parsePitchInput}
          onCommit={onPitchChange}
          label={GetLocalizedString(Localization.PlayerTabPitchValue)}
          testId="pitch-input"
        />
      </Stack>

      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Typography
          variant="caption"
          color="text.secondary"
          fontFamily={MonospaceFontFamily}
          data-testid="pitch-ratio"
        >
          pitch ratio {pitchRatio.toFixed(4)}
        </Typography>
        <Button
          size="small"
          variant="text"
          startIcon={<ResetIcon fontSize="small" />}
          onClick={onReset}
          sx={{ fontFamily: NoFontFamily, minWidth: 0 }}
        >
          {GetLocalizedString(Localization.PlayerTabResetTuning)}
        </Button>
      </Stack>
      <Typography
        variant="caption"
        color="text.secondary"
        fontFamily={NoFontFamily}
        sx={{ display: "block" }}
      >
        {GetLocalizedString(Localization.PlayerTabTuningInputHint)}
      </Typography>
      {errorMessage && (
        <Typography
          variant="caption"
          color="error.main"
          sx={{ display: "block", overflowWrap: "anywhere" }}
          data-testid="audio-engine-error"
        >
          {errorMessage}
        </Typography>
      )}
    </Box>
  );
}
