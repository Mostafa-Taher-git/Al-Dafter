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
  // 1. Soft Chime — warm rising C major triad bell
  'builtin:chime': {
    cycleSec: 1.5,
    notes: [
      { freq: 523.25, start: 0.0, dur: 0.45, type: 'sine', gain: 0.16, harmonic: 2 },
      { freq: 659.25, start: 0.16, dur: 0.48, type: 'sine', gain: 0.15, harmonic: 2 },
      { freq: 783.99, start: 0.32, dur: 0.55, type: 'sine', gain: 0.14, harmonic: 2 },
      { freq: 1046.5, start: 0.48, dur: 0.72, type: 'sine', gain: 0.13, harmonic: 2 },
    ],
  },
  // 2. Crystal Drops — airy pentatonic plucks
  'builtin:crystal': {
    cycleSec: 1.65,
    notes: [
      { freq: 880.0, start: 0.0, dur: 0.34, type: 'triangle', gain: 0.14, harmonic: 3 },
      { freq: 1174.66, start: 0.18, dur: 0.34, type: 'triangle', gain: 0.13, harmonic: 3 },
      { freq: 1318.51, start: 0.36, dur: 0.42, type: 'sine', gain: 0.13, harmonic: 2 },
      { freq: 1760.0, start: 0.56, dur: 0.7, type: 'sine', gain: 0.11 },
    ],
  },
  // 3. Warm Marimba — rounded wooden motif
  'builtin:marimba': {
    cycleSec: 1.55,
    notes: [
      { freq: 392.0, start: 0.0, dur: 0.24, type: 'triangle', gain: 0.18 },
      { freq: 493.88, start: 0.15, dur: 0.24, type: 'triangle', gain: 0.18 },
      { freq: 587.33, start: 0.3, dur: 0.26, type: 'triangle', gain: 0.17 },
      { freq: 783.99, start: 0.46, dur: 0.5, type: 'sine', gain: 0.15, harmonic: 2 },
      { freq: 587.33, start: 0.68, dur: 0.45, type: 'sine', gain: 0.13 },
    ],
  },
  // 4. Calm Pulse — soft double harmonic ping
  'builtin:pulse': {
    cycleSec: 1.4,
    notes: [
      { freq: 440.0, start: 0.0, dur: 0.42, type: 'sine', gain: 0.15 },
      { freq: 659.25, start: 0.04, dur: 0.42, type: 'sine', gain: 0.1 },
      { freq: 587.33, start: 0.52, dur: 0.55, type: 'sine', gain: 0.15 },
      { freq: 880.0, start: 0.56, dur: 0.55, type: 'sine', gain: 0.09 },
    ],
  },
  // 5. Classic Bell — crisp twin calendar ring
  'builtin:classic': {
    cycleSec: 1.75,
    notes: [
      { freq: 987.77, start: 0.0, dur: 0.35, type: 'sine', gain: 0.16, harmonic: 2.5 },
      { freq: 1318.51, start: 0.14, dur: 0.42, type: 'sine', gain: 0.15, harmonic: 2.5 },
      { freq: 987.77, start: 0.66, dur: 0.35, type: 'sine', gain: 0.16, harmonic: 2.5 },
      { freq: 1318.51, start: 0.8, dur: 0.62, type: 'sine', gain: 0.15, harmonic: 2.5 },
    ],
  },
};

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
  const maxDurationMs = loop ? 20_000 : Math.ceil(melody.cycleSec * 1000) + 120;

  const scheduleCycle = (): void => {
    if (stopped) return;
    const base = ctx.currentTime + 0.02;
    for (const note of melody.notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, base + note.start);
      gain.gain.setValueAtTime(0.0001, base + note.start);
      gain.gain.exponentialRampToValueAtTime(note.gain, base + note.start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + note.start + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + note.start);
      osc.stop(base + note.start + note.dur + 0.03);

      if (note.harmonic) {
        const overtone = ctx.createOscillator();
        const overGain = ctx.createGain();
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(note.freq * note.harmonic, base + note.start);
        overGain.gain.setValueAtTime(0.0001, base + note.start);
        overGain.gain.exponentialRampToValueAtTime(note.gain * 0.25, base + note.start + 0.014);
        overGain.gain.exponentialRampToValueAtTime(0.0001, base + note.start + note.dur * 0.7);
        overtone.connect(overGain);
        overGain.connect(ctx.destination);
        overtone.start(base + note.start);
        overtone.stop(base + note.start + note.dur * 0.72 + 0.02);
      }
    }
    if (loop && !stopped) {
      loopTimer = setTimeout(scheduleCycle, Math.ceil((melody.cycleSec + 0.65) * 1000));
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

  // Safety cap: short preview <= 10s, long alarm <= 22s so audio never runs forever.
  capTimer = setTimeout(() => {
    if (activePlayback?.id === custom.id) stopRingtone();
    else cleanup();
  }, loop ? 22_000 : 10_000);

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
