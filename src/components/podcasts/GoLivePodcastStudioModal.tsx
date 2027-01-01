import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Mic,
  MicOff,
  Radio,
  X,
  Users,
  Heart,
  MessageSquare,
  MessageSquareOff,
  Send,
  Copy,
  Check,
  RefreshCw,
  Loader2,
  Square,
  Download,
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  Clock,
  Circle,
  Smile,
  Globe,
  Headphones,
  ImagePlus,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  buildLiveShareUrl,
  CoHostDto,
  createLiveStream,
  startScheduledLiveStreamApi,
  DEFAULT_LIVE_REACTIONS,
  detectDeviceKind,
  endLiveStreamApi,
  finalizeLiveRecordingApi,
  fetchLiveChannels,
  formatLiveDuration,
  getLiveWsUrl,
  getMediaSupportError,
  listConnectedMediaDevices,
  LiveChannelOption,
  LiveChatMessageDto,
  LivePollDto,
  LiveStreamDto,
  LiveStreamVisibility,
  MediaDeviceOption,
  publishLiveStreamApi,
  RoomListenerDto,
  updateLiveStreamApi,
  WS_BIN_RECORD_CHUNK,
} from '../../services/liveApi';
import { getAuthToken } from '../../services/httpAuth';
import { FloatingReactionItem, FloatingReactionsOverlay, ReactionPicker } from '../gallery/LiveReactions';
import {
  AudioDownloadFormatMenu,
  PodcastAudioReplayPlayer,
} from './PodcastAudioVisuals';
import { PodcastSoundboardPanel } from './PodcastSoundboardPanel';
import { PodcastCoHostsPanel } from './PodcastCoHostsPanel';
import { PodcastLivePollsPanel } from './PodcastLivePollsPanel';
import {
  BUILT_IN_SOUNDBOARD_TRACKS,
  PodcastAudioMixer,
  SoundboardMixerOptions,
  SoundboardMixerSnapshot,
  SoundboardTrackKind,
  SoundboardTrackMeta,
} from '../../utils/podcastAudioMixer';
import { useScrollLock } from '../../utils/useScrollLock';

interface GoLivePodcastStudioModalProps {
  open: boolean;
  isLightMode: boolean;
  isRtl: boolean;
  isEn: boolean;
  defaultCategoryId?: string;
  scheduledStream?: LiveStreamDto | null;
  onClose: () => void;
  onStreamStarted?: (stream: LiveStreamDto) => void;
  onStreamEnded?: (stream: LiveStreamDto) => void;
}

type StudioStage = 'setup' | 'starting' | 'live' | 'ended';

function compressCoverImageToJpeg(file: File, isEn = false): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      return reject(
        new Error(
          isEn
            ? 'Only JPG, PNG, or WebP images are allowed.'
            : 'فقط تصاویر JPG، PNG یا WebP مجاز است.'
        )
      );
    }
    if (file.size > 6 * 1024 * 1024) {
      return reject(
        new Error(
          isEn
            ? 'Image size must be under 6 MB.'
            : 'حجم تصویر باید کمتر از ۶ مگابایت باشد.'
        )
      );
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 960;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            return reject(
              new Error(
                isEn ? 'Unable to process image.' : 'امکان پردازش تصویر وجود ندارد.'
              )
            );
          }
          ctx.drawImage(img, 0, 0, width, height);
          let quality = 0.82;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > 235_000 && quality > 0.42) {
            quality -= 0.1;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          if (out.length > 255_000) {
            return reject(
              new Error(
                isEn
                  ? 'Image is still too large after compression.'
                  : 'تصویر پس از فشرده‌سازی هنوز بزرگ است.'
              )
            );
          }
          resolve(out);
        } catch {
          reject(
            new Error(
              isEn
                ? 'Failed to process cover image.'
                : 'خطا در آماده‌سازی تصویر کاور.'
            )
          );
        }
      };
      img.onerror = () =>
        reject(
          new Error(
            isEn
              ? 'Selected image file is invalid.'
              : 'تصویر انتخاب‌شده نامعتبر است.'
          )
        );
      img.src = String(reader.result || '');
    };
    reader.onerror = () =>
      reject(
        new Error(
          isEn ? 'Failed to read image file.' : 'خطا در خواندن فایل تصویر.'
        )
      );
    reader.readAsDataURL(file);
  });
}

function pickSupportedAudioMime(): { mime: string; ext: 'webm' | 'mp4' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mime: 'audio/webm', ext: 'webm' };
  }
  const candidates: Array<{ mime: string; ext: 'webm' | 'mp4' }> = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'mp4' },
    { mime: 'audio/mp4', ext: 'mp4' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) return c;
    } catch {}
  }
  return { mime: 'audio/webm', ext: 'webm' };
}

interface SwitchRowProps {
  checked: boolean;
  disabled?: boolean;
  loading?: boolean;
  isLightMode: boolean;
  activeTrackClass?: string;
  activeIconClass: string;
  icon: React.ReactNode;
  label: string;
  statusText: string;
  onToggle: () => void;
}

const PodcastSwitchRow: React.FC<SwitchRowProps> = ({
  checked,
  disabled = false,
  loading = false,
  isLightMode,
  activeTrackClass = 'bg-violet-600',
  activeIconClass,
  icon,
  label,
  statusText,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled || loading}
    onClick={onToggle}
    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-start transition cursor-pointer disabled:opacity-60 ${
      isLightMode
        ? 'bg-white border-slate-200 hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
        : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.07]'
    }`}
  >
    <div className="flex items-center gap-2.5 min-w-0">
      <span
        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
          checked
            ? activeIconClass
            : isLightMode
            ? 'bg-slate-100 text-slate-400'
            : 'bg-white/10 text-zinc-400'
        }`}
      >
        {icon}
      </span>
      <div className="min-w-0 leading-tight">
        <div className={`text-xs font-semibold truncate ${isLightMode ? 'text-slate-800' : 'text-zinc-100'}`}>
          {label}
        </div>
        <div
          className={`text-[10px] font-medium mt-0.5 truncate ${
            checked
              ? isLightMode
                ? 'text-violet-600'
                : 'text-violet-300'
              : isLightMode
              ? 'text-slate-400'
              : 'text-zinc-400'
          }`}
        >
          {statusText}
        </div>
      </div>
    </div>
    <span
      dir="ltr"
      aria-hidden="true"
      className={`relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[2px] transition-colors ${
        checked
          ? activeTrackClass
          : isLightMode
          ? 'bg-slate-300/90'
          : 'bg-zinc-600/80'
      }`}
    >
      <span
        className={`pointer-events-none flex h-[22px] w-[22px] items-center justify-center rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[20px]' : 'translate-x-0'
        }`}
      >
        {loading && <Loader2 className="w-3 h-3 animate-spin text-slate-500" />}
      </span>
    </span>
  </button>
);

export const GoLivePodcastStudioModal: React.FC<GoLivePodcastStudioModalProps> = ({
  open,
  isLightMode,
  isRtl,
  isEn,
  defaultCategoryId,
  scheduledStream = null,
  onClose,
  onStreamStarted,
  onStreamEnded,
}) => {
  const deviceKind = useRef<'mobile' | 'desktop'>(detectDeviceKind()).current;

  const [stage, setStage] = useState<StudioStage>('setup');
  const [channels, setChannels] = useState<LiveChannelOption[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(false);

  // Form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [visibility, setVisibility] = useState<LiveStreamVisibility>('public');
  const [showOnHome, setShowOnHome] = useState(true);
  const [allowChat, setAllowChat] = useState(true);
  const [allowLikes, setAllowLikes] = useState(true);
  const [allowReactions, setAllowReactions] = useState(true);
  const [allowGuestRequests, setAllowGuestRequests] = useState(true);
  const [allowedReactions, setAllowedReactions] = useState<string[]>([...DEFAULT_LIVE_REACTIONS]);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [isCoverDragging, setIsCoverDragging] = useState(false);

  // Devices & Audio
  const [microphones, setMicrophones] = useState<MediaDeviceOption[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => Array(24).fill(0.08));
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [permissionReady, setPermissionReady] = useState(false);

  // Live runtime state
  const [activeStream, setActiveStream] = useState<LiveStreamDto | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [peakViewers, setPeakViewers] = useState(0);
  const [likesCount, setLikesCount] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [chatMessages, setChatMessages] = useState<LiveChatMessageDto[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReactionItem[]>([]);
  const [togglingMeta, setTogglingMeta] = useState<'chat' | 'likes' | 'reactions' | 'guests' | 'home' | null>(null);
  const [localRecordingUrl, setLocalRecordingUrl] = useState<string | null>(null);
  const [recordingExt, setRecordingExt] = useState<'webm' | 'mp4'>('webm');
  const [endingBusy, setEndingBusy] = useState(false);
  const [publishingBusy, setPublishingBusy] = useState(false);
  const [publishedEpisodeId, setPublishedEpisodeId] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Studio Soundboard & Mixer
  const [soundboardExpanded, setSoundboardExpanded] = useState(false);
  const [soundboardTracks, setSoundboardTracks] = useState<SoundboardTrackMeta[]>(() => [
    ...BUILT_IN_SOUNDBOARD_TRACKS,
  ]);
  const [soundboardOptions, setSoundboardOptions] = useState<SoundboardMixerOptions>({
    musicVolume: 0.45,
    sfxVolume: 0.7,
    micGain: 1.0,
    micMuted: false,
    monitorEnabled: true,
    autoDuck: true,
    loopMusic: true,
    fadeSeconds: 1.2,
  });
  const [soundboardSnapshot, setSoundboardSnapshot] = useState<SoundboardMixerSnapshot>({
    activeMusicId: null,
    musicPlaying: false,
    musicPaused: false,
    musicProgress: 0,
    musicElapsed: 0,
    musicDuration: 0,
    activeSfxIds: [],
    isDucking: false,
  });
  const [uploadingSoundKind, setUploadingSoundKind] = useState<SoundboardTrackKind | null>(null);
  const [soundUploadError, setSoundUploadError] = useState<string | null>(null);

  // Co-Hosts / Guest Mic
  const [cohosts, setCohosts] = useState<CoHostDto[]>([]);
  const [roomListeners, setRoomListeners] = useState<RoomListenerDto[]>([]);
  const [guestGains, setGuestGains] = useState<Record<string, number>>({});

  // Live Polls
  const [polls, setPolls] = useState<LivePollDto[]>([]);
  const [pollError, setPollError] = useState<string | null>(null);

  // Refs
  const streamRef = useRef<MediaStream | null>(null);
  const mixerRef = useRef<PodcastAudioMixer | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<StudioStage>('setup');
  stageRef.current = stage;
  const activeStreamRef = useRef<LiveStreamDto | null>(null);
  activeStreamRef.current = activeStream;
  const coverDataUrlRef = useRef<string | null>(null);
  coverDataUrlRef.current = coverDataUrl;
  const soundboardOptionsRef = useRef<SoundboardMixerOptions>(soundboardOptions);
  soundboardOptionsRef.current = soundboardOptions;
  const guestPcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const guestPendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const guestAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const guestGainsRef = useRef<Record<string, number>>({});
  guestGainsRef.current = guestGains;
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const cohostsRef = useRef<CoHostDto[]>([]);
  cohostsRef.current = cohosts;

  const ensureMixer = useCallback((): PodcastAudioMixer => {
    if (!mixerRef.current) {
      const mixer = new PodcastAudioMixer((snap) => setSoundboardSnapshot(snap));
      mixer.init();
      mixer.updateOptions(soundboardOptionsRef.current);
      mixerRef.current = mixer;
    }
    return mixerRef.current;
  }, []);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const disposeMixer = useCallback(() => {
    stopAudioMeter();
    if (mixerRef.current) {
      mixerRef.current.dispose();
      mixerRef.current = null;
    }
  }, [stopAudioMeter]);

  const stopMediaStream = useCallback(() => {
    stopAudioMeter();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      streamRef.current = null;
    }
  }, [stopAudioMeter]);

  const stopRecorder = useCallback(async (): Promise<void> => {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    if (rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        rec.addEventListener('stop', done, { once: true });
        try {
          rec.stop();
        } catch {
          resolve();
        }
        window.setTimeout(resolve, 600);
      });
    }
  }, []);

  const closeGuestPeer = useCallback((viewerId: string) => {
    const pc = guestPcsRef.current.get(viewerId);
    if (pc) {
      try {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {}
      guestPcsRef.current.delete(viewerId);
    }
    guestPendingIceRef.current.delete(viewerId);
    const el = guestAudioElsRef.current.get(viewerId);
    if (el) {
      try {
        el.pause();
        el.srcObject = null;
        el.remove();
      } catch {}
      guestAudioElsRef.current.delete(viewerId);
    }
    mixerRef.current?.removeRemoteStream(viewerId);
  }, []);

  const closeAllGuestPeers = useCallback(() => {
    Array.from(guestPcsRef.current.keys()).forEach((id) => closeGuestPeer(id));
    Array.from(guestAudioElsRef.current.keys()).forEach((id) => closeGuestPeer(id));
    guestPendingIceRef.current.clear();
  }, [closeGuestPeer]);

  const closeWs = useCallback(() => {
    closeAllGuestPeers();
    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
  }, [closeAllGuestPeers]);

  const attachAudioMeter = useCallback((ms: MediaStream) => {
    stopAudioMeter();
    try {
      const mixer = ensureMixer();
      mixer.setMicStream(ms);
      const analyser = mixer.getMasterAnalyser();
      if (!analyser) return;
      analyserRef.current = analyser;
      const bins = new Uint8Array(analyser.frequencyBinCount);
      let lastTick = 0;

      const tick = (now: number) => {
        if (!analyserRef.current) return;
        if (now - lastTick >= 65) {
          lastTick = now;
          analyserRef.current.getByteFrequencyData(bins);
          const next: number[] = [];
          const count = 24;
          for (let i = 0; i < count; i++) {
            const idx = Math.min(bins.length - 1, Math.floor((i / count) * bins.length));
            next.push(Math.max(0.08, bins[idx] / 255));
          }
          setAudioLevels(next);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {}
  }, [ensureMixer, stopAudioMeter]);

  const acquireMic = useCallback(async (micId?: string) => {
    const supportErr = getMediaSupportError(isEn);
    if (supportErr) {
      setMediaError(supportErr);
      return null;
    }
    setMediaError(null);
    stopMediaStream();
    try {
      const constraints: MediaStreamConstraints = {
        video: false,
        audio: {
          ...(micId ? { deviceId: { exact: micId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      };
      const ms = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = ms;
      setPermissionReady(true);
      ms.getAudioTracks().forEach((t) => {
        t.enabled = !micMuted;
      });
      attachAudioMeter(ms);
      const { microphones: mics } = await listConnectedMediaDevices(isEn);
      setMicrophones(mics);
      if (!micId && mics.length > 0) {
        const activeTrackId = ms.getAudioTracks()[0]?.getSettings?.()?.deviceId;
        setSelectedMicId(activeTrackId || mics[0].deviceId);
      }
      return ms;
    } catch (err: any) {
      setMediaError(
        err?.name === 'NotAllowedError'
          ? isEn
            ? 'Microphone permission denied. Please allow microphone access.'
            : 'دسترسی به میکروفون رد شد. لطفاً مجوز میکروفون را در مرورگر فعال کنید.'
          : err?.name === 'NotFoundError'
          ? isEn
            ? 'No microphone detected on this device.'
            : 'میکروفونی روی این دستگاه یافت نشد.'
          : err?.message || (isEn ? 'Could not access microphone.' : 'خطا در اتصال به میکروفون.')
      );
      return null;
    }
  }, [attachAudioMeter, isEn, micMuted, stopMediaStream]);

  // Reset & load allowed podcast channels on open
  useEffect(() => {
    if (!open) {
      void stopRecorder();
      closeWs();
      stopMediaStream();
      disposeMixer();
      if (localRecordingUrl) {
        URL.revokeObjectURL(localRecordingUrl);
        setLocalRecordingUrl(null);
      }
      return;
    }
    setStage('setup');
    setError(null);
    setMediaError(null);
    setCoverError(null);
    setActiveStream(null);
    setChatMessages([]);
    setFloatingReactions([]);
    setViewerCount(0);
    setPeakViewers(0);
    setLikesCount(0);
    setElapsedSeconds(0);
    setMicMuted(false);
    setSoundboardOptions((prev) => ({ ...prev, micMuted: false }));
    setSoundUploadError(null);
    setPublishingBusy(false);
    setPublishedEpisodeId(null);
    setPublishError(null);
    setCohosts([]);
    setRoomListeners([]);
    setGuestGains({});
    setPolls([]);
    setPollError(null);
    closeAllGuestPeers();
    recordedChunksRef.current = [];
    setLoadingChannels(true);

    if (scheduledStream) {
      setTitle(scheduledStream.title || '');
      setDescription(scheduledStream.description || '');
      setCategoryId(scheduledStream.categoryId || '');
      setVisibility(scheduledStream.visibility || 'public');
      setShowOnHome(scheduledStream.showOnHome !== false);
      setAllowChat(scheduledStream.allowChat !== false);
      setAllowLikes(scheduledStream.allowLikes !== false);
      setAllowReactions(scheduledStream.allowReactions !== false);
      setAllowGuestRequests(scheduledStream.allowGuestRequests !== false);
      if (scheduledStream.allowedReactions?.length) {
        setAllowedReactions([...scheduledStream.allowedReactions]);
      }
      setCoverDataUrl(scheduledStream.previewImageDataUrl || null);
    } else {
      setAllowGuestRequests(true);
    }

    fetchLiveChannels('podcast')
      .then((res) => {
        const list = res.channels || [];
        setChannels(list);
        const preferred = scheduledStream?.categoryId || defaultCategoryId;
        if (preferred && list.some((c) => c.id === preferred)) {
          setCategoryId(preferred);
        } else if (list.length > 0) {
          setCategoryId(list[0].id);
        } else {
          setCategoryId('');
        }
      })
      .catch((err: any) => {
        setError(err?.message || (isEn ? 'Failed to load podcast channels.' : 'خطا در دریافت کانال‌های مجاز پادکست.'));
      })
      .finally(() => setLoadingChannels(false));

    void acquireMic();

    return () => {
      void stopRecorder();
      closeWs();
      stopMediaStream();
      disposeMixer();
    };
  }, [open]);

  // Live duration timer
  useEffect(() => {
    if (stage !== 'live') return;
    const t = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  // Auto-scroll chat
  useEffect(() => {
    if (chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
    }
  }, [chatMessages.length]);

  const handleToggleMicMute = () => {
    const next = !micMuted;
    setMicMuted(next);
    setSoundboardOptions((prev) => {
      const updated = { ...prev, micMuted: next };
      mixerRef.current?.updateOptions({ micMuted: next });
      return updated;
    });
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
  };

  const handleUpdateSoundboardOptions = useCallback((partial: Partial<SoundboardMixerOptions>) => {
    setSoundboardOptions((prev) => {
      const next = { ...prev, ...partial };
      mixerRef.current?.updateOptions(partial);
      return next;
    });
  }, []);

  const handleToggleSoundboardMusic = useCallback(async (id: string) => {
    const mixer = ensureMixer();
    await mixer.playOrToggleMusic(id);
  }, [ensureMixer]);

  const handleTriggerSoundboardSfx = useCallback(async (id: string) => {
    const mixer = ensureMixer();
    await mixer.triggerSfx(id);
  }, [ensureMixer]);

  const handleStopAllSoundboard = useCallback(() => {
    mixerRef.current?.stopAll();
  }, []);

  const handleUploadCustomSound = useCallback(async (file: File, kind: SoundboardTrackKind) => {
    setSoundUploadError(null);
    const isAudio =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|ogg|m4a|webm)$/i.test(file.name);
    if (!isAudio) {
      setSoundUploadError(
        isEn
          ? 'Please select a valid audio file (MP3, WAV, OGG, M4A, or WebM).'
          : 'لطفاً یک فایل صوتی معتبر (MP3، WAV، OGG، M4A یا WebM) انتخاب کنید.'
      );
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setSoundUploadError(
        isEn
          ? 'Audio file must be 25 MB or smaller.'
          : 'حجم فایل صوتی باید حداکثر ۲۵ مگابایت باشد.'
      );
      return;
    }
    setUploadingSoundKind(kind);
    try {
      const mixer = ensureMixer();
      const id = `custom-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const { durationSeconds } = await mixer.registerCustomFile(id, file);
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 48) || (isEn ? 'Custom Audio' : 'صوت دلخواه');
      setSoundboardTracks((prev) => [
        ...prev,
        {
          id,
          kind,
          labelFa: cleanName,
          labelEn: cleanName,
          categoryFa: 'دلخواه',
          categoryEn: 'Custom',
          durationSeconds,
          builtIn: false,
          icon: 'custom',
        },
      ]);
    } catch {
      setSoundUploadError(
        isEn
          ? 'Could not decode this audio file. Try MP3 or WAV.'
          : 'رمزگشایی این فایل صوتی ممکن نشد. فرمت MP3 یا WAV را امتحان کنید.'
      );
    } finally {
      setUploadingSoundKind(null);
    }
  }, [ensureMixer, isEn]);

  const handleRemoveCustomSound = useCallback((id: string) => {
    mixerRef.current?.removeCustomBuffer(id);
    setSoundboardTracks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleSelectMic = async (micId: string) => {
    setSelectedMicId(micId);
    const ms = await acquireMic(micId);
    // Because MediaRecorder consumes mixer.getMixedStream(), switching mic keeps music & live stream uninterrupted!
    if (stage === 'live' && ms && !mixerRef.current?.getMixedStream() && wsRef.current?.readyState === WebSocket.OPEN) {
      await stopRecorder();
      startAudioRecorder(ms, wsRef.current);
    }
  };

  const processCoverFile = async (file: File | null | undefined) => {
    if (!file) return;
    setCoverError(null);
    try {
      const dataUrl = await compressCoverImageToJpeg(file, isEn);
      setCoverDataUrl(dataUrl);
      if (stage === 'live' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'broadcaster:frame', dataUrl }));
      }
    } catch (err: any) {
      setCoverError(
        err?.message ||
          (isEn ? 'Failed to process cover.' : 'خطا در آماده‌سازی تصویر کاور.')
      );
    }
  };

  const handlePickCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    await processCoverFile(file);
  };

  const handleCoverDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsCoverDragging(false);
    const file = e.dataTransfer.files?.[0];
    await processCoverFile(file);
  };

  const handleRemoveCover = () => {
    setCoverDataUrl(null);
    setCoverError(null);
    if (coverInputRef.current) coverInputRef.current.value = '';
  };

  const startAudioRecorder = useCallback((ms: MediaStream, ws: WebSocket) => {
    if (typeof MediaRecorder === 'undefined') return;
    const picked = pickSupportedAudioMime();
    setRecordingExt(picked.ext);

    try {
      ws.send(
        JSON.stringify({
          type: 'broadcaster:recording_meta',
          mime: picked.mime,
          ext: picked.ext,
        })
      );
      ws.send(
        JSON.stringify({
          type: 'broadcaster:media_mime',
          mime: picked.mime,
        })
      );
    } catch {}

    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(ms, {
        mimeType: picked.mime,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      try {
        rec = new MediaRecorder(ms);
      } catch {
        return;
      }
    }
    recorderRef.current = rec;

    rec.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return;
      recordedChunksRef.current.push(ev.data);
      if (ws.readyState !== WebSocket.OPEN) return;
      ev.data
        .arrayBuffer()
        .then((ab) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const bytes = new Uint8Array(ab.byteLength + 1);
          bytes[0] = WS_BIN_RECORD_CHUNK;
          bytes.set(new Uint8Array(ab), 1);
          try {
            ws.send(bytes);
          } catch {}
        })
        .catch(() => {});
    };

    try {
      rec.start(500);
    } catch {}
  }, []);

  const handleGoLive = async () => {
    if (!title.trim()) {
      setError(isEn ? 'Broadcast title is required.' : 'عنوان پخش زنده پادکست الزامی است.');
      return;
    }
    if (!categoryId) {
      setError(isEn ? 'Please select a podcast channel.' : 'لطفاً یک کانال پادکست انتخاب کنید.');
      return;
    }
    setError(null);
    setStage('starting');

    let ms = streamRef.current;
    if (!ms || ms.getAudioTracks().every((t) => t.readyState === 'ended')) {
      ms = await acquireMic(selectedMicId || undefined);
    }
    if (!ms) {
      setStage('setup');
      return;
    }

    try {
      const created = scheduledStream
        ? await startScheduledLiveStreamApi(scheduledStream.id, {
            deviceType: deviceKind,
            previewImageDataUrl: coverDataUrl,
          })
        : await createLiveStream({
            streamKind: 'podcast',
            title: title.trim(),
            description: description.trim(),
            categoryId,
            visibility,
            showOnHome,
            allowChat,
            allowLikes,
            allowReactions,
            allowGuestRequests,
            allowedReactions,
            deviceType: deviceKind,
            previewImageDataUrl: coverDataUrl,
          });

      setActiveStream(created.stream);
      setViewerCount(created.stream.viewerCount || 0);
      setPeakViewers(created.stream.peakViewers || 0);
      setLikesCount(created.stream.likesCount || 0);
      setElapsedSeconds(0);
      setCohosts([]);
      setRoomListeners([]);
      setGuestGains({});
      setPolls([]);
      setPollError(null);
      closeAllGuestPeers();
      if (Array.isArray(created.iceServers) && created.iceServers.length > 0) {
        iceServersRef.current = created.iceServers;
      } else {
        iceServersRef.current = [{ urls: 'stun:stun.l.google.com:19302' }];
      }
      recordedChunksRef.current = [];
      onStreamStarted?.(created.stream);

      const ws = new WebSocket(getLiveWsUrl());
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'broadcaster:join',
            streamId: created.stream.id,
            broadcasterKey: created.broadcasterKey,
            token: getAuthToken() || undefined,
          })
        );
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg: any;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === 'broadcaster:joined') {
          setStage('live');
          if (Array.isArray(msg.chatMessages)) {
            setChatMessages(msg.chatMessages);
          }
          if (Array.isArray(msg.cohosts)) {
            setCohosts(msg.cohosts);
          }
          if (Array.isArray(msg.listeners)) {
            setRoomListeners(msg.listeners);
          }
          if (Array.isArray(msg.polls)) {
            setPolls(msg.polls);
          }
          if (coverDataUrlRef.current) {
            try {
              ws.send(JSON.stringify({ type: 'broadcaster:frame', dataUrl: coverDataUrlRef.current }));
            } catch {}
          }
          if (streamRef.current) {
            const mixer = ensureMixer();
            void mixer.resume().then(() => {
              const outStream = mixer.getMixedStream() || streamRef.current;
              if (outStream && ws.readyState === WebSocket.OPEN) {
                startAudioRecorder(outStream, ws);
              }
            });
          }
        } else if (msg.type === 'cohosts:state' && Array.isArray(msg.cohosts)) {
          const nextList: CoHostDto[] = msg.cohosts;
          setCohosts(nextList);
          const onAirIds = new Set(
            nextList.filter((c) => c.status === 'on_air').map((c) => c.viewerId)
          );
          Array.from(guestPcsRef.current.keys()).forEach((id) => {
            if (!onAirIds.has(id)) closeGuestPeer(id);
          });
          nextList.forEach((c) => {
            if (c.status === 'on_air') {
              mixerRef.current?.setRemoteMuted(c.viewerId, Boolean(c.mutedByHost || c.selfMuted));
            }
          });
        } else if (msg.type === 'listeners:state' && Array.isArray(msg.listeners)) {
          setRoomListeners(msg.listeners);
        } else if (msg.type === 'guest:webrtc:offer' && msg.viewerId && msg.sdp) {
          const guestViewerId = String(msg.viewerId);
          void (async () => {
            try {
              closeGuestPeer(guestViewerId);
              const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
              guestPcsRef.current.set(guestViewerId, pc);

              pc.onicecandidate = (iceEv) => {
                if (iceEv.candidate && ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.send(
                      JSON.stringify({
                        type: 'guest:webrtc:ice',
                        targetViewerId: guestViewerId,
                        candidate: iceEv.candidate.toJSON(),
                      })
                    );
                  } catch {}
                }
              };

              pc.ontrack = (trackEv) => {
                const remoteStream = trackEv.streams?.[0] || new MediaStream([trackEv.track]);
                // Keep a muted hidden <audio> sink attached so Chromium always decodes WebRTC audio for Web Audio API
                try {
                  let el = guestAudioElsRef.current.get(guestViewerId);
                  if (!el) {
                    el = document.createElement('audio');
                    el.autoplay = true;
                    el.muted = true;
                    el.setAttribute('playsinline', 'true');
                    el.style.display = 'none';
                    document.body.appendChild(el);
                    guestAudioElsRef.current.set(guestViewerId, el);
                  }
                  el.srcObject = remoteStream;
                  el.play().catch(() => {});
                } catch {}

                const entry = cohostsRef.current.find((c) => c.viewerId === guestViewerId);
                const isMutedNow = Boolean(entry?.mutedByHost || entry?.selfMuted);
                const gainVal = guestGainsRef.current[guestViewerId] ?? 1.0;
                const mixer = ensureMixer();
                void mixer.resume().then(() => {
                  mixer.addRemoteStream(guestViewerId, remoteStream, gainVal, isMutedNow);
                });
              };

              pc.onconnectionstatechange = () => {
                if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                  closeGuestPeer(guestViewerId);
                }
              };

              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const queued = guestPendingIceRef.current.get(guestViewerId) || [];
              guestPendingIceRef.current.delete(guestViewerId);
              for (const cand of queued) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch {}
              }
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'guest:webrtc:answer',
                    targetViewerId: guestViewerId,
                    sdp: answer,
                  })
                );
              }
            } catch {
              closeGuestPeer(guestViewerId);
            }
          })();
        } else if (msg.type === 'guest:webrtc:ice' && msg.viewerId && msg.candidate) {
          const guestViewerId = String(msg.viewerId);
          const pc = guestPcsRef.current.get(guestViewerId);
          if (pc && pc.remoteDescription) {
            pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
          } else {
            const list = guestPendingIceRef.current.get(guestViewerId) || [];
            if (list.length < 40) {
              list.push(msg.candidate);
              guestPendingIceRef.current.set(guestViewerId, list);
            }
          }
        } else if (msg.type === 'live:stats') {
          setViewerCount(Number(msg.viewerCount) || 0);
          setPeakViewers(Number(msg.peakViewers) || 0);
          setLikesCount(Number(msg.likesCount) || 0);
        } else if (msg.type === 'chat:message' && msg.message) {
          setChatMessages((prev) => [...prev.slice(-199), msg.message]);
        } else if (msg.type === 'chat:deleted' && msg.messageId) {
          setChatMessages((prev) => prev.filter((m) => m.id !== msg.messageId));
        } else if (msg.type === 'live:emoji_reaction' && msg.emoji) {
          const id = msg.id || `rx-${Date.now()}-${Math.random()}`;
          setFloatingReactions((prev) => [
            ...prev.slice(-18),
            {
              id,
              emoji: msg.emoji,
              rightPct: 10 + Math.random() * 75,
              swayPx: Math.round((Math.random() - 0.5) * 44),
            },
          ]);
        } else if (msg.type === 'live:reaction' && typeof msg.likesCount === 'number') {
          setLikesCount(msg.likesCount);
        } else if (msg.type === 'live:updated' && msg.stream) {
          setActiveStream(msg.stream);
          if (typeof msg.stream.allowChat === 'boolean') setAllowChat(msg.stream.allowChat);
          if (typeof msg.stream.allowLikes === 'boolean') setAllowLikes(msg.stream.allowLikes);
          if (typeof msg.stream.allowReactions === 'boolean') setAllowReactions(msg.stream.allowReactions);
          if (typeof msg.stream.allowGuestRequests === 'boolean') setAllowGuestRequests(msg.stream.allowGuestRequests);
          if (typeof msg.stream.showOnHome === 'boolean') setShowOnHome(msg.stream.showOnHome);
        } else if (msg.type === 'poll:created' && msg.poll) {
          const incoming: LivePollDto = msg.poll;
          setPollError(null);
          setPolls((prev) => {
            if (prev.some((p) => p.id === incoming.id)) return prev;
            return [
              incoming,
              ...prev.map((p) =>
                p.status === 'active'
                  ? { ...p, status: 'closed' as const, closedAt: incoming.createdAt }
                  : p
              ),
            ];
          });
        } else if (msg.type === 'poll:updated' && msg.poll) {
          const incoming: LivePollDto = msg.poll;
          setPolls((prev) => {
            if (!prev.some((p) => p.id === incoming.id)) return [incoming, ...prev];
            return prev.map((p) => (p.id === incoming.id ? incoming : p));
          });
        } else if (msg.type === 'poll:deleted' && msg.pollId) {
          setPolls((prev) => prev.filter((p) => p.id !== msg.pollId));
        } else if (msg.type === 'poll:error') {
          setPollError(
            String(isEn ? msg.errorEn || msg.errorFa || 'Poll error.' : msg.errorFa || msg.errorEn || 'خطا در نظرسنجی.')
          );
        } else if (msg.type === 'error' && msg.message) {
          setError(String(msg.message));
        }
      };

      ws.onerror = () => {
        if (stageRef.current === 'starting') {
          setError(isEn ? 'Failed to connect live audio socket.' : 'خطا در اتصال به سوکت پخش زنده صوتی.');
          setStage('setup');
        }
      };
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Failed to start live podcast.' : 'خطا در شروع پخش زنده پادکست.'));
      setStage('setup');
    }
  };

  const handleEndBroadcast = async () => {
    const current = activeStreamRef.current;
    if (!current || endingBusy) return;
    setEndingBusy(true);
    try {
      await stopRecorder();
      if (recordedChunksRef.current.length > 0) {
        const mime = recordingExt === 'mp4' ? 'audio/mp4' : 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        setLocalRecordingUrl(URL.createObjectURL(blob));
      }
      await finalizeLiveRecordingApi(current.id).catch(() => {});
      const ended = await endLiveStreamApi(current.id);
      setActiveStream(ended.stream);
      onStreamEnded?.(ended.stream);
      mixerRef.current?.stopAll();
      closeWs();
      stopMediaStream();
      setStage('ended');
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Failed to end broadcast.' : 'خطا در پایان دادن به پخش زنده.'));
    } finally {
      setEndingBusy(false);
    }
  };

  const handlePublishToPodcasts = async () => {
    const targetId = activeStream?.id;
    if (!targetId || publishingBusy || publishedEpisodeId) return;
    setPublishingBusy(true);
    setPublishError(null);
    try {
      const res = await publishLiveStreamApi(targetId, { audioFormat: 'mp3' });
      setPublishedEpisodeId(res.itemId);
      setActiveStream(res.stream);
      onStreamEnded?.(res.stream);
    } catch (err: any) {
      setPublishError(
        err?.message || (isEn ? 'Failed to publish podcast episode.' : 'خطا در انتشار اپیزود پادکست.')
      );
    } finally {
      setPublishingBusy(false);
    }
  };

  const handleToggleLiveMeta = async (field: 'chat' | 'likes' | 'reactions' | 'guests' | 'home') => {
    if (!activeStream || togglingMeta) return;
    setTogglingMeta(field);
    try {
      const payload =
        field === 'chat'
          ? { allowChat: !allowChat }
          : field === 'likes'
          ? { allowLikes: !allowLikes }
          : field === 'reactions'
          ? { allowReactions: !allowReactions }
          : field === 'guests'
          ? { allowGuestRequests: !allowGuestRequests }
          : { showOnHome: !showOnHome };
      const res = await updateLiveStreamApi(activeStream.id, payload);
      setActiveStream(res.stream);
      if (field === 'chat') setAllowChat(res.stream.allowChat);
      if (field === 'likes') setAllowLikes(res.stream.allowLikes);
      if (field === 'reactions') setAllowReactions(res.stream.allowReactions);
      if (field === 'guests') setAllowGuestRequests(res.stream.allowGuestRequests !== false);
      if (field === 'home') setShowOnHome(res.stream.showOnHome);
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Could not update setting.' : 'خطا در بروزرسانی تنظیم.'));
    } finally {
      setTogglingMeta(null);
    }
  };

  const handleSendHostWs = useCallback((payload: Record<string, any>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {}
    }
  }, []);

  const handleApproveGuest = useCallback(
    (viewerId: string) => {
      handleSendHostWs({ type: 'host:guest_approve', targetViewerId: viewerId });
    },
    [handleSendHostWs]
  );

  const handleDeclineGuest = useCallback(
    (viewerId: string) => {
      handleSendHostWs({ type: 'host:guest_decline', targetViewerId: viewerId });
    },
    [handleSendHostWs]
  );

  const handleInviteListener = useCallback(
    (viewerId: string) => {
      handleSendHostWs({ type: 'host:guest_invite', targetViewerId: viewerId });
    },
    [handleSendHostWs]
  );

  const handleToggleGuestMute = useCallback(
    (viewerId: string, muted: boolean) => {
      mixerRef.current?.setRemoteMuted(viewerId, muted);
      handleSendHostWs({ type: 'host:guest_mute', targetViewerId: viewerId, muted });
    },
    [handleSendHostWs]
  );

  const handleRemoveGuest = useCallback(
    (viewerId: string) => {
      closeGuestPeer(viewerId);
      handleSendHostWs({ type: 'host:guest_remove', targetViewerId: viewerId });
    },
    [closeGuestPeer, handleSendHostWs]
  );

  const handleChangeGuestGain = useCallback((viewerId: string, gain: number) => {
    const clamped = Math.max(0, Math.min(1.5, gain));
    setGuestGains((prev) => ({ ...prev, [viewerId]: clamped }));
    mixerRef.current?.setRemoteGain(viewerId, clamped);
  }, []);

  const handleCreatePoll = useCallback(
    (question: string, options: string[], showResultsLive: boolean) => {
      setPollError(null);
      handleSendHostWs({ type: 'host:poll_create', question, options, showResultsLive });
    },
    [handleSendHostWs]
  );

  const handleClosePoll = useCallback(
    (pollId: string) => {
      handleSendHostWs({ type: 'host:poll_close', pollId });
    },
    [handleSendHostWs]
  );

  const handleDeletePoll = useCallback(
    (pollId: string) => {
      handleSendHostWs({ type: 'host:poll_delete', pollId });
    },
    [handleSendHostWs]
  );

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'chat:send', text }));
    setChatInput('');
  };

  const handleCopyLink = async () => {
    if (!activeStream) return;
    try {
      await navigator.clipboard.writeText(buildLiveShareUrl(activeStream.id));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {}
  };

  const handleRequestClose = () => {
    if (stage === 'live') {
      void handleEndBroadcast();
      return;
    }
    onClose();
  };

  useScrollLock(open);

  if (!open) return null;

  const surfaceCls = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#10131b] border-white/10 text-zinc-100';
  const cardBg = isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/10';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-violet-500'
    : 'bg-slate-950/70 border-white/15 text-white placeholder:text-slate-500 focus:border-violet-500';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[10500] flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm overscroll-contain"
    >
      <div className={`w-full max-w-5xl max-h-[94vh] rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${surfaceCls}`}>
        {/* Header */}
        <div className={`px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${isLightMode ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]'}`}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white flex items-center justify-center shadow-lg shadow-violet-600/30 shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold truncate">
                  {stage === 'live'
                    ? isEn ? 'On Air — Podcast Live Studio' : 'در حال پخش زنده صوتی'
                    : stage === 'ended'
                    ? isEn ? 'Broadcast Ended' : 'پایان پخش زنده پادکست'
                    : isEn ? 'Go Live — Podcast Studio' : 'استودیو پخش زنده پادکست'}
                </h2>
                {stage === 'live' && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    <span>{isEn ? 'ON AIR' : 'زنده'}</span>
                  </span>
                )}
                {stage === 'ended' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px] font-bold">
                    <Check className="w-3 h-3" />
                    <span>{isEn ? 'WRAPPED' : 'پایان‌یافته'}</span>
                  </span>
                )}
              </div>
              <p className={`text-[11px] truncate ${mutedText}`}>
                {stage === 'ended'
                  ? isEn
                    ? 'Review broadcast stats, replay audio, download formats, or publish directly to your channel'
                    : 'مرور آمار برنامه، بازپخش صوتی، دانلود فرمت‌های مختلف و انتشار مستقیم در کانال پادکست'
                  : isEn
                  ? 'Live audio streaming with real-time chat, reactions & automatic replay'
                  : 'پخش زنده صوتی با میکروفون، چت زنده، واکنش‌ها و ضبط خودکار'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRequestClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition ${
              isLightMode ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
            }`}
            aria-label={isEn ? 'Close' : 'بستن'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {stage === 'setup' || stage === 'starting' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Studio Audio Preview + Cover */}
              <div className="lg:col-span-5 space-y-4">
                <div className="podcast-stage-ui relative rounded-2xl overflow-hidden border border-violet-500/30 bg-gradient-to-br from-violet-950 via-[#151226] to-slate-950 p-6 flex flex-col items-center justify-center text-white min-h-[270px]">
                  {coverDataUrl && (
                    <img
                      src={coverDataUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm pointer-events-none"
                    />
                  )}
                  <div className="relative z-10 flex flex-col items-center gap-4 w-full">
                    <div className={`w-24 h-24 rounded-full border-2 flex items-center justify-center shadow-2xl overflow-hidden transition ${
                      micMuted
                        ? 'border-rose-500/60 bg-rose-950/60'
                        : 'border-violet-400/70 bg-violet-600/30'
                    }`}>
                      {coverDataUrl ? (
                        <img src={coverDataUrl} alt="" className="w-full h-full object-cover" />
                      ) : micMuted ? (
                        <MicOff className="w-9 h-9 text-rose-300" />
                      ) : (
                        <Mic className="w-9 h-9 text-violet-200" />
                      )}
                    </div>

                    {/* Live mixed waveform bars (mic + music + SFX) */}
                    <div className="flex items-end justify-center gap-1 h-12 w-full max-w-[260px]" dir="ltr">
                      {audioLevels.map((lvl, idx) => {
                        const soundActive = soundboardSnapshot.musicPlaying || soundboardSnapshot.activeSfxIds.length > 0;
                        const visualMuted = micMuted && !soundActive;
                        return (
                          <span
                            key={idx}
                            className={`w-1.5 rounded-full transition-all duration-75 ${
                              visualMuted ? 'bg-rose-400/40' : 'bg-gradient-to-t from-violet-500 to-fuchsia-300'
                            }`}
                            style={{ height: `${Math.round((visualMuted ? 0.08 : lvl) * 100)}%` }}
                          />
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleMicMute}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer transition ${
                          micMuted ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                        }`}
                      >
                        {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        <span>{micMuted ? (isEn ? 'Unmute Mic' : 'وصل میکروفون') : isEn ? 'Mute Mic' : 'قطع موقت میکروفون'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>{coverDataUrl ? (isEn ? 'Change Cover' : 'تغییر کاور') : isEn ? 'Cover Art' : 'انتخاب کاور'}</span>
                      </button>
                      {coverDataUrl && (
                        <button
                          type="button"
                          onClick={handleRemoveCover}
                          className="w-8 h-8 rounded-full bg-black/50 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer transition"
                          title={isEn ? 'Remove cover' : 'حذف کاور'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => void handlePickCover(e)}
                      />
                    </div>
                  </div>
                </div>
                {mediaError && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs flex items-start justify-between gap-2">
                    <span>{mediaError}</span>
                    <button
                      type="button"
                      onClick={() => void acquireMic(selectedMicId || undefined)}
                      className="inline-flex items-center gap-1 font-bold underline shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{isEn ? 'Retry' : 'تلاش مجدد'}</span>
                    </button>
                  </div>
                )}

                {microphones.length > 0 && (
                  <div className="space-y-1.5">
                    <label className={`text-[11px] font-semibold block ${mutedText}`}>
                      {isEn ? 'Microphone Input' : 'انتخاب میکروفون'}
                    </label>
                    <select
                      value={selectedMicId}
                      onChange={(e) => void handleSelectMic(e.target.value)}
                      className={`w-full h-9 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                    >
                      {microphones.map((m) => (
                        <option key={m.deviceId} value={m.deviceId}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Right: Form & Toggles */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className={`text-xs font-semibold block ${mutedText}`}>
                      {isEn ? 'Live Podcast Title' : 'عنوان پخش زنده پادکست'} *
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={140}
                      placeholder={isEn ? 'e.g. Live Q&A Episode #12' : 'مثلاً: گفت‌وگوی زنده قسمت ۱۲'}
                      className={`w-full h-10 px-3.5 rounded-xl border text-xs sm:text-sm focus:outline-none ${inputCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className={`text-xs font-semibold block ${mutedText}`}>
                      {isEn ? 'Podcast Channel' : 'کانال پادکست'} *
                    </label>
                    {loadingChannels ? (
                      <div className={`h-10 rounded-xl border px-3 flex items-center gap-2 text-xs ${cardBg}`}>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-500" />
                        <span>{isEn ? 'Loading channels...' : 'در حال دریافت کانال‌ها...'}</span>
                      </div>
                    ) : (
                      <select
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className={`w-full h-10 px-3 rounded-xl border text-xs sm:text-sm focus:outline-none ${inputCls}`}
                      >
                        {channels.length === 0 ? (
                          <option value="">{isEn ? 'No permitted channels' : 'کانال مجازی وجود ندارد'}</option>
                        ) : (
                          channels.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))
                        )}
                      </select>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className={`text-xs font-semibold block ${mutedText}`}>
                      {isEn ? 'Visibility' : 'سطح دسترسی'}
                    </label>
                    <div className={`grid grid-cols-2 p-1 rounded-xl border ${cardBg}`}>
                      <button
                        type="button"
                        onClick={() => setVisibility('public')}
                        className={`h-8 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          visibility === 'public' ? 'bg-violet-600 text-white' : mutedText
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Public' : 'عمومی'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibility('internal')}
                        className={`h-8 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                          visibility === 'internal' ? 'bg-amber-600 text-white' : mutedText
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Internal' : 'داخلی'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Cover Art Upload */}
                <div className="space-y-1.5">
                  <label className={`text-xs font-semibold block ${mutedText}`}>
                    {isEn ? 'Broadcast Cover Art (Optional)' : 'تصویر کاور پخش زنده پادکست (اختیاری)'}
                  </label>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => coverInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        coverInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isCoverDragging) setIsCoverDragging(true);
                    }}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsCoverDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsCoverDragging(false);
                    }}
                    onDrop={(e) => void handleCoverDrop(e)}
                    className={`group rounded-2xl border-2 border-dashed p-3 flex flex-wrap sm:flex-nowrap items-center gap-3 cursor-pointer transition ${
                      isCoverDragging
                        ? 'border-violet-500 bg-violet-500/10'
                        : isLightMode
                        ? 'border-slate-300 bg-slate-50/80 hover:border-violet-400 hover:bg-violet-50/50'
                        : 'border-white/15 bg-white/[0.02] hover:border-violet-500/60 hover:bg-violet-500/5'
                    }`}
                  >
                    <div
                      className={`w-16 h-16 rounded-xl overflow-hidden shrink-0 border flex items-center justify-center ${
                        isLightMode
                          ? 'border-slate-200 bg-white text-slate-400'
                          : 'border-white/10 bg-slate-900/70 text-zinc-400'
                      }`}
                    >
                      {coverDataUrl ? (
                        <img
                          src={coverDataUrl}
                          alt={isEn ? 'Broadcast cover preview' : 'پیش‌نمایش کاور پخش زنده'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImagePlus className="w-6 h-6 text-violet-500/80 group-hover:scale-105 transition" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p
                        className={`text-xs font-bold truncate ${
                          isLightMode ? 'text-slate-800' : 'text-zinc-100'
                        }`}
                      >
                        {coverDataUrl
                          ? isEn
                            ? 'Cover image selected'
                            : 'تصویر کاور انتخاب شده است'
                          : isCoverDragging
                          ? isEn
                            ? 'Drop image here'
                            : 'تصویر را اینجا رها کنید'
                          : isEn
                          ? 'Click to upload or drag & drop cover art'
                          : 'برای انتخاب کاور کلیک کنید یا تصویر را اینجا بکشید'}
                      </p>
                      <p className={`text-[11px] ${mutedText}`}>
                        {isEn
                          ? 'JPG, PNG or WebP — max 6 MB (square recommended)'
                          : 'فرمت JPG، PNG یا WebP — حداکثر ۶ مگابایت (نسبت مربعی پیشنهادی)'}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer transition ${
                          isLightMode
                            ? 'bg-violet-600 hover:bg-violet-700 text-white'
                            : 'bg-violet-600/90 hover:bg-violet-500 text-white'
                        }`}
                      >
                        <UploadCloud className="w-3.5 h-3.5" />
                        <span>
                          {coverDataUrl
                            ? isEn
                              ? 'Change'
                              : 'تغییر'
                            : isEn
                            ? 'Upload'
                            : 'انتخاب'}
                        </span>
                      </button>
                      {coverDataUrl && (
                        <button
                          type="button"
                          onClick={handleRemoveCover}
                          className={`inline-flex items-center justify-center w-8 h-8 rounded-xl border cursor-pointer transition ${
                            isLightMode
                              ? 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20'
                          }`}
                          title={isEn ? 'Remove cover' : 'حذف کاور'}
                          aria-label={isEn ? 'Remove cover' : 'حذف کاور'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {coverError && (
                    <div className="text-[11px] font-medium text-rose-500 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{coverError}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className={`text-xs font-semibold block ${mutedText}`}>
                    {isEn ? 'Description' : 'توضیحات (اختیاری)'}
                  </label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    placeholder={isEn ? 'Short overview of this live audio session...' : 'توضیح کوتاهی درباره موضوع این گفت‌وگوی زنده...'}
                    className={`w-full p-3 rounded-xl border text-xs sm:text-sm focus:outline-none resize-none ${inputCls}`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <PodcastSwitchRow
                    checked={showOnHome}
                    isLightMode={isLightMode}
                    activeIconClass="bg-violet-500/15 text-violet-500"
                    icon={showOnHome ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    label={isEn ? 'Show on Live Page' : 'نمایش در صفحه پخش زنده'}
                    statusText={showOnHome ? (isEn ? 'Visible' : 'فعال') : isEn ? 'Hidden' : 'مخفی'}
                    onToggle={() => setShowOnHome((v) => !v)}
                  />
                  <PodcastSwitchRow
                    checked={allowChat}
                    isLightMode={isLightMode}
                    activeIconClass="bg-sky-500/15 text-sky-500"
                    icon={allowChat ? <MessageSquare className="w-4 h-4" /> : <MessageSquareOff className="w-4 h-4" />}
                    label={isEn ? 'Live Chat' : 'چت زنده شنوندگان'}
                    statusText={allowChat ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'بسته'}
                    onToggle={() => setAllowChat((v) => !v)}
                  />
                  <PodcastSwitchRow
                    checked={allowLikes}
                    isLightMode={isLightMode}
                    activeIconClass="bg-rose-500/15 text-rose-500"
                    icon={<Heart className="w-4 h-4" />}
                    label={isEn ? 'Likes' : 'پسندیدن (لایک)'}
                    statusText={allowLikes ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'غیرفعال'}
                    onToggle={() => setAllowLikes((v) => !v)}
                  />
                  <PodcastSwitchRow
                    checked={allowReactions}
                    isLightMode={isLightMode}
                    activeIconClass="bg-amber-500/15 text-amber-500"
                    icon={<Smile className="w-4 h-4" />}
                    label={isEn ? 'Emoji Reactions' : 'واکنش ایموجی'}
                    statusText={allowReactions ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'غیرفعال'}
                    onToggle={() => setAllowReactions((v) => !v)}
                  />
                  <PodcastSwitchRow
                    checked={allowGuestRequests}
                    isLightMode={isLightMode}
                    activeIconClass="bg-emerald-500/15 text-emerald-500"
                    icon={allowGuestRequests ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    label={isEn ? 'Guest Mic Requests' : 'مجوز درخواست میکروفون'}
                    statusText={allowGuestRequests ? (isEn ? 'Allowed' : 'فعال') : isEn ? 'Disabled' : 'بسته'}
                    onToggle={() => setAllowGuestRequests((v) => !v)}
                  />
                </div>

                {allowReactions && (
                  <ReactionPicker
                    selected={allowedReactions}
                    onChange={setAllowedReactions}
                    isEn={isEn}
                    isLightMode={isLightMode}
                  />
                )}

                <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className={`px-4 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${cardBg}`}
                  >
                    {isEn ? 'Cancel' : 'انصراف'}
                  </button>
                  <button
                    type="button"
                    disabled={stage === 'starting' || !permissionReady || channels.length === 0 || !title.trim()}
                    onClick={() => void handleGoLive()}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:brightness-110 text-white text-xs sm:text-sm font-bold shadow-lg shadow-violet-600/30 disabled:opacity-50 cursor-pointer transition"
                  >
                    {stage === 'starting' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isEn ? 'Starting...' : 'در حال راه‌اندازی...'}</span>
                      </>
                    ) : (
                      <>
                        <Radio className="w-4 h-4" />
                        <span>{isEn ? 'Start Live Podcast' : 'شروع پخش زنده پادکست'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              {/* Full-width Studio Soundboard for pre-live rehearsal & custom track loading */}
              <div className="lg:col-span-12">
                <PodcastSoundboardPanel
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  isLive={false}
                  expanded={soundboardExpanded}
                  onToggleExpand={() => setSoundboardExpanded((v) => !v)}
                  tracks={soundboardTracks}
                  snapshot={soundboardSnapshot}
                  options={soundboardOptions}
                  uploadingKind={uploadingSoundKind}
                  uploadError={soundUploadError}
                  onUpdateOptions={handleUpdateSoundboardOptions}
                  onToggleMusic={(id) => void handleToggleSoundboardMusic(id)}
                  onTriggerSfx={(id) => void handleTriggerSoundboardSfx(id)}
                  onStopAll={handleStopAllSoundboard}
                  onUploadCustom={(f, k) => void handleUploadCustomSound(f, k)}
                  onRemoveCustom={handleRemoveCustomSound}
                />
              </div>
            </div>
          ) : stage === 'live' && activeStream ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* On-Air Audio Studio */}
              <div className="lg:col-span-7 space-y-3">
                <div className="podcast-stage-ui relative rounded-2xl overflow-hidden border border-violet-500/40 bg-gradient-to-br from-violet-950 via-[#151226] to-slate-950 p-6 sm:p-8 text-white min-h-[290px] flex flex-col items-center justify-center">
                  {coverDataUrl && (
                    <img
                      src={coverDataUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-25 blur-md pointer-events-none"
                    />
                  )}
                  <FloatingReactionsOverlay items={floatingReactions} />

                  <div className="absolute top-3 start-3 flex items-center gap-2 z-10 text-white">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-600 text-white text-[10px] font-bold shadow">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      <span className="text-white">{isEn ? 'ON AIR' : 'پخش زنده صوتی'}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 text-white text-xs font-semibold tabular-nums backdrop-blur-sm">
                      <Circle className="w-2.5 h-2.5 text-rose-400 fill-current animate-pulse" />
                      <span className="text-white">{formatLiveDuration(elapsedSeconds)}</span>
                    </span>
                  </div>

                  <div className="absolute top-3 end-3 flex items-center gap-2 z-10 text-xs tabular-nums text-white">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 text-white backdrop-blur-sm">
                      <Users className="w-3.5 h-3.5 text-violet-300" />
                      <span className="text-white">{viewerCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 text-white backdrop-blur-sm">
                      <Heart className="w-3.5 h-3.5 text-rose-400" />
                      <span className="text-white">{likesCount}</span>
                    </span>
                  </div>

                  <div className="relative z-10 flex flex-col items-center gap-4 text-center w-full mt-6 text-white">
                    <div className="relative">
                      {!micMuted && (
                        <span className="absolute inset-0 rounded-full bg-violet-500/35 animate-ping" />
                      )}
                      <div className="relative w-28 h-28 rounded-full border-2 border-violet-300/70 bg-violet-600/30 flex items-center justify-center overflow-hidden shadow-2xl">
                        {coverDataUrl ? (
                          <img src={coverDataUrl} alt="" className="w-full h-full object-cover" />
                        ) : micMuted ? (
                          <MicOff className="w-10 h-10 text-rose-300" />
                        ) : (
                          <Mic className="w-10 h-10 text-white" />
                        )}
                      </div>
                    </div>

                    <div className="space-y-1 max-w-md text-white">
                      <h3 className="text-base sm:text-lg font-extrabold line-clamp-1 text-white">{activeStream.title}</h3>
                      <p className="text-xs text-violet-200/90">{activeStream.categoryName}</p>
                    </div>

                    <div className="flex items-end justify-center gap-1 h-12 w-full max-w-[300px]" dir="ltr">
                      {audioLevels.map((lvl, idx) => {
                        const soundActive = soundboardSnapshot.musicPlaying || soundboardSnapshot.activeSfxIds.length > 0;
                        const visualMuted = micMuted && !soundActive;
                        return (
                          <span
                            key={idx}
                            className={`w-1.5 rounded-full transition-all duration-75 ${
                              visualMuted ? 'bg-rose-400/40' : 'bg-gradient-to-t from-violet-500 via-fuchsia-400 to-white'
                            }`}
                            style={{ height: `${Math.round((visualMuted ? 0.08 : lvl) * 100)}%` }}
                          />
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleToggleMicMute}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                          micMuted ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                        }`}
                      >
                        {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                        <span>{micMuted ? (isEn ? 'Unmute' : 'وصل میکروفون') : isEn ? 'Mute' : 'بی‌صدا'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyLink()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-white/15 hover:bg-white/25 text-white cursor-pointer transition"
                      >
                        {copiedLink ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedLink ? (isEn ? 'Copied!' : 'کپی شد!') : isEn ? 'Share Link' : 'کپی لینک'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={endingBusy}
                        onClick={() => void handleEndBroadcast()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white shadow cursor-pointer disabled:opacity-60 transition"
                      >
                        {endingBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-3.5 h-3.5 fill-current" />}
                        <span>{isEn ? 'End Live' : 'پایان پخش'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live quick toggles */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  <button
                    type="button"
                    disabled={togglingMeta !== null}
                    onClick={() => void handleToggleLiveMeta('home')}
                    className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      showOnHome ? 'border-violet-500/40 bg-violet-500/15 text-violet-400' : cardBg
                    }`}
                  >
                    {showOnHome ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{showOnHome ? (isEn ? 'On Live Page' : 'نمایش فعال') : isEn ? 'Hidden' : 'مخفی'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={togglingMeta !== null}
                    onClick={() => void handleToggleLiveMeta('chat')}
                    className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      allowChat ? 'border-sky-500/40 bg-sky-500/15 text-sky-400' : cardBg
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{allowChat ? (isEn ? 'Chat On' : 'چت فعال') : isEn ? 'Chat Off' : 'چت بسته'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={togglingMeta !== null}
                    onClick={() => void handleToggleLiveMeta('likes')}
                    className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      allowLikes ? 'border-rose-500/40 bg-rose-500/15 text-rose-400' : cardBg
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5" />
                    <span>{allowLikes ? (isEn ? 'Likes On' : 'لایک فعال') : isEn ? 'Likes Off' : 'لایک بسته'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={togglingMeta !== null}
                    onClick={() => void handleToggleLiveMeta('reactions')}
                    className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      allowReactions ? 'border-amber-500/40 bg-amber-500/15 text-amber-400' : cardBg
                    }`}
                  >
                    <Smile className="w-3.5 h-3.5" />
                    <span>{allowReactions ? (isEn ? 'Emoji On' : 'واکنش فعال') : isEn ? 'Emoji Off' : 'واکنش بسته'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={togglingMeta !== null}
                    onClick={() => void handleToggleLiveMeta('guests')}
                    className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer col-span-2 sm:col-span-1 ${
                      allowGuestRequests ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400' : cardBg
                    }`}
                  >
                    {allowGuestRequests ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    <span>{allowGuestRequests ? (isEn ? 'Mic Req On' : 'میکروفون فعال') : isEn ? 'Mic Req Off' : 'میکروفون بسته'}</span>
                  </button>
                </div>
                {/* Live Studio Soundboard (mixed directly into broadcast & recording) */}
                <PodcastSoundboardPanel
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  isLive={true}
                  expanded={soundboardExpanded}
                  onToggleExpand={() => setSoundboardExpanded((v) => !v)}
                  tracks={soundboardTracks}
                  snapshot={soundboardSnapshot}
                  options={soundboardOptions}
                  uploadingKind={uploadingSoundKind}
                  uploadError={soundUploadError}
                  onUpdateOptions={handleUpdateSoundboardOptions}
                  onToggleMusic={(id) => void handleToggleSoundboardMusic(id)}
                  onTriggerSfx={(id) => void handleTriggerSoundboardSfx(id)}
                  onStopAll={handleStopAllSoundboard}
                  onUploadCustom={(f, k) => void handleUploadCustomSound(f, k)}
                  onRemoveCustom={handleRemoveCustomSound}
                />
              </div>

              {/* Right column: Co-Hosts / Guest Mic + Live Chat */}
              <div className="lg:col-span-5 space-y-3">
                <PodcastCoHostsPanel
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  cohosts={cohosts}
                  listeners={roomListeners}
                  guestGains={guestGains}
                  onApprove={handleApproveGuest}
                  onDecline={handleDeclineGuest}
                  onInvite={handleInviteListener}
                  onToggleMute={handleToggleGuestMute}
                  onRemove={handleRemoveGuest}
                  onChangeGain={handleChangeGuestGain}
                  allowGuestRequests={allowGuestRequests}
                  onToggleAllowGuestRequests={() => void handleToggleLiveMeta('guests')}
                  togglingGuestRequests={togglingMeta === 'guests'}
                />

                <PodcastLivePollsPanel
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  polls={polls}
                  isLive={true}
                  pollError={pollError}
                  onClearError={() => setPollError(null)}
                  onCreatePoll={handleCreatePoll}
                  onClosePoll={handleClosePoll}
                  onDeletePoll={handleDeletePoll}
                />

                {/* Live Chat Panel */}
                <div className={`rounded-2xl border flex flex-col h-[340px] lg:h-[360px] overflow-hidden ${cardBg}`}>
                <div className={`px-3.5 py-2.5 border-b flex items-center justify-between text-xs font-bold ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}>
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-violet-500" />
                    <span>{isEn ? 'Listeners Chat' : 'گفت‌وگوی زنده شنوندگان'}</span>
                  </span>
                  <span className={`tabular-nums ${mutedText}`}>{chatMessages.length}</span>
                </div>
                <div ref={chatListRef} className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-2 text-xs">
                  {chatMessages.length === 0 ? (
                    <div className={`h-full flex items-center justify-center text-center ${mutedText}`}>
                      {isEn ? 'Waiting for listener messages...' : 'هنوز پیامی از شنوندگان ارسال نشده است.'}
                    </div>
                  ) : (
                    chatMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`p-2 rounded-xl ${
                          m.isHost
                            ? isLightMode
                              ? 'bg-violet-50 border border-violet-200'
                              : 'bg-violet-500/15 border border-violet-500/25'
                            : isLightMode
                            ? 'bg-white border border-slate-200/80'
                            : 'bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className={`font-bold ${m.isHost ? 'text-violet-500' : ''}`}>
                            {m.senderName}
                            {m.isHost && (
                              <span className="ms-1.5 px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px]">
                                {isEn ? 'Host' : 'میزبان'}
                              </span>
                            )}
                          </span>
                          {m.ipAddress && (
                            <span className={`text-[10px] font-mono ${mutedText}`} dir="ltr">
                              {m.ipAddress}
                            </span>
                          )}
                        </div>
                        <p className="leading-relaxed break-words">{m.text}</p>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={handleSendChat}
                  className={`p-2.5 border-t flex items-center gap-2 ${isLightMode ? 'border-slate-200' : 'border-white/10'}`}
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    disabled={!allowChat}
                    maxLength={500}
                    placeholder={allowChat ? (isEn ? 'Message listeners...' : 'پیام به شنوندگان...') : isEn ? 'Chat disabled' : 'چت غیرفعال است'}
                    className={`flex-1 h-9 px-3 rounded-xl border text-xs focus:outline-none disabled:opacity-50 ${inputCls}`}
                  />
                  <button
                    type="submit"
                    disabled={!allowChat || !chatInput.trim()}
                    className="w-9 h-9 rounded-xl bg-violet-600 hover:bg-violet-500 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left Column: Audio Replay Showcase Stage */}
              <div className="lg:col-span-7 flex flex-col">
                {localRecordingUrl ? (
                  <div className="podcast-stage-ui relative flex-1 rounded-3xl overflow-hidden border border-violet-500/30 shadow-2xl shadow-violet-950/20 bg-[#0d0a1a] min-h-[380px] flex flex-col">
                    <PodcastAudioReplayPlayer
                      streamId={activeStream?.id || 'local'}
                      src={localRecordingUrl}
                      title={activeStream?.title || (isEn ? 'Live Podcast Recording' : 'ضبط پخش زنده پادکست')}
                      subtitle={`${activeStream?.categoryName || ''}${activeStream?.categoryName ? ' · ' : ''}${isEn ? 'Studio Recording' : 'ضبط استودیویی'}`}
                      coverUrl={activeStream?.previewImageDataUrl || coverDataUrl}
                      fallbackDurationSeconds={activeStream?.durationSeconds || elapsedSeconds}
                      isEn={isEn}
                    />
                  </div>
                ) : (
                  <div className="podcast-stage-ui relative flex-1 rounded-3xl overflow-hidden border border-violet-500/30 bg-gradient-to-br from-[#23144a] via-[#131026] to-[#080a12] p-8 flex flex-col items-center justify-center text-center text-white min-h-[360px] shadow-2xl shadow-violet-950/20">
                    {(activeStream?.previewImageDataUrl || coverDataUrl) && (
                      <img
                        src={activeStream?.previewImageDataUrl || coverDataUrl || ''}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-20 -end-20 w-64 h-64 rounded-full bg-violet-500/20 blur-3xl"
                    />
                    <div className="relative z-10 flex flex-col items-center gap-4 max-w-sm">
                      <div className="relative w-28 h-28 rounded-full border-2 border-violet-300/50 bg-violet-600/25 flex items-center justify-center overflow-hidden shadow-2xl">
                        {activeStream?.previewImageDataUrl || coverDataUrl ? (
                          <img
                            src={activeStream?.previewImageDataUrl || coverDataUrl || ''}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Headphones className="w-11 h-11 text-violet-200" />
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] font-bold text-white backdrop-blur-sm">
                          <Check className="w-3 h-3 text-emerald-300" />
                          <span className="text-white">
                            {activeStream?.hasRecording
                              ? isEn ? 'Saved on Server' : 'ذخیره‌شده روی سرور'
                              : isEn ? 'Broadcast Complete' : 'پخش به پایان رسید'}
                          </span>
                        </span>
                        <h3 className="text-lg font-extrabold text-white line-clamp-2 pt-1">
                          {activeStream?.title || (isEn ? 'Live Podcast Session' : 'پخش زنده پادکست')}
                        </h3>
                        {activeStream?.categoryName && (
                          <p className="text-xs text-violet-200/85">{activeStream.categoryName}</p>
                        )}
                      </div>
                      {!activeStream?.hasRecording && (
                        <p className="text-[11px] text-white/65 leading-relaxed">
                          {isEn
                            ? 'No audio recording was captured for this session.'
                            : 'فایل صوتی برای این نشست ضبط نشده است.'}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Broadcast Summary, Stats & Actions */}
              <div className="lg:col-span-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  {/* Wrap-up Title Block */}
                  <div
                    className={`rounded-2xl border p-4 flex items-start gap-3 ${
                      isLightMode
                        ? 'bg-emerald-50/70 border-emerald-200/90'
                        : 'bg-emerald-500/[0.07] border-emerald-500/25'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/25">
                      <Check className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <h3 className={`text-sm font-extrabold ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                        {isEn ? 'Live Podcast Ended Successfully' : 'پخش زنده پادکست با موفقیت پایان یافت'}
                      </h3>
                      <p className={`text-xs truncate ${isLightMode ? 'text-slate-600' : 'text-zinc-300'}`}>
                        {activeStream?.title || (isEn ? 'Podcast Broadcast' : 'برنامه پادکست')}
                      </p>
                      {activeStream?.categoryName && (
                        <p className={`text-[11px] ${isLightMode ? 'text-emerald-700' : 'text-emerald-300/90'}`}>
                          {activeStream.categoryName}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* KPI Metrics Grid */}
                  <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                    <div className={`rounded-2xl border p-3.5 flex items-center gap-3 ${cardBg}`}>
                      <span className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-500 flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black leading-tight">
                          {formatLiveDuration(activeStream?.durationSeconds || elapsedSeconds)}
                        </div>
                        <div className={`text-[10px] font-medium ${mutedText}`}>
                          {isEn ? 'Duration' : 'مدت پخش'}
                        </div>
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-3.5 flex items-center gap-3 ${cardBg}`}>
                      <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black leading-tight">{peakViewers}</div>
                        <div className={`text-[10px] font-medium ${mutedText}`}>
                          {isEn ? 'Peak Listeners' : 'اوج شنونده'}
                        </div>
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-3.5 flex items-center gap-3 ${cardBg}`}>
                      <span className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                        <Heart className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black leading-tight">{likesCount}</div>
                        <div className={`text-[10px] font-medium ${mutedText}`}>
                          {isEn ? 'Likes' : 'تعداد لایک'}
                        </div>
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-3.5 flex items-center gap-3 ${cardBg}`}>
                      <span className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                        <MessageSquare className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black leading-tight">{chatMessages.length}</div>
                        <div className={`text-[10px] font-medium ${mutedText}`}>
                          {isEn ? 'Messages' : 'پیام چت'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Publish Card */}
                  {activeStream?.id && activeStream?.hasRecording && (
                    <div
                      className={`rounded-2xl border p-4 space-y-3 ${
                        publishedEpisodeId
                          ? isLightMode
                            ? 'bg-emerald-50 border-emerald-200'
                            : 'bg-emerald-500/10 border-emerald-500/30'
                          : isLightMode
                          ? 'bg-violet-50/70 border-violet-200'
                          : 'bg-violet-500/[0.08] border-violet-500/25'
                      }`}
                    >
                      {publishError && (
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-500 text-[11px] px-3 py-2 flex items-center gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{publishError}</span>
                        </div>
                      )}

                      {publishedEpisodeId ? (
                        <div className="flex items-start gap-2.5">
                          <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                            <Check className="w-4 h-4" />
                          </span>
                          <div className="space-y-0.5">
                            <div className={`text-xs font-extrabold ${isLightMode ? 'text-emerald-800' : 'text-emerald-300'}`}>
                              {isEn ? 'Published to Podcast Channel' : 'در کانال پادکست منتشر شد'}
                            </div>
                            <p className={`text-[11px] leading-relaxed ${isLightMode ? 'text-emerald-700' : 'text-emerald-200/80'}`}>
                              {isEn
                                ? 'Converted to MP3 with your cover, title, and description.'
                                : 'به صورت اپیزود MP3 همراه با کاور، عنوان و توضیحات ثبت شد.'}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="space-y-0.5">
                            <div className={`text-xs font-extrabold ${isLightMode ? 'text-violet-950' : 'text-white'}`}>
                              {isEn ? 'Publish to Podcast Archive' : 'انتشار فوری در آرشیو پادکست'}
                            </div>
                            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
                              {isEn
                                ? 'Convert this recording to MP3 and publish with its cover & description in one click.'
                                : 'فایل ضبط‌شده را با یک کلیک به MP3 تبدیل کرده و همراه کاور و توضیحات در همان کانال منتشر کنید.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handlePublishToPodcasts()}
                            disabled={publishingBusy}
                            className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-60 text-white text-xs font-bold shadow-lg shadow-violet-600/25 transition cursor-pointer"
                          >
                            {publishingBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <UploadCloud className="w-4 h-4" />
                            )}
                            <span>
                              {publishingBusy
                                ? isEn ? 'Converting & Publishing...' : 'در حال تبدیل و انتشار...'
                                : isEn ? 'Publish as Podcast Episode' : 'انتشار به عنوان اپیزود پادکست'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Download Section */}
                  {(localRecordingUrl || (activeStream?.id && activeStream?.hasRecording)) && (
                    <div className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
                      <div className={`text-[11px] font-bold flex items-center gap-1.5 ${mutedText}`}>
                        <Download className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Download Audio Recording' : 'دانلود فایل صوتی'}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeStream?.id && activeStream?.hasRecording && (
                          <AudioDownloadFormatMenu
                            streamId={activeStream.id}
                            isEn={isEn}
                            isLightMode={isLightMode}
                            recordingMime={activeStream.recordingMime}
                          />
                        )}
                        {localRecordingUrl && (
                          <a
                            href={localRecordingUrl}
                            download={`podcast-live-${activeStream?.id || 'recording'}.${recordingExt}`}
                            className={`flex-1 min-w-[140px] h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-[11px] font-bold transition ${
                              isLightMode
                                ? 'bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-600 hover:text-white hover:border-emerald-600'
                                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-600 hover:text-white'
                            }`}
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isEn
                                ? `Original (${recordingExt.toUpperCase()})`
                                : `فایل اصلی (${recordingExt.toUpperCase()})`}
                            </span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {polls.length > 0 && (
                    <PodcastLivePollsPanel
                      isLightMode={isLightMode}
                      isEn={isEn}
                      isRtl={isRtl}
                      polls={polls}
                      isLive={false}
                      onCreatePoll={() => {}}
                      onClosePoll={() => {}}
                      onDeletePoll={() => {}}
                    />
                  )}
                </div>

                {/* Footer Close Action */}
                <button
                  type="button"
                  onClick={onClose}
                  className={`w-full h-11 rounded-2xl border text-xs font-extrabold transition cursor-pointer ${
                    isLightMode
                      ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                      : 'bg-white/10 hover:bg-white/15 border-white/15 text-white'
                  }`}
                >
                  {isEn ? 'Close Studio' : 'بستن استودیو'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
