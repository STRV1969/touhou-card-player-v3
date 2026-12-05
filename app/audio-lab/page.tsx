"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Box, Button, Container, CssBaseline, Divider, Paper, Stack, Typography,
} from "@mui/material";
import { PlayArrowRounded as PlayIcon, PauseRounded as PauseIcon } from "@mui/icons-material";
import { ThemeProvider } from "@mui/material/styles";
import Link from "next/link";
import AudioTuningControls from "../components/AudioTuningControls";
import { MonospaceFontFamily, NoFontFamily, theme } from "../components/Theme";
import {
  clampPitchSemitones,
  clampTempo,
  DefaultPitchSemitones,
  DefaultTempo,
} from "../lib/audioTuning";
import {
  createSoundTouchEngine,
  isAudioWorkletSupported,
} from "../lib/soundTouchEngine";
import type {
  AudioEngineStatus,
  SoundTouchDebugSnapshot,
  SoundTouchEngine,
} from "../lib/soundTouchEngine";

// Relative so the demo track also resolves when the site is served from a base path
// (e.g. GitHub Pages project sites at /<repo>/).
const DemoTrack = "./audio-lab-demo.wav";

export default function AudioLabPage() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const engineRef = useRef<SoundTouchEngine | null>(null);
  const [status, setStatus] = useState<AudioEngineStatus>("idle");
  const [error, setError] = useState<string>("");
  const [playing, setPlaying] = useState<boolean>(false);
  const [tempo, setTempoState] = useState<number>(DefaultTempo);
  const [pitchSemitones, setPitchState] = useState<number>(DefaultPitchSemitones);
  const [snapshot, setSnapshot] = useState<SoundTouchDebugSnapshot | null>(null);

  const ensureEngine = useCallback(async (): Promise<SoundTouchEngine> => {
    if (engineRef.current) {
      await engineRef.current.resume();
      return engineRef.current;
    }
    const audio = audioRef.current;
    if (!audio) { throw new Error("The demo audio element is not mounted."); }
    if (!isAudioWorkletSupported()) {
      throw new Error(
        "AudioWorklet is unavailable. Open this page over http://localhost or https://.",
      );
    }
    setStatus("loading");
    setError("");
    try {
      const engine = await createSoundTouchEngine({
        audio,
        tempo,
        pitchSemitones,
        volume: 0.8,
      });
      engineRef.current = engine;
      engine.setTempo(tempo);
      engine.setPitchSemitones(pitchSemitones);
      setStatus("ready");
      return engine;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setStatus("error");
      setError(message);
      throw cause;
    }
  }, [tempo, pitchSemitones]);

  const togglePlayback = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) { return; }
    if (!audio.paused) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      await ensureEngine();
      await audio.play();
      setPlaying(true);
    } catch (cause) {
      console.error("[audio-lab]", cause);
    }
  }, [ensureEngine]);

  const setTempo = useCallback((value: number) => {
    const next = clampTempo(value);
    setTempoState(next);
    engineRef.current?.setTempo(next);
  }, []);

  const setPitchSemitones = useCallback((value: number) => {
    const next = clampPitchSemitones(value);
    setPitchState(next);
    engineRef.current?.setPitchSemitones(next);
  }, []);

  const reset = useCallback(() => {
    setTempo(DefaultTempo);
    setPitchSemitones(DefaultPitchSemitones);
  }, [setPitchSemitones, setTempo]);

  useEffect(() => {
    if (status !== "ready") { return; }
    const timer = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine) { return; }
      const next = engine.debugSnapshot();
      setSnapshot(next);
      setPlaying(!audioRef.current?.paused);
      (window as typeof window & { __audioLab?: unknown }).__audioLab = next;
    }, 250);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    return () => {
      const engine = engineRef.current;
      engineRef.current = null;
      if (engine) { void engine.dispose(); }
    };
  }, []);

  const levelPercent = snapshot
    ? Math.min(100, Math.round(snapshot.outputLevel * 1000))
    : 0;

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ minHeight: "100vh", backgroundColor: "background.default", paddingY: 4 }}>
        <Container maxWidth="md">
          <Paper sx={{ padding: 3, backgroundColor: theme.custom.mainTabBackground }}>
            <Stack spacing={2}>
              <Box>
                <Typography variant="h5" fontFamily={NoFontFamily}>
                  独立变速 / 变调 · SoundTouch AudioWorklet
                </Typography>
                <Typography variant="body2" color="text.secondary" fontFamily={NoFontFamily}>
                  本地 440 Hz 测试音。变速只改变播放速率，SoundTouch 补偿音高；
                  变调只改变 <code>stNode.pitch.value</code>，播放速率保持不变。
                </Typography>
              </Box>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems="center">
                <Button
                  variant="contained"
                  size="large"
                  startIcon={playing ? <PauseIcon /> : <PlayIcon />}
                  onClick={() => { void togglePlayback(); }}
                  sx={{ minWidth: "9rem", fontFamily: NoFontFamily }}
                  data-testid="lab-play"
                >
                  {playing ? "暂停" : "播放测试音"}
                </Button>
                <Box sx={{ flex: 1 }}>
                  <Typography variant="caption" color="text.secondary" fontFamily={MonospaceFontFamily}>
                    output level {snapshot ? snapshot.outputLevel.toFixed(4) : "0.0000"}
                  </Typography>
                  <Box sx={{ height: 8, borderRadius: 1, backgroundColor: "divider", overflow: "hidden" }}>
                    <Box
                      sx={{
                        width: `${levelPercent}%`, height: "100%",
                        backgroundColor: "info.main", transition: "width 180ms linear",
                      }}
                    />
                  </Box>
                  <Typography variant="caption" color="text.secondary" fontFamily={MonospaceFontFamily}>
                    dominant frequency {snapshot ? snapshot.dominantFrequency.toFixed(1) : "0.0"} Hz
                  </Typography>
                </Box>
              </Stack>

              <audio
                ref={audioRef}
                src={DemoTrack}
                crossOrigin="anonymous"
                loop
                preload="auto"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />

              <AudioTuningControls
                tempo={tempo}
                pitchSemitones={pitchSemitones}
                errorMessage={error || undefined}
                onTempoChange={setTempo}
                onPitchChange={setPitchSemitones}
                onReset={reset}
              />

              <Divider />
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                justifyContent="space-between"
              >
                <Box>
                  <Typography variant="subtitle2" fontFamily={NoFontFamily}>
                    Live AudioParams
                  </Typography>
                  <Typography
                    component="pre"
                    fontFamily={MonospaceFontFamily}
                    fontSize="0.78rem"
                    color="text.secondary"
                    sx={{ margin: 0, whiteSpace: "pre-wrap" }}
                    data-testid="lab-snapshot"
                  >
                    {snapshot ? JSON.stringify({
                      context: snapshot.contextState,
                      sourcePlaybackRate: snapshot.sourcePlaybackRate,
                      stPlaybackRate: snapshot.stPlaybackRate,
                      stPitch: Number(snapshot.stPitch.toFixed(6)),
                      preservesPitch: snapshot.preservesPitch,
                      dominantFrequency: Number(snapshot.dominantFrequency.toFixed(1)),
                    }, null, 2) : "Click play to start the AudioWorklet graph."}
                  </Typography>
                </Box>
                <Button component={Link} href="/?locale=zh" sx={{ fontFamily: NoFontFamily }}>
                  返回播放器
                </Button>
              </Stack>
            </Stack>
          </Paper>
        </Container>
      </Box>
    </ThemeProvider>
  );
}
