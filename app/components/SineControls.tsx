"use client";

import {
  formatSineAmplitude,
  formatSineFrequency,
  formatSineVoices,
  MaxSineAmplitude,
  MaxSineFrequency,
  MaxSineVoices,
  MinSineAmplitude,
  MinSineFrequency,
  MinSineVoices,
  SineAmplitudeStep,
  SineFrequencyStep,
  SineVoicesStep,
} from "../lib/sine";
import { GetLocalizedString, Localization } from "../types/Localization";
import {
  PanelHint, SliderRow, StageDivider, StageSwitch, TuningPanel,
} from "./TuningRows";

export type SineControlsProps = {
  spectrum: boolean;
  timbre: boolean;
  frequency: number;
  amplitude: number;
  voices: number;
  onSpectrumChange: (enabled: boolean) => void;
  onTimbreChange: (enabled: boolean) => void;
  onFrequencyChange: (hz: number) => void;
  onAmplitudeChange: (depth: number) => void;
  onVoicesChange: (voices: number) => void;
};

/**
 * The one panel behind the single Sine toggle: the spectral comb's spacing and depth, and the
 * sine-timbre resynthesis voice count. Each stage has its own switch inside the panel, so the
 * comb can be used without the resynthesis and the other way round. All three values are
 * worklet AudioParams, so moving a slider re-shapes the running track instead of restarting it.
 */
export default function SineControls({
  spectrum,
  timbre,
  frequency,
  amplitude,
  voices,
  onSpectrumChange,
  onTimbreChange,
  onFrequencyChange,
  onAmplitudeChange,
  onVoicesChange,
}: SineControlsProps) {
  return (
    <TuningPanel testId="sine-tuning">
      <StageSwitch
        label={GetLocalizedString(Localization.PlayerTabSineSpectrum)}
        checked={spectrum}
        testId="sine-spectrum-switch"
        onChange={onSpectrumChange}
      />
      <SliderRow
        label={GetLocalizedString(Localization.PlayerTabSineFrequency)}
        testId="sine-frequency-slider"
        value={frequency}
        min={MinSineFrequency}
        max={MaxSineFrequency}
        step={SineFrequencyStep}
        disabled={!spectrum}
        format={formatSineFrequency}
        onChange={onFrequencyChange}
      />
      <SliderRow
        label={GetLocalizedString(Localization.PlayerTabSineAmplitude)}
        testId="sine-amplitude-slider"
        value={amplitude}
        min={MinSineAmplitude}
        max={MaxSineAmplitude}
        step={SineAmplitudeStep}
        disabled={!spectrum}
        format={formatSineAmplitude}
        onChange={onAmplitudeChange}
      />

      <StageDivider />

      <StageSwitch
        label={GetLocalizedString(Localization.PlayerTabSineTimbre)}
        checked={timbre}
        testId="sine-timbre-switch"
        onChange={onTimbreChange}
      />
      <SliderRow
        label={GetLocalizedString(Localization.PlayerTabSineVoices)}
        testId="sine-voices-slider"
        value={voices}
        min={MinSineVoices}
        max={MaxSineVoices}
        step={SineVoicesStep}
        disabled={!timbre}
        format={formatSineVoices}
        onChange={onVoicesChange}
      />

      <PanelHint text={GetLocalizedString(Localization.PlayerTabSineHint)} />
    </TuningPanel>
  );
}
