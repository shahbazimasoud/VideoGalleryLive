export type SoundboardTrackKind = 'music' | 'sfx';

export interface SoundboardTrackMeta {
  id: string;
  kind: SoundboardTrackKind;
  labelFa: string;
  labelEn: string;
  categoryFa: string;
  categoryEn: string;
  durationSeconds: number;
  builtIn: boolean;
  icon: 'intro' | 'ambient' | 'interlude' | 'outro' | 'applause' | 'chime' | 'ding' | 'whoosh' | 'drum' | 'buzz' | 'custom';
}

export interface SoundboardMixerSnapshot {
  activeMusicId: string | null;
  musicPlaying: boolean;
  musicPaused: boolean;
  musicProgress: number; // 0..1
  musicElapsed: number;
  musicDuration: number;
  activeSfxIds: string[];
  isDucking: boolean;
}

export interface SoundboardMixerOptions {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  micGain: number; // 0..1.5
  micMuted: boolean;
  monitorEnabled: boolean;
  autoDuck: boolean;
  loopMusic: boolean;
  fadeSeconds: number; // 0.3..4
}

export const BUILT_IN_SOUNDBOARD_TRACKS: SoundboardTrackMeta[] = [
  {
    id: 'music-intro',
    kind: 'music',
    labelFa: 'موسیقی مقدمه',
    labelEn: 'Intro Theme',
    categoryFa: 'شروع',
    categoryEn: 'Intro',
    durationSeconds: 10,
    builtIn: true,
    icon: 'intro',
  },
  {
    id: 'music-ambient',
    kind: 'music',
    labelFa: 'پس‌زمینه آرام',
    labelEn: 'Ambient Bed',
    categoryFa: 'زیرصدا',
    categoryEn: 'Bed',
    durationSeconds: 12,
    builtIn: true,
    icon: 'ambient',
  },
  {
    id: 'music-interlude',
    kind: 'music',
    labelFa: 'میان‌برنامه',
    labelEn: 'Interlude Sting',
    categoryFa: 'انتقال',
    categoryEn: 'Break',
    durationSeconds: 6,
    builtIn: true,
    icon: 'interlude',
  },
  {
    id: 'music-outro',
    kind: 'music',
    labelFa: 'پایان برنامه',
    labelEn: 'Outro Theme',
    categoryFa: 'اختتامیه',
    categoryEn: 'Outro',
    durationSeconds: 10,
    builtIn: true,
    icon: 'outro',
  },
  {
    id: 'sfx-chime',
    kind: 'sfx',
    labelFa: 'زنگ خبر',
    labelEn: 'Studio Chime',
    categoryFa: 'اعلان',
    categoryEn: 'Cue',
    durationSeconds: 1.5,
    builtIn: true,
    icon: 'chime',
  },
  {
    id: 'sfx-applause',
    kind: 'sfx',
    labelFa: 'تشویق حضار',
    labelEn: 'Applause',
    categoryFa: 'واکنش',
    categoryEn: 'Crowd',
    durationSeconds: 3.4,
    builtIn: true,
    icon: 'applause',
  },
  {
    id: 'sfx-ding',
    kind: 'sfx',
    labelFa: 'تایید (دینگ)',
    labelEn: 'Bright Ding',
    categoryFa: 'نکته',
    categoryEn: 'Bell',
    durationSeconds: 1.1,
    builtIn: true,
    icon: 'ding',
  },
  {
    id: 'sfx-whoosh',
    kind: 'sfx',
    labelFa: 'انتقال نرم',
    labelEn: 'Soft Whoosh',
    categoryFa: 'ترانزیشن',
    categoryEn: 'Sweep',
    durationSeconds: 0.9,
    builtIn: true,
    icon: 'whoosh',
  },
  {
    id: 'sfx-drum',
    kind: 'sfx',
    labelFa: 'ضربه استودیویی',
    labelEn: 'Rimshot Sting',
    categoryFa: 'تاکید',
    categoryEn: 'Hit',
    durationSeconds: 1.6,
    builtIn: true,
    icon: 'drum',
  },
  {
    id: 'sfx-buzz',
    kind: 'sfx',
    labelFa: 'هشدار نرم',
    labelEn: 'Soft Buzz',
    categoryFa: 'خطا',
    categoryEn: 'Alert',
    durationSeconds: 0.8,
    builtIn: true,
    icon: 'buzz',
  },
];

// --- Pure Web Audio buffer synthesis for zero-dependency studio presets ---

function createStereoBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  return ctx.createBuffer(2, Math.max(1, Math.floor(sampleRate * seconds)), sampleRate);
}

function addSoftTone(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  freq: number,
  startSec: number,
  durSec: number,
  amp: number,
  pan = 0,
  attackSec = 0.04,
  releaseSec = 0.2,
  harmonic2 = 0.2,
  harmonic3 = 0.06
) {
  const startIdx = Math.max(0, Math.floor(startSec * sr));
  const endIdx = Math.min(left.length, Math.floor((startSec + durSec) * sr));
  const lGain = amp * Math.cos(((pan + 1) * Math.PI) / 4);
  const rGain = amp * Math.sin(((pan + 1) * Math.PI) / 4);
  const att = Math.max(1, Math.floor(attackSec * sr));
  const rel = Math.max(1, Math.floor(releaseSec * sr));
  const twoPi = Math.PI * 2;
  for (let i = startIdx; i < endIdx; i++) {
    const t = (i - startIdx) / sr;
    const pos = i - startIdx;
    const rem = endIdx - i;
    let env = 1;
    if (pos < att) env = pos / att;
    else if (rem < rel) env = rem / rel;
    // gentle natural decay
    env *= Math.exp(-t * 0.45 / Math.max(0.4, durSec));
    const s =
      Math.sin(twoPi * freq * t) +
      harmonic2 * Math.sin(twoPi * freq * 2 * t) +
      harmonic3 * Math.sin(twoPi * freq * 3 * t);
    left[i] += s * env * lGain;
    right[i] += s * env * rGain;
  }
}

function applySoftLimiter(buf: AudioBuffer, ceiling = 0.88) {
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = buf.getChannelData(ch);
    let peak = 0;
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
    if (peak > ceiling && peak > 0) {
      const scale = ceiling / peak;
      for (let i = 0; i < data.length; i++) data[i] *= scale;
    }
  }
}

function applyLoopCrossfade(buf: AudioBuffer, fadeSec = 0.18) {
  const n = Math.min(Math.floor(buf.sampleRate * fadeSec), Math.floor(buf.length / 6));
  if (n <= 1) return;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      const tailIdx = d.length - n + i;
      const mixed = d[tailIdx] * (1 - k) + d[i] * k;
      d[tailIdx] = mixed;
      d[i] = d[i] * Math.min(1, k * 2) * 0.5 + mixed * (1 - Math.min(1, k * 2)) * 0.5;
    }
  }
}

function synthesizeIntroTheme(ctx: BaseAudioContext): AudioBuffer {
  const dur = 10;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);

  // Warm uplifting broadcast chord progression: Cmaj9 -> Gadd9 -> Am9 -> Fmaj7
  const chords = [
    { t: 0.0, d: 2.6, notes: [130.81, 196.0, 246.94, 293.66, 329.63] },
    { t: 2.5, d: 2.6, notes: [98.0, 196.0, 220.0, 246.94, 293.66] },
    { t: 5.0, d: 2.6, notes: [110.0, 164.81, 196.0, 246.94, 261.63] },
    { t: 7.5, d: 2.5, notes: [87.31, 174.61, 220.0, 261.63, 329.63] },
  ];
  for (const ch of chords) {
    ch.notes.forEach((f, idx) => {
      addSoftTone(l, r, sr, f, ch.t + idx * 0.03, ch.d, idx === 0 ? 0.16 : 0.1, (idx - 2) * 0.2, 0.14, 0.55, 0.18, 0.05);
    });
  }
  // Gentle Rhodes-like top arpeggio
  const arp = [523.25, 659.25, 587.33, 493.88, 523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440.0, 493.88, 523.25, 659.25, 587.33, 523.25];
  arp.forEach((f, i) => {
    addSoftTone(l, r, sr, f, i * 0.625, 0.85, 0.075, i % 2 === 0 ? -0.35 : 0.35, 0.02, 0.35, 0.14, 0.03);
  });
  applyLoopCrossfade(buf, 0.22);
  applySoftLimiter(buf, 0.82);
  return buf;
}

function synthesizeAmbientBed(ctx: BaseAudioContext): AudioBuffer {
  const dur = 12;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);

  // Subtle calm podcast bed (very low distractions, smooth mid-cut feel)
  const pads = [
    { t: 0.0, d: 4.5, notes: [110.0, 164.81, 220.0, 261.63] },
    { t: 4.0, d: 4.5, notes: [87.31, 130.81, 174.61, 220.0] },
    { t: 8.0, d: 4.0, notes: [98.0, 146.83, 196.0, 246.94] },
  ];
  for (const p of pads) {
    p.notes.forEach((f, i) => {
      addSoftTone(l, r, sr, f, p.t, p.d, 0.11, (i - 1.5) * 0.25, 0.65, 0.9, 0.09, 0.0);
    });
  }
  // Very light warm shimmer pulses
  [1.0, 3.0, 5.0, 7.0, 9.0, 11.0].forEach((t, idx) => {
    const f = [329.63, 392.0, 349.23, 440.0, 392.0, 329.63][idx];
    addSoftTone(l, r, sr, f, t, 1.8, 0.038, idx % 2 === 0 ? -0.3 : 0.3, 0.18, 0.7, 0.05, 0);
  });
  applyLoopCrossfade(buf, 0.35);
  applySoftLimiter(buf, 0.7);
  return buf;
}

function synthesizeInterludeSting(ctx: BaseAudioContext): AudioBuffer {
  const dur = 6;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);

  const notes = [392.0, 493.88, 587.33, 783.99, 659.25, 587.33, 493.88, 523.25];
  notes.forEach((f, i) => {
    addSoftTone(l, r, sr, f, 0.08 + i * 0.28, 0.9, 0.14, (i - 3.5) * 0.16, 0.015, 0.4, 0.2, 0.04);
  });
  // Soft sustaining final chord
  [130.81, 261.63, 329.63, 392.0, 523.25].forEach((f, i) => {
    addSoftTone(l, r, sr, f, 2.25, 3.65, 0.11, (i - 2) * 0.18, 0.12, 1.2, 0.1, 0.02);
  });
  applySoftLimiter(buf, 0.85);
  return buf;
}

function synthesizeOutroTheme(ctx: BaseAudioContext): AudioBuffer {
  const dur = 10;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);

  const chords = [
    { t: 0.0, d: 3.1, notes: [110.0, 164.81, 246.94, 261.63, 329.63] },
    { t: 3.0, d: 3.1, notes: [87.31, 130.81, 174.61, 220.0, 261.63] },
    { t: 6.0, d: 4.0, notes: [130.81, 196.0, 246.94, 329.63, 392.0] },
  ];
  chords.forEach((ch, ci) => {
    ch.notes.forEach((f, i) => {
      addSoftTone(l, r, sr, f, ch.t, ch.d, i === 0 ? 0.15 : 0.1, (i - 2) * 0.2, 0.22, ci === 2 ? 1.8 : 0.7, 0.12, 0.03);
    });
  });
  const melody = [659.25, 587.33, 523.25, 493.88, 523.25, 392.0, 523.25];
  melody.forEach((f, i) => {
    addSoftTone(l, r, sr, f, 0.4 + i * 1.15, 1.5, 0.075, i % 2 === 0 ? 0.25 : -0.25, 0.04, 0.65, 0.1, 0.0);
  });
  applySoftLimiter(buf, 0.82);
  return buf;
}

function synthesizeChime(ctx: BaseAudioContext): AudioBuffer {
  const buf = createStereoBuffer(ctx, 1.5);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  addSoftTone(l, r, sr, 587.33, 0.0, 0.75, 0.36, -0.2, 0.008, 0.45, 0.25, 0.08);
  addSoftTone(l, r, sr, 880.0, 0.17, 1.25, 0.38, 0.2, 0.008, 0.85, 0.22, 0.08);
  applySoftLimiter(buf, 0.88);
  return buf;
}

function synthesizeDing(ctx: BaseAudioContext): AudioBuffer {
  const buf = createStereoBuffer(ctx, 1.1);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  addSoftTone(l, r, sr, 1046.5, 0.0, 1.05, 0.42, 0, 0.004, 0.9, 0.28, 0.12);
  addSoftTone(l, r, sr, 2093.0, 0.0, 0.6, 0.12, 0.15, 0.004, 0.5, 0, 0);
  applySoftLimiter(buf, 0.88);
  return buf;
}

function synthesizeApplause(ctx: BaseAudioContext): AudioBuffer {
  const dur = 3.4;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);

  // Soft crowd clap cloud made from randomized bandpass-like bursts
  const claps = 175;
  for (let c = 0; c < claps; c++) {
    const start = Math.random() * (dur - 0.35);
    const len = Math.floor((0.02 + Math.random() * 0.035) * sr);
    const startIdx = Math.floor(start * sr);
    const pan = (Math.random() - 0.5) * 1.4;
    const lg = Math.cos(((pan + 1) * Math.PI) / 4);
    const rg = Math.sin(((pan + 1) * Math.PI) / 4);
    const envGlobal =
      start < 0.35 ? start / 0.35 : start > dur - 1.1 ? Math.max(0, (dur - start) / 1.1) : 1;
    const amp = (0.08 + Math.random() * 0.11) * envGlobal;
    let lp = 0;
    for (let i = 0; i < len && startIdx + i < l.length; i++) {
      const k = i / len;
      const e = Math.exp(-k * 6.5) * Math.sin(k * Math.PI);
      const raw = Math.random() * 2 - 1;
      lp = lp * 0.55 + raw * 0.45;
      const sample = (raw - lp * 0.6) * e * amp;
      l[startIdx + i] += sample * lg;
      r[startIdx + i] += sample * rg;
    }
  }
  applySoftLimiter(buf, 0.82);
  return buf;
}

function synthesizeWhoosh(ctx: BaseAudioContext): AudioBuffer {
  const dur = 0.9;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < l.length; i++) {
    const k = i / l.length;
    const env = Math.sin(k * Math.PI) ** 1.6;
    const alpha = 0.04 + Math.sin(k * Math.PI) * 0.28;
    const noise = Math.random() * 2 - 1;
    y1 += alpha * (noise - y1);
    y2 += alpha * 0.65 * (y1 - y2);
    const s = (y1 - y2 * 0.5) * env * 1.15;
    const pan = -0.65 + k * 1.3;
    l[i] = s * Math.cos(((pan + 1) * Math.PI) / 4);
    r[i] = s * Math.sin(((pan + 1) * Math.PI) / 4);
  }
  applySoftLimiter(buf, 0.82);
  return buf;
}

function synthesizeDrumSting(ctx: BaseAudioContext): AudioBuffer {
  const dur = 1.6;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);

  const addTom = (start: number, f0: number, f1: number, durS: number, amp: number, pan: number) => {
    const sIdx = Math.floor(start * sr);
    const len = Math.floor(durS * sr);
    let phase = 0;
    const lg = Math.cos(((pan + 1) * Math.PI) / 4);
    const rg = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < len && sIdx + i < l.length; i++) {
      const k = i / len;
      const f = f0 * Math.pow(f1 / f0, k);
      phase += (Math.PI * 2 * f) / sr;
      const env = Math.exp(-k * 5.2);
      const s = Math.sin(phase) * env * amp;
      l[sIdx + i] += s * lg;
      r[sIdx + i] += s * rg;
    }
  };
  const addNoiseHit = (start: number, durS: number, decay: number, amp: number) => {
    const sIdx = Math.floor(start * sr);
    const len = Math.floor(durS * sr);
    let prev = 0;
    for (let i = 0; i < len && sIdx + i < l.length; i++) {
      const k = i / len;
      const env = Math.exp(-k * decay);
      const n = Math.random() * 2 - 1;
      const hp = n - prev * 0.7;
      prev = n;
      l[sIdx + i] += hp * env * amp;
      r[sIdx + i] += hp * env * amp * 0.92;
    }
  };

  // Classic ba-dum-tss!
  addTom(0.02, 195, 95, 0.24, 0.52, -0.15);
  addNoiseHit(0.02, 0.14, 9, 0.16);
  addTom(0.24, 150, 72, 0.28, 0.58, 0.15);
  addNoiseHit(0.49, 0.95, 3.6, 0.28);
  applySoftLimiter(buf, 0.85);
  return buf;
}

function synthesizeSoftBuzz(ctx: BaseAudioContext): AudioBuffer {
  const dur = 0.8;
  const buf = createStereoBuffer(ctx, dur);
  const sr = buf.sampleRate;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  [0.0, 0.34].forEach((t) => {
    addSoftTone(l, r, sr, 165, t, 0.26, 0.3, 0, 0.015, 0.06, 0.42, 0.28);
    addSoftTone(l, r, sr, 123.5, t, 0.26, 0.2, 0, 0.015, 0.06, 0.3, 0.15);
  });
  applySoftLimiter(buf, 0.78);
  return buf;
}

export class PodcastAudioMixer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private micGainNode: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFadeGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private mixedDest: MediaStreamAudioDestinationNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private buffers = new Map<string, AudioBuffer>();
  private remoteInputs = new Map<
    string,
    {
      source: MediaStreamAudioSourceNode;
      gain: GainNode;
      userGain: number;
      muted: boolean;
    }
  >();
  private musicSource: AudioBufferSourceNode | null = null;
  private activeMusicId: string | null = null;
  private musicPaused = false;
  private musicOffsetSec = 0;
  private musicStartCtxTime = 0;
  private musicDuration = 0;
  private activeSfx = new Map<string, AudioBufferSourceNode>();
  private stopMusicTimer: number | null = null;
  private duckTimer: number | null = null;
  private progressTimer: number | null = null;
  private isDucking = false;
  private lastSpeechMs = 0;

  private opts: SoundboardMixerOptions = {
    musicVolume: 0.45,
    sfxVolume: 0.7,
    micGain: 1.0,
    micMuted: false,
    monitorEnabled: true,
    autoDuck: true,
    loopMusic: true,
    fadeSeconds: 1.2,
  };

  private onSnapshot?: (snap: SoundboardMixerSnapshot) => void;

  constructor(onSnapshot?: (snap: SoundboardMixerSnapshot) => void) {
    this.onSnapshot = onSnapshot;
  }

  public init(): boolean {
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 1;

    const masterAnalyser = ctx.createAnalyser();
    masterAnalyser.fftSize = 64;
    masterAnalyser.smoothingTimeConstant = 0.74;

    const mixedDest = ctx.createMediaStreamDestination();

    const micGainNode = ctx.createGain();
    micGainNode.gain.value = this.opts.micMuted ? 0 : this.opts.micGain;

    const micAnalyser = ctx.createAnalyser();
    micAnalyser.fftSize = 256;
    micAnalyser.smoothingTimeConstant = 0.6;

    const musicFadeGain = ctx.createGain();
    musicFadeGain.gain.value = 1;

    const musicBus = ctx.createGain();
    musicBus.gain.value = this.opts.musicVolume;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.opts.sfxVolume;

    // Monitor ONLY routes music + SFX to host speakers/headphones (never mic -> zero feedback loop!)
    const monitorGain = ctx.createGain();
    monitorGain.gain.value = this.opts.monitorEnabled ? 0.85 : 0;

    // Routing graph
    micGainNode.connect(masterGain);

    musicFadeGain.connect(musicBus);
    musicBus.connect(masterGain);
    musicBus.connect(monitorGain);

    sfxBus.connect(masterGain);
    sfxBus.connect(monitorGain);

    monitorGain.connect(ctx.destination);
    masterGain.connect(masterAnalyser);
    masterGain.connect(mixedDest);

    this.masterGain = masterGain;
    this.masterAnalyser = masterAnalyser;
    this.mixedDest = mixedDest;
    this.micGainNode = micGainNode;
    this.micAnalyser = micAnalyser;
    this.musicFadeGain = musicFadeGain;
    this.musicBus = musicBus;
    this.sfxBus = sfxBus;
    this.monitorGain = monitorGain;

    this.startDuckMonitor();
    this.startProgressTicker();
    return true;
  }

  public async resume(): Promise<void> {
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
  }

  public getMixedStream(): MediaStream | null {
    return this.mixedDest?.stream ?? null;
  }

  public getMasterAnalyser(): AnalyserNode | null {
    return this.masterAnalyser;
  }

  public setMicStream(stream: MediaStream | null): void {
    if (!this.ctx) this.init();
    if (!this.ctx || !this.micGainNode || !this.micAnalyser) return;

    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }

    if (stream && stream.getAudioTracks().length > 0) {
      try {
        const src = this.ctx.createMediaStreamSource(stream);
        src.connect(this.micGainNode);
        src.connect(this.micAnalyser);
        this.micSource = src;
      } catch {}
    }
  }

  public addRemoteStream(id: string, stream: MediaStream, initialGain = 1.0, muted = false): void {
    if (!this.ctx) this.init();
    if (!this.ctx || !this.masterGain || !this.monitorGain) return;
    if (!stream || stream.getAudioTracks().length === 0) return;

    this.removeRemoteStream(id);

    try {
      const source = this.ctx.createMediaStreamSource(stream);
      const gain = this.ctx.createGain();
      gain.gain.value = muted ? 0 : Math.max(0, Math.min(1.5, initialGain));
      source.connect(gain);
      gain.connect(this.masterGain);
      // Host hears guest in headphones/speakers (while host's own mic stays excluded from monitor!)
      gain.connect(this.monitorGain);
      this.remoteInputs.set(id, {
        source,
        gain,
        userGain: Math.max(0, Math.min(1.5, initialGain)),
        muted,
      });
    } catch {}
  }

  public setRemoteGain(id: string, userGain: number): void {
    const entry = this.remoteInputs.get(id);
    if (!entry || !this.ctx) return;
    const clamped = Math.max(0, Math.min(1.5, userGain));
    entry.userGain = clamped;
    entry.gain.gain.setTargetAtTime(entry.muted ? 0 : clamped, this.ctx.currentTime, 0.04);
  }

  public setRemoteMuted(id: string, muted: boolean): void {
    const entry = this.remoteInputs.get(id);
    if (!entry || !this.ctx) return;
    entry.muted = muted;
    entry.gain.gain.setTargetAtTime(muted ? 0 : entry.userGain, this.ctx.currentTime, 0.03);
  }

  public removeRemoteStream(id: string): void {
    const entry = this.remoteInputs.get(id);
    if (!entry) return;
    try {
      entry.source.disconnect();
      entry.gain.disconnect();
    } catch {}
    this.remoteInputs.delete(id);
  }

  public updateOptions(partial: Partial<SoundboardMixerOptions>): void {
    this.opts = { ...this.opts, ...partial };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.micGainNode) {
      const targetMic = this.opts.micMuted ? 0 : Math.max(0, Math.min(1.5, this.opts.micGain));
      this.micGainNode.gain.setTargetAtTime(targetMic, now, 0.03);
    }
    if (this.sfxBus) {
      this.sfxBus.gain.setTargetAtTime(Math.max(0, Math.min(1, this.opts.sfxVolume)), now, 0.03);
    }
    if (this.monitorGain) {
      this.monitorGain.gain.setTargetAtTime(this.opts.monitorEnabled ? 0.85 : 0, now, 0.04);
    }
    if (this.musicBus) {
      const effectiveVol =
        this.opts.autoDuck && this.isDucking
          ? this.opts.musicVolume * 0.28
          : this.opts.musicVolume;
      this.musicBus.gain.setTargetAtTime(Math.max(0, Math.min(1, effectiveVol)), now, 0.14);
    }
    if (this.musicSource) {
      this.musicSource.loop = this.opts.loopMusic;
    }
  }

  private getOrBuildBuffer(id: string): AudioBuffer | null {
    const cached = this.buffers.get(id);
    if (cached) return cached;
    if (!this.ctx) return null;

    let built: AudioBuffer | null = null;
    switch (id) {
      case 'music-intro':
        built = synthesizeIntroTheme(this.ctx);
        break;
      case 'music-ambient':
        built = synthesizeAmbientBed(this.ctx);
        break;
      case 'music-interlude':
        built = synthesizeInterludeSting(this.ctx);
        break;
      case 'music-outro':
        built = synthesizeOutroTheme(this.ctx);
        break;
      case 'sfx-chime':
        built = synthesizeChime(this.ctx);
        break;
      case 'sfx-applause':
        built = synthesizeApplause(this.ctx);
        break;
      case 'sfx-ding':
        built = synthesizeDing(this.ctx);
        break;
      case 'sfx-whoosh':
        built = synthesizeWhoosh(this.ctx);
        break;
      case 'sfx-drum':
        built = synthesizeDrumSting(this.ctx);
        break;
      case 'sfx-buzz':
        built = synthesizeSoftBuzz(this.ctx);
        break;
      default:
        return null;
    }
    this.buffers.set(id, built);
    return built;
  }

  public async registerCustomFile(
    id: string,
    file: File
  ): Promise<{ durationSeconds: number }> {
    await this.resume();
    if (!this.ctx) throw new Error('Web Audio API not supported.');
    const ab = await file.arrayBuffer();
    const decoded = await this.ctx.decodeAudioData(ab);
    this.buffers.set(id, decoded);
    return { durationSeconds: decoded.duration || 0 };
  }

  public removeCustomBuffer(id: string): void {
    if (this.activeMusicId === id) {
      this.stopMusic(true);
    }
    const sfx = this.activeSfx.get(id);
    if (sfx) {
      try {
        sfx.stop();
      } catch {}
      this.activeSfx.delete(id);
    }
    this.buffers.delete(id);
    this.emitSnapshot();
  }

  public async playOrToggleMusic(id: string): Promise<void> {
    await this.resume();
    if (!this.ctx || !this.musicFadeGain) return;

    // If same track is currently playing -> smoothly fade out and stop
    if (this.activeMusicId === id && this.musicSource && !this.musicPaused) {
      this.stopMusic(false);
      return;
    }

    const buf = this.getOrBuildBuffer(id);
    if (!buf) return;

    const switching = this.musicSource !== null;
    const prevSource = this.musicSource;
    const fadeSec = Math.max(0.25, Math.min(4, this.opts.fadeSeconds));

    if (this.stopMusicTimer !== null) {
      window.clearTimeout(this.stopMusicTimer);
      this.stopMusicTimer = null;
    }

    if (prevSource) {
      try {
        prevSource.onended = null;
        prevSource.stop();
        prevSource.disconnect();
      } catch {}
      this.musicSource = null;
    }

    const offset = this.activeMusicId === id && this.musicPaused ? this.musicOffsetSec % buf.duration : 0;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = this.opts.loopMusic;
    src.connect(this.musicFadeGain);

    const now = this.ctx.currentTime;
    this.musicFadeGain.gain.cancelScheduledValues(now);
    this.musicFadeGain.gain.setValueAtTime(switching ? 0.01 : 0.001, now);
    this.musicFadeGain.gain.linearRampToValueAtTime(1.0, now + fadeSec * (switching ? 0.75 : 1));

    src.onended = () => {
      if (this.musicSource === src) {
        this.musicSource = null;
        this.activeMusicId = null;
        this.musicPaused = false;
        this.musicOffsetSec = 0;
        this.emitSnapshot();
      }
    };

    src.start(now, offset);
    this.musicSource = src;
    this.activeMusicId = id;
    this.musicPaused = false;
    this.musicOffsetSec = offset;
    this.musicStartCtxTime = now - offset;
    this.musicDuration = buf.duration;
    this.emitSnapshot();
  }

  public stopMusic(immediate = false): void {
    if (!this.ctx || !this.musicFadeGain) return;
    const src = this.musicSource;
    if (this.stopMusicTimer !== null) {
      window.clearTimeout(this.stopMusicTimer);
      this.stopMusicTimer = null;
    }
    if (!src) {
      this.activeMusicId = null;
      this.musicPaused = false;
      this.musicOffsetSec = 0;
      this.emitSnapshot();
      return;
    }

    if (immediate) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
      this.musicSource = null;
      this.activeMusicId = null;
      this.musicPaused = false;
      this.musicOffsetSec = 0;
      this.emitSnapshot();
      return;
    }

    const fadeSec = Math.max(0.25, Math.min(3.5, this.opts.fadeSeconds));
    const now = this.ctx.currentTime;
    this.musicFadeGain.gain.cancelScheduledValues(now);
    this.musicFadeGain.gain.setValueAtTime(this.musicFadeGain.gain.value, now);
    this.musicFadeGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);

    this.stopMusicTimer = window.setTimeout(() => {
      this.stopMusicTimer = null;
      if (this.musicSource === src) {
        try {
          src.onended = null;
          src.stop();
          src.disconnect();
        } catch {}
        this.musicSource = null;
        this.activeMusicId = null;
        this.musicPaused = false;
        this.musicOffsetSec = 0;
        if (this.ctx && this.musicFadeGain) {
          this.musicFadeGain.gain.setValueAtTime(1, this.ctx.currentTime);
        }
        this.emitSnapshot();
      }
    }, Math.ceil(fadeSec * 1000) + 40);
  }

  public async triggerSfx(id: string): Promise<void> {
    await this.resume();
    if (!this.ctx || !this.sfxBus) return;

    // Re-click stops currently playing SFX immediately
    const existing = this.activeSfx.get(id);
    if (existing) {
      try {
        existing.onended = null;
        existing.stop();
        existing.disconnect();
      } catch {}
      this.activeSfx.delete(id);
      this.emitSnapshot();
      return;
    }

    const buf = this.getOrBuildBuffer(id);
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfxBus);
    src.onended = () => {
      if (this.activeSfx.get(id) === src) {
        this.activeSfx.delete(id);
        this.emitSnapshot();
      }
    };
    this.activeSfx.set(id, src);
    src.start();
    this.emitSnapshot();
  }

  public stopAll(): void {
    this.stopMusic(false);
    this.activeSfx.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    });
    this.activeSfx.clear();
    this.emitSnapshot();
  }

  private startDuckMonitor(): void {
    if (this.duckTimer !== null) return;
    const samples = new Float32Array(256);
    this.duckTimer = window.setInterval(() => {
      if (!this.ctx || !this.micAnalyser || !this.musicBus) return;
      const shouldMeasure =
        this.opts.autoDuck &&
        !this.opts.micMuted &&
        this.musicSource !== null &&
        this.micSource !== null;
      if (!shouldMeasure) {
        if (this.isDucking) {
          this.isDucking = false;
          this.musicBus.gain.setTargetAtTime(this.opts.musicVolume, this.ctx.currentTime, 0.22);
          this.emitSnapshot();
        }
        return;
      }

      this.micAnalyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      const nowMs = Date.now();

      if (rms > 0.032) {
        this.lastSpeechMs = nowMs;
        if (!this.isDucking) {
          this.isDucking = true;
          this.musicBus.gain.setTargetAtTime(this.opts.musicVolume * 0.28, this.ctx.currentTime, 0.09);
          this.emitSnapshot();
        }
      } else if (this.isDucking && nowMs - this.lastSpeechMs > 720) {
        this.isDucking = false;
        this.musicBus.gain.setTargetAtTime(this.opts.musicVolume, this.ctx.currentTime, 0.28);
        this.emitSnapshot();
      }
    }, 80);
  }

  private startProgressTicker(): void {
    if (this.progressTimer !== null) return;
    this.progressTimer = window.setInterval(() => {
      if (this.musicSource !== null) {
        this.emitSnapshot();
      }
    }, 180);
  }

  private emitSnapshot(): void {
    if (!this.onSnapshot) return;
    let elapsed = 0;
    let progress = 0;
    if (this.ctx && this.musicSource && this.musicDuration > 0) {
      const raw = Math.max(0, this.ctx.currentTime - this.musicStartCtxTime);
      elapsed = this.opts.loopMusic ? raw % this.musicDuration : Math.min(raw, this.musicDuration);
      progress = Math.max(0, Math.min(1, elapsed / this.musicDuration));
    }
    this.onSnapshot({
      activeMusicId: this.activeMusicId,
      musicPlaying: this.musicSource !== null && !this.musicPaused,
      musicPaused: this.musicPaused,
      musicProgress: progress,
      musicElapsed: elapsed,
      musicDuration: this.musicDuration,
      activeSfxIds: Array.from(this.activeSfx.keys()),
      isDucking: this.isDucking,
    });
  }

  public dispose(): void {
    if (this.duckTimer !== null) {
      window.clearInterval(this.duckTimer);
      this.duckTimer = null;
    }
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
    if (this.stopMusicTimer !== null) {
      window.clearTimeout(this.stopMusicTimer);
      this.stopMusicTimer = null;
    }
    this.stopAll();
    Array.from(this.remoteInputs.keys()).forEach((id) => this.removeRemoteStream(id));
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }
    this.buffers.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.micGainNode = null;
    this.musicBus = null;
    this.musicFadeGain = null;
    this.sfxBus = null;
    this.monitorGain = null;
    this.mixedDest = null;
    this.masterAnalyser = null;
    this.micAnalyser = null;
  }
}
