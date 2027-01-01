import React, { useRef } from 'react';
import {
  Music,
  Sparkles,
  Volume2,
  Headphones,
  Repeat,
  ChevronDown,
  ChevronUp,
  Play,
  Square,
  Plus,
  Trash2,
  Bell,
  Wind,
  Drum,
  AlertCircle,
  Mic,
  Radio,
  Disc3,
  AudioWaveform,
  Hand,
  Loader2,
} from 'lucide-react';
import {
  SoundboardMixerOptions,
  SoundboardMixerSnapshot,
  SoundboardTrackKind,
  SoundboardTrackMeta,
} from '../../utils/podcastAudioMixer';

interface PodcastSoundboardPanelProps {
  isLightMode: boolean;
  isEn: boolean;
  isRtl: boolean;
  isLive: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  tracks: SoundboardTrackMeta[];
  snapshot: SoundboardMixerSnapshot;
  options: SoundboardMixerOptions;
  uploadingKind: SoundboardTrackKind | null;
  uploadError: string | null;
  onUpdateOptions: (partial: Partial<SoundboardMixerOptions>) => void;
  onToggleMusic: (id: string) => void;
  onTriggerSfx: (id: string) => void;
  onStopAll: () => void;
  onUploadCustom: (file: File, kind: SoundboardTrackKind) => void;
  onRemoveCustom: (id: string) => void;
}

function formatShortSec(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : `0:${String(r).padStart(2, '0')}`;
}

function getTrackIcon(icon: SoundboardTrackMeta['icon'], className = 'w-4 h-4') {
  switch (icon) {
    case 'intro':
      return <Radio className={className} />;
    case 'ambient':
      return <AudioWaveform className={className} />;
    case 'interlude':
      return <Disc3 className={className} />;
    case 'outro':
      return <Music className={className} />;
    case 'applause':
      return <Hand className={className} />;
    case 'chime':
      return <Bell className={className} />;
    case 'ding':
      return <Sparkles className={className} />;
    case 'whoosh':
      return <Wind className={className} />;
    case 'drum':
      return <Drum className={className} />;
    case 'buzz':
      return <AlertCircle className={className} />;
    default:
      return <Music className={className} />;
  }
}

export const PodcastSoundboardPanel: React.FC<PodcastSoundboardPanelProps> = ({
  isLightMode,
  isEn,
  isRtl,
  isLive,
  expanded,
  onToggleExpand,
  tracks,
  snapshot,
  options,
  uploadingKind,
  uploadError,
  onUpdateOptions,
  onToggleMusic,
  onTriggerSfx,
  onStopAll,
  onUploadCustom,
  onRemoveCustom,
}) => {
  const musicInputRef = useRef<HTMLInputElement | null>(null);
  const sfxInputRef = useRef<HTMLInputElement | null>(null);

  const musicTracks = tracks.filter((t) => t.kind === 'music');
  const sfxTracks = tracks.filter((t) => t.kind === 'sfx');
  const anythingPlaying = snapshot.musicPlaying || snapshot.activeSfxIds.length > 0;

  const containerCls = isLightMode
    ? 'bg-slate-50/90 border-slate-200 text-slate-800'
    : 'bg-white/[0.03] border-white/10 text-zinc-100';
  const subCardCls = isLightMode
    ? 'bg-white border-slate-200'
    : 'bg-slate-950/60 border-white/10';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, kind: SoundboardTrackKind) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onUploadCustom(file, kind);
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`rounded-2xl border overflow-hidden transition-colors ${containerCls}`}
    >
      {/* Header / Compact bar */}
      <div
        className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${
          expanded ? (isLightMode ? 'border-b border-slate-200' : 'border-b border-white/10') : ''
        }`}
      >
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-start cursor-pointer"
        >
          <span
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              anythingPlaying
                ? 'bg-violet-600 text-white shadow-md shadow-violet-600/30'
                : isLightMode
                ? 'bg-violet-100 text-violet-600'
                : 'bg-violet-500/20 text-violet-300'
            }`}
          >
            <Music className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-extrabold truncate">
                {isEn ? 'Studio Soundboard & Mixer' : 'میز موسیقی و افکت‌های استودیویی'}
              </span>
              {anythingPlaying && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-600/15 text-violet-500 text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-violet-500 animate-pulse" />
                  <span>{isEn ? 'Mixing' : 'در حال میکس'}</span>
                </span>
              )}
              {snapshot.isDucking && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 text-[10px] font-bold">
                  <span>{isEn ? 'Auto-Duck' : 'کاهش هوشمند'}</span>
                </span>
              )}
            </div>
            <p className={`text-[10px] truncate ${mutedText}`}>
              {isLive
                ? isEn
                  ? 'Mixed softly into live audio & recording in real time'
                  : 'میکس نرم و لحظه‌ای روی صدای میکروفون، پخش زنده و فایل ضبط‌شده'
                : isEn
                ? 'Intro/interlude music & SFX pads — preview now or trigger on air'
                : 'موسیقی مقدمه، میان‌برنامه و افکت‌های صوتی — قابل تست پیش از شروع پخش'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {anythingPlaying && (
            <button
              type="button"
              onClick={onStopAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
              title={isEn ? 'Fade out & stop all audio' : 'توقف نرم تمام صداها'}
            >
              <Square className="w-3 h-3 fill-current" />
              <span>{isEn ? 'Stop All' : 'توقف همه'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
              isLightMode ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
            }`}
            aria-label={expanded ? (isEn ? 'Collapse soundboard' : 'بستن پنل افکت') : isEn ? 'Expand soundboard' : 'باز کردن پنل افکت'}
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-3.5 space-y-3.5">
          {/* Mixer sliders & smart switches */}
          <div className={`p-3 rounded-xl border space-y-3 ${subCardCls}`}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Music className="w-3.5 h-3.5 text-violet-500" />
                    <span>{isEn ? 'Music Level' : 'صدای موسیقی'}</span>
                  </span>
                  <span className={`font-mono tabular-nums ${mutedText}`}>
                    {Math.round(options.musicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(options.musicVolume * 100)}
                  onChange={(e) => onUpdateOptions({ musicVolume: Number(e.target.value) / 100 })}
                  className="w-full accent-violet-600 cursor-pointer"
                />
              </label>

              <label className="space-y-1 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-fuchsia-500" />
                    <span>{isEn ? 'SFX Level' : 'صدای افکت‌ها'}</span>
                  </span>
                  <span className={`font-mono tabular-nums ${mutedText}`}>
                    {Math.round(options.sfxVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(options.sfxVolume * 100)}
                  onChange={(e) => onUpdateOptions({ sfxVolume: Number(e.target.value) / 100 })}
                  className="w-full accent-fuchsia-600 cursor-pointer"
                />
              </label>

              <label className="space-y-1 block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Mic className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{isEn ? 'Mic Gain' : 'تقویت میکروفون'}</span>
                  </span>
                  <span className={`font-mono tabular-nums ${mutedText}`}>
                    {Math.round(options.micGain * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={150}
                  value={Math.round(options.micGain * 100)}
                  onChange={(e) => onUpdateOptions({ micGain: Number(e.target.value) / 100 })}
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateOptions({ autoDuck: !options.autoDuck })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
                    options.autoDuck
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-500'
                      : isLightMode
                      ? 'border-slate-200 bg-slate-50 text-slate-500'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400'
                  }`}
                  title={
                    isEn
                      ? 'Automatically lowers background music when you speak'
                      : 'هنگام صحبت شما، صدای موسیقی پس‌زمینه به‌صورت نرم پایین می‌آید'
                  }
                >
                  <Volume2 className="w-3 h-3" />
                  <span>{isEn ? 'Auto-Duck' : 'کاهش هوشمند زیرصدا'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onUpdateOptions({ loopMusic: !options.loopMusic })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
                    options.loopMusic
                      ? 'border-violet-500/40 bg-violet-500/15 text-violet-500'
                      : isLightMode
                      ? 'border-slate-200 bg-slate-50 text-slate-500'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400'
                  }`}
                >
                  <Repeat className="w-3 h-3" />
                  <span>{isEn ? 'Loop' : 'تکرار موسیقی'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onUpdateOptions({ monitorEnabled: !options.monitorEnabled })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors ${
                    options.monitorEnabled
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-500'
                      : isLightMode
                      ? 'border-slate-200 bg-slate-50 text-slate-500'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400'
                  }`}
                  title={
                    isEn
                      ? 'Listen to music & SFX locally (mic is excluded to avoid echo)'
                      : 'شنیدن موسیقی و افکت‌ها در سیستم خودتان (بدون بازگشت صدای میکروفون)'
                  }
                >
                  <Headphones className="w-3 h-3" />
                  <span>{isEn ? 'Monitor' : 'شنیدن محلی'}</span>
                </button>
              </div>

              <div className="inline-flex items-center gap-1 text-[10px]">
                <span className={mutedText}>{isEn ? 'Fade:' : 'فید:'}</span>
                {[0.6, 1.2, 2.5].map((sec) => {
                  const active = Math.abs(options.fadeSeconds - sec) < 0.1;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateOptions({ fadeSeconds: sec })}
                      className={`px-2 py-0.5 rounded-md font-mono font-semibold cursor-pointer transition-colors ${
                        active
                          ? 'bg-violet-600 text-white'
                          : isLightMode
                          ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          : 'bg-white/5 text-zinc-400 hover:bg-white/10'
                      }`}
                      dir="ltr"
                    >
                      {sec}s
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Music Deck */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                <Music className="w-3.5 h-3.5 text-violet-500" />
                <span>{isEn ? 'Intro, Bed & Interlude Music' : 'موسیقی مقدمه، پس‌زمینه و میان‌برنامه'}</span>
              </div>
              <button
                type="button"
                disabled={uploadingKind !== null}
                onClick={() => musicInputRef.current?.click()}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                  isLightMode
                    ? 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'
                    : 'border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20'
                }`}
              >
                {uploadingKind === 'music' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                <span>{isEn ? 'Add Music' : 'افزودن موسیقی'}</span>
              </button>
              <input
                ref={musicInputRef}
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/webm,.mp3,.wav,.ogg,.m4a,.webm"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'music')}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {musicTracks.map((track) => {
                const isActive = snapshot.activeMusicId === track.id && snapshot.musicPlaying;
                const progressPct = isActive ? Math.round(snapshot.musicProgress * 100) : 0;
                return (
                  <div
                    key={track.id}
                    className={`relative rounded-xl border p-2.5 flex items-center gap-2.5 overflow-hidden transition-all ${
                      isActive
                        ? 'border-violet-500 bg-violet-500/15 shadow-sm shadow-violet-500/15'
                        : subCardCls
                    }`}
                  >
                    {isActive && (
                      <div
                        className="absolute inset-y-0 start-0 bg-violet-500/15 pointer-events-none transition-all duration-150"
                        style={{ width: `${progressPct}%` }}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleMusic(track.id)}
                      className={`relative z-10 w-9 h-9 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-violet-600 text-white shadow'
                          : isLightMode
                          ? 'bg-violet-100 text-violet-700 hover:bg-violet-600 hover:text-white'
                          : 'bg-violet-500/20 text-violet-300 hover:bg-violet-600 hover:text-white'
                      }`}
                      title={isActive ? (isEn ? 'Fade out & stop' : 'قطع نرم موسیقی') : isEn ? 'Fade in & play' : 'پخش نرم موسیقی'}
                    >
                      {isActive ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    </button>

                    <div className="relative z-10 min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold truncate">
                          {isEn ? track.labelEn : track.labelFa}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-end gap-0.5 h-2.5 shrink-0" dir="ltr">
                            <span className="w-0.5 h-2 bg-violet-500 rounded-full animate-pulse" />
                            <span className="w-0.5 h-2.5 bg-fuchsia-500 rounded-full animate-bounce" />
                            <span className="w-0.5 h-1.5 bg-violet-400 rounded-full animate-pulse" />
                          </span>
                        )}
                      </div>
                      <div className={`text-[10px] flex items-center gap-1.5 ${mutedText}`}>
                        <span>{isEn ? track.categoryEn : track.categoryFa}</span>
                        <span>•</span>
                        <span className="font-mono tabular-nums" dir="ltr">
                          {isActive
                            ? `${formatShortSec(snapshot.musicElapsed)} / ${formatShortSec(snapshot.musicDuration || track.durationSeconds)}`
                            : formatShortSec(track.durationSeconds)}
                        </span>
                      </div>
                    </div>

                    {!track.builtIn && (
                      <button
                        type="button"
                        onClick={() => onRemoveCustom(track.id)}
                        className="relative z-10 w-7 h-7 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/15 cursor-pointer shrink-0"
                        title={isEn ? 'Remove custom track' : 'حذف فایل دلخواه'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Short Studio SFX Pads */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                <Sparkles className="w-3.5 h-3.5 text-fuchsia-500" />
                <span>{isEn ? 'Quick Studio SFX Pads' : 'پدهای افکت صوتی کوتاه'}</span>
              </div>
              <button
                type="button"
                disabled={uploadingKind !== null}
                onClick={() => sfxInputRef.current?.click()}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                  isLightMode
                    ? 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100'
                    : 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300 hover:bg-fuchsia-500/20'
                }`}
              >
                {uploadingKind === 'sfx' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                <span>{isEn ? 'Add SFX' : 'افزودن افکت'}</span>
              </button>
              <input
                ref={sfxInputRef}
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/webm,.mp3,.wav,.ogg,.m4a,.webm"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'sfx')}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {sfxTracks.map((pad) => {
                const isPlaying = snapshot.activeSfxIds.includes(pad.id);
                return (
                  <div key={pad.id} className="relative group">
                    <button
                      type="button"
                      onClick={() => onTriggerSfx(pad.id)}
                      className={`w-full rounded-xl border px-2.5 py-2 flex items-center gap-2 text-start cursor-pointer transition-all ${
                        isPlaying
                          ? 'border-fuchsia-500 bg-fuchsia-500/20 text-fuchsia-400 shadow-sm shadow-fuchsia-500/20 ring-1 ring-fuchsia-500/40'
                          : isLightMode
                          ? 'border-slate-200 bg-white hover:border-fuchsia-300 hover:bg-fuchsia-50/60 text-slate-800'
                          : 'border-white/10 bg-slate-950/60 hover:border-fuchsia-500/40 hover:bg-fuchsia-500/10 text-zinc-100'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          isPlaying
                            ? 'bg-fuchsia-600 text-white animate-pulse'
                            : isLightMode
                            ? 'bg-fuchsia-100 text-fuchsia-700'
                            : 'bg-fuchsia-500/15 text-fuchsia-300'
                        }`}
                      >
                        {getTrackIcon(pad.icon, 'w-3.5 h-3.5')}
                      </span>
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="text-[11px] font-bold truncate">
                          {isEn ? pad.labelEn : pad.labelFa}
                        </div>
                        <div className={`text-[9px] font-mono tabular-nums ${mutedText}`} dir="ltr">
                          {isPlaying ? (isEn ? 'Playing' : 'در حال پخش') : formatShortSec(pad.durationSeconds)}
                        </div>
                      </div>
                    </button>
                    {!pad.builtIn && (
                      <button
                        type="button"
                        onClick={() => onRemoveCustom(pad.id)}
                        className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer opacity-90 hover:opacity-100"
                        title={isEn ? 'Remove custom SFX' : 'حذف افکت دلخواه'}
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {uploadError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-500">
              {uploadError}
            </div>
          )}

          <p className={`text-[10px] leading-relaxed ${mutedText}`}>
            {isEn
              ? 'Tip: Click any active track or SFX pad again to stop it. Custom uploaded audio files stay local inside this studio session (max 25 MB each).'
              : 'نکته: با کلیک مجدد روی موسیقی یا افکت فعال، پخش آن متوقف می‌شود. فایل‌های صوتی دلخواه فقط در همین جلسه استودیو در مرورگر نگه داشته می‌شوند (حداکثر ۲۵ مگابایت).'}
          </p>
        </div>
      )}
    </div>
  );
};
