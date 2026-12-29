import { BUILTIN_RINGTONES, DEFAULT_RINGTONE_ID, SILENT_RINGTONE_ID } from '../shared/calendar.js';
import type { CustomRingtoneEntry } from '../shared/types.js';
import { loadAssetBytes } from './assets';

interface ActivePlayback {
  id: string;
  stop: () => void;
}

type NoteSpec = {
  freq: number;
  start: number;
  dur: number;
  type: OscillatorType;
  gain: number;
  harmonic?: number;
};

const BUILTIN_MELODIES: Record<string, { cycleSec: number; notes: NoteSpec[] }> = {
  // 1. Soft Chime — rich, full phone-alarm rising triad melody
  'builtin:chime': {
    cycleSec: 2.35,
    notes: [
      { freq: 523.25, start: 0.0, dur: 0.42, type: 'triangle', gain: 0.36, harmonic: 2 },
      { freq: 659.25, start: 0.18, dur: 0.44, type: 'triangle', gain: 0.36, harmonic: 2 },
      { freq: 783.99, start: 0.36, dur: 0.48, type: 'triangle', gain: 0.38, harmonic: 2 },
      { freq: 1046.5, start: 0.56, dur: 0.62, type: 'sine', gain: 0.4, harmonic: 2 },
      { freq: 783.99, start: 1.18, dur: 0.34, type: 'triangle', gain: 0.34, harmonic: 2 },
      { freq: 1046.5, start: 1.4, dur: 0.72, type: 'sine', gain: 0.42, harmonic: 2 },
    ],
  },
  // 2. Crystal Drops — bright resonant sparkling alarm phrase
  'builtin:crystal': {
    cycleSec: 2.45,
    notes: [
      { freq: 880.0, start: 0.0, dur: 0.36, type: 'triangle', gain: 0.36, harmonic: 2 },
      { freq: 1174.66, start: 0.18, dur: 0.36, type: 'triangle', gain: 0.36, harmonic: 2 },
      { freq: 1318.51, start: 0.36, dur: 0.44, type: 'sine', gain: 0.38, harmonic: 2 },
      { freq: 1760.0, start: 0.58, dur: 0.58, type: 'sine', gain: 0.36, harmonic: 1.5 },
      { freq: 1318.51, start: 1.22, dur: 0.36, type: 'triangle', gain: 0.36, harmonic: 2 },
      { freq: 1760.0, start: 1.46, dur: 0.74, type: 'sine', gain: 0.4, harmonic: 2 },
    ],
  },
  // 3. Warm Marimba — bold rhythmic phone-alarm marimba hook
  'builtin:marimba': {
    cycleSec: 2.3,
    notes: [
      { freq: 392.0, start: 0.0, dur: 0.28, type: 'triangle', gain: 0.42, harmonic: 2 },
      { freq: 493.88, start: 0.17, dur: 0.28, type: 'triangle', gain: 0.42, harmonic: 2 },
      { freq: 587.33, start: 0.34, dur: 0.3, type: 'triangle', gain: 0.42, harmonic: 2 },
      { freq: 783.99, start: 0.52, dur: 0.46, type: 'sine', gain: 0.42, harmonic: 2 },
      { freq: 587.33, start: 0.98, dur: 0.28, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 783.99, start: 1.2, dur: 0.36, type: 'triangle', gain: 0.42, harmonic: 2 },
      { freq: 987.77, start: 1.46, dur: 0.65, type: 'sine', gain: 0.42, harmonic: 2 },
    ],
  },
  // 4. Calm Pulse — resonant dual-chord wake pulse
  'builtin:pulse': {
    cycleSec: 2.2,
    notes: [
      { freq: 440.0, start: 0.0, dur: 0.48, type: 'triangle', gain: 0.38, harmonic: 2 },
      { freq: 659.25, start: 0.04, dur: 0.48, type: 'sine', gain: 0.32 },
      { freq: 587.33, start: 0.58, dur: 0.52, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 880.0, start: 0.62, dur: 0.52, type: 'sine', gain: 0.34 },
      { freq: 659.25, start: 1.26, dur: 0.68, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 987.77, start: 1.3, dur: 0.68, type: 'sine', gain: 0.34 },
    ],
  },
  // 5. Classic Bell — unmistakable loud twin alarm ring
  'builtin:classic': {
    cycleSec: 2.4,
    notes: [
      { freq: 987.77, start: 0.0, dur: 0.34, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 1318.51, start: 0.14, dur: 0.4, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 987.77, start: 0.58, dur: 0.34, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 1318.51, start: 0.72, dur: 0.44, type: 'triangle', gain: 0.42, harmonic: 2 },
      { freq: 987.77, start: 1.26, dur: 0.34, type: 'triangle', gain: 0.4, harmonic: 2 },
      { freq: 1318.51, start: 1.4, dur: 0.7, type: 'triangle', gain: 0.42, harmonic: 2 },
    ],
  },
};

/** Runaway ceiling only for unattended looping alarms (10 minutes); user Dismiss/Snooze stops instantly. */
const LOOP_RUNAWAY_CAP_MS = 10 * 60 * 1000;

let activePlayback: ActivePlayback | null = null;
const playbackListeners = new Set<(playingId: string | null) => void>();

function notifyListeners(): void {
  const id = activePlayback?.id ?? null;
  for (const listener of playbackListeners) listener(id);
}

export function subscribeRingtonePlayback(listener: (playingId: string | null) => void): () => void {
  playbackListeners.add(listener);
  listener(activePlayback?.id ?? null);
  return () => { playbackListeners.delete(listener); };
}

export function getPlayingRingtoneId(): string | null {
  return activePlayback?.id ?? null;
}

export function stopRingtone(): void {
  if (!activePlayback) return;
  const current = activePlayback;
  activePlayback = null;
  try { current.stop(); } catch { /* ignore audio cleanup error */ }
  notifyListeners();
}

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function playSynthMelody(id: string, loop: boolean): boolean {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return false;
  const melody = BUILTIN_MELODIES[id] ?? BUILTIN_MELODIES[DEFAULT_RINGTONE_ID]!;
  let ctx: AudioContext;
  try {
    ctx = new Ctor();
  } catch {
    return false;
  }
  let stopped = false;
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  let loopTimer: ReturnType<typeof setTimeout> | null = null;
  const maxDurationMs = loop ? LOOP_RUNAWAY_CAP_MS : Math.ceil(melody.cycleSec * 1000) + 180;

  // Route through a gentle compressor + master gain so built-in alarms stay loud,
  // full, and clearly audible like a real phone alarm without digital clipping.
  const master = ctx.createGain();
  master.gain.value = 1.15;
  let outputNode: AudioNode = master;
  if (typeof ctx.createDynamicsCompressor === 'function') {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.12;
    master.connect(comp);
    comp.connect(ctx.destination);
    outputNode = master;
  } else {
    master.connect(ctx.destination);
  }

  const scheduleCycle = (): void => {
    if (stopped) return;
    const base = ctx.currentTime + 0.02;
    for (const note of melody.notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, base + note.start);
      gain.gain.setValueAtTime(0.0001, base + note.start);
      gain.gain.exponentialRampToValueAtTime(note.gain, base + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + note.start + note.dur);
      osc.connect(gain);
      gain.connect(outputNode);
      osc.start(base + note.start);
      osc.stop(base + note.start + note.dur + 0.03);

      if (note.harmonic) {
        const overtone = ctx.createOscillator();
        const overGain = ctx.createGain();
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(note.freq * note.harmonic, base + note.start);
        overGain.gain.setValueAtTime(0.0001, base + note.start);
        overGain.gain.exponentialRampToValueAtTime(note.gain * 0.34, base + note.start + 0.012);
        overGain.gain.exponentialRampToValueAtTime(0.0001, base + note.start + note.dur * 0.78);
        overtone.connect(overGain);
        overGain.connect(outputNode);
        overtone.start(base + note.start);
        overtone.stop(base + note.start + note.dur * 0.8 + 0.02);
      }
    }
    if (loop && !stopped) {
      loopTimer = setTimeout(scheduleCycle, Math.ceil((melody.cycleSec + 0.45) * 1000));
    }
  };

  const cleanup = (): void => {
    if (stopped) return;
    stopped = true;
    if (endTimer) clearTimeout(endTimer);
    if (loopTimer) clearTimeout(loopTimer);
    void ctx.close().catch(() => undefined);
  };

  activePlayback = { id, stop: cleanup };
  notifyListeners();
  void ctx.resume().catch(() => undefined);
  scheduleCycle();
  endTimer = setTimeout(() => {
    if (activePlayback?.id === id) stopRingtone();
    else cleanup();
  }, maxDurationMs);
  return true;
}

export async function playRingtone(
  ringtoneId: string | undefined,
  customRingtones: readonly CustomRingtoneEntry[] = [],
  options: { loop?: boolean } = {},
): Promise<boolean> {
  stopRingtone();
  const id = ringtoneId || DEFAULT_RINGTONE_ID;
  if (id === SILENT_RINGTONE_ID) return false;
  const loop = Boolean(options.loop);

  if (BUILTIN_RINGTONES.some((item) => item.id === id)) {
    return playSynthMelody(id, loop);
  }

  const custom = customRingtones.find((entry) => entry.id === id);
  if (!custom) {
    return playSynthMelody(DEFAULT_RINGTONE_ID, loop);
  }

  const loaded = await loadAssetBytes(custom.asset).catch(() => null);
  if (!loaded || loaded.bytes.byteLength === 0) {
    return playSynthMelody(DEFAULT_RINGTONE_ID, loop);
  }

  const copy = new Uint8Array(loaded.bytes.byteLength);
  copy.set(loaded.bytes);
  const blobUrl = URL.createObjectURL(new Blob([copy], { type: loaded.mime || custom.mime || 'audio/mpeg' }));
  const audio = new Audio(blobUrl);
  audio.volume = 1.0;
  audio.loop = loop;

  let cleaned = false;
  let capTimer: ReturnType<typeof setTimeout> | null = null;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    if (capTimer) clearTimeout(capTimer);
    audio.pause();
    audio.src = '';
    URL.revokeObjectURL(blobUrl);
  };

  activePlayback = { id: custom.id, stop: cleanup };
  notifyListeners();

  audio.addEventListener('ended', () => {
    if (!loop && activePlayback?.id === custom.id) stopRingtone();
  });
  audio.addEventListener('error', () => {
    if (activePlayback?.id === custom.id) stopRingtone();
  });

  // Preview plays up to 10s; looping alarms keep ringing continuously until Dismiss/Snooze
  // (with a generous 10-minute runaway ceiling only if left completely unattended).
  capTimer = setTimeout(() => {
    if (activePlayback?.id === custom.id) stopRingtone();
    else cleanup();
  }, loop ? LOOP_RUNAWAY_CAP_MS : 10_000);

  try {
    await audio.play();
    return true;
  } catch {
    if (activePlayback?.id === custom.id) stopRingtone();
    else cleanup();
    return false;
  }
}

/** Measure duration (in seconds) of a local audio file before saving, with safe timeout. */
export function probeAudioDuration(file: File): Promise<number | undefined> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (value: number | undefined): void => {
      clearTimeout(timer);
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(undefined), 1800);
    audio.addEventListener('loadedmetadata', () => {
      const sec = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration * 10) / 10 : undefined;
      done(sec);
    }, { once: true });
    audio.addEventListener('error', () => done(undefined), { once: true });
    audio.src = url;
  });
}
