import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Radio,
  Users,
  Heart,
  Share2,
  Check,
  MessageSquare,
  Send,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RefreshCw,
  Loader2,
  WifiOff,
  Clock,
  Eye,
  Download,
  User,
  Globe,
  Headphones,
  Mic,
  MicOff,
  Hand,
  UserMinus,
  ShieldCheck,
  Bell,
  BellRing,
  CalendarClock,
} from 'lucide-react';
import {
  buildLiveReplayUrl,
  buildLiveShareUrl,
  CoHostDto,
  DEFAULT_LIVE_REACTIONS,
  fetchLiveStreamDetail,
  formatLiveDuration,
  getLiveWsUrl,
  getOrCreatePollVoterId,
  likeLiveStreamApi,
  LiveChatMessageDto,
  LivePollDto,
  LiveStreamDto,
  WS_BIN_FRAME_JPEG,
  WS_BIN_MSE_CHUNK,
  WS_BIN_MSE_INIT,
} from '../../services/liveApi';
import { getAuthToken } from '../../services/httpAuth';
import {
  formatLiveCountdown,
  formatScheduledDateTime,
  getStoredLiveReminderIds,
  toggleLiveReminderWithWebPush,
} from '../../utils/liveReminders';
import { FloatingReactionItem, FloatingReactionsOverlay } from './LiveReactions';
import {
  AudioDownloadFormatMenu,
  CircularPodcastVisualizer,
  LiveAudioReplayHandle,
  LiveAudioReplaySnapshot,
  PodcastAudioReplayPlayer,
} from '../podcasts/PodcastAudioVisuals';
import { ListenerLivePollCard } from '../podcasts/ListenerLivePollCard';
import { useScrollLock } from '../../utils/useScrollLock';

export interface LiveAudioPlaybackSnapshot {
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  isLive: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  currentTime: number;
  duration: number;
  viewerCount: number;
}

export interface LiveAudioControlHandle {
  togglePlay: () => void;
  toggleMute: () => void;
  skipBy: (deltaSeconds: number) => void;
}

interface LiveStreamViewerModalProps {
  streamId: string;
  initialStream?: LiveStreamDto | null;
  isAuthenticated: boolean;
  isRtl: boolean;
  isEn: boolean;
  isLightMode: boolean;
  fullPage?: boolean;
  minimized?: boolean;
  onMinimize?: () => void;
  onClose: () => void;
  onAudioSnapshotChange?: (snap: LiveAudioPlaybackSnapshot) => void;
  onAudioLevelsChange?: (levels: number[] | null) => void;
  controlRef?: React.MutableRefObject<LiveAudioControlHandle | null>;
}

type PlaybackTransport = 'connecting' | 'webrtc' | 'mse' | 'frames';

function getOrCreateViewerId(): string {
  try {
    const key = 'vg_live_viewer_id';
    const existing = sessionStorage.getItem(key);
    if (existing && /^[A-Za-z0-9_-]{6,64}$/.test(existing)) return existing;
    const created = `v-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `v-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const mimeMatch = header.match(/^data:(image\/(?:jpeg|webp|png));base64$/i);
    if (!mimeMatch) return null;
    const bytes = base64ToUint8Array(dataUrl.slice(commaIdx + 1));
    return new Blob([bytes as unknown as BlobPart], { type: mimeMatch[1] });
  } catch {
    return null;
  }
}

export const LiveStreamViewerModal: React.FC<LiveStreamViewerModalProps> = ({
  streamId,
  initialStream = null,
  isAuthenticated,
  isRtl,
  isEn,
  isLightMode,
  fullPage = false,
  minimized = false,
  onMinimize,
  onClose,
  onAudioSnapshotChange,
  onAudioLevelsChange,
  controlRef,
}) => {
  const [stream, setStream] = useState<LiveStreamDto | null>(initialStream);
  const [replaySnap, setReplaySnap] = useState<LiveAudioReplaySnapshot>({
    isPlaying: false,
    isMuted: false,
    currentTime: 0,
    duration: initialStream?.durationSeconds || 0,
  });
  const replayControlRef = useRef<LiveAudioReplayHandle | null>(null);
  const [loading, setLoading] = useState(!initialStream);
  const [error, setError] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<LiveChatMessageDto[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [guestName, setGuestName] = useState(() => {
    try {
      return localStorage.getItem('vg_live_guest_name') || '';
    } catch {
      return '';
    }
  });
  const [viewerCount, setViewerCount] = useState(initialStream?.viewerCount || 0);
  const [likesCount, setLikesCount] = useState(initialStream?.likesCount || 0);
  const [broadcasterOnline, setBroadcasterOnline] = useState(initialStream?.broadcasterOnline ?? true);
  const [transport, setTransport] = useState<PlaybackTransport>('connecting');
  const [hasLiveFrame, setHasLiveFrame] = useState(Boolean(initialStream?.previewImageDataUrl));
  const [muted, setMuted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [likeCooldown, setLikeCooldown] = useState(false);
  const [reactionCooldown, setReactionCooldown] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReactionItem[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(initialStream?.durationSeconds || 0);
  const [viewerIp, setViewerIp] = useState('');

  // Podcast Co-Host / Guest Mic state
  const [cohosts, setCohosts] = useState<CoHostDto[]>([]);
  const [myViewerId, setMyViewerId] = useState<string>(() => getOrCreateViewerId());
  const [guestBusy, setGuestBusy] = useState(false);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  const [guestSelfMuted, setGuestSelfMuted] = useState(false);
  const [hostMutedNotice, setHostMutedNotice] = useState(false);
  const [invitedByHostName, setInvitedByHostName] = useState<string | null>(null);

  // Podcast Live Polls state
  const [polls, setPolls] = useState<LivePollDto[]>([]);
  const [votingOptionKey, setVotingOptionKey] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const pollVoterIdRef = useRef<string>(getOrCreatePollVoterId());

  // Scheduled live waiting room state
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [reminded, setReminded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? getStoredLiveReminderIds().includes(streamId) : false
  );
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderMsg, setReminderMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [remindersCountOverride, setRemindersCountOverride] = useState<number | null>(null);

  const webrtcVideoRef = useRef<HTMLVideoElement | null>(null);
  const mseVideoRef = useRef<HTMLVideoElement | null>(null);
  const replayVideoRef = useRef<HTMLVideoElement | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([]);
  const useRelayOnlyRef = useRef(false);
  const lastFrameDataRef = useRef<string | null>(initialStream?.previewImageDataUrl || null);
  const frameDrawingRef = useRef(false);
  const hasLiveFrameRef = useRef(Boolean(initialStream?.previewImageDataUrl));
  const streamEndedRef = useRef(initialStream?.status === 'ended');
  const streamStatusRef = useRef<LiveStreamDto['status'] | null>(initialStream?.status || null);
  const streamKindRef = useRef<'video' | 'podcast'>(initialStream?.streamKind === 'podcast' ? 'podcast' : 'video');
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const viewerIdRef = useRef<string>(myViewerId);
  const guestMicStreamRef = useRef<MediaStream | null>(null);
  const guestPcRef = useRef<RTCPeerConnection | null>(null);
  const guestPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const guestSelfMutedRef = useRef(false);
  guestSelfMutedRef.current = guestSelfMuted;
  const hostMutedRef = useRef(false);
  hostMutedRef.current = hostMutedNotice;
  const transportRef = useRef<PlaybackTransport>('connecting');
  const relaySubscribedRef = useRef(false);
  const fallbackTimerRef = useRef<number | null>(null);
  const connectTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);

  // MSE state refs
  const mediaSourceRef = useRef<MediaSource | null>(null);
  const sourceBufferRef = useRef<SourceBuffer | null>(null);
  const mseQueueRef = useRef<Uint8Array[]>([]);
  const mseUrlRef = useRef<string | null>(null);
  const mseMimeRef = useRef<string | null>(null);
  const pendingInitBytesRef = useRef<Uint8Array | null>(null);
  const mseReadyRef = useRef(false);
  const mseBrokenRef = useRef(false);
  const mseStartedRef = useRef(false);
  const mseCatchUpRef = useRef(false);
  const mseStartTimerRef = useRef<number | null>(null);
  const mseResyncCountRef = useRef(0);
  const mseLastProgressAtRef = useRef(0);
  const mseLastTimeRef = useRef(-1);
  const fallbackRequestedRef = useRef(false);
  const connectStartedAtRef = useRef(0);
  const lastBinaryFrameAtRef = useRef(0);

  const setActiveTransport = useCallback((next: PlaybackTransport) => {
    transportRef.current = next;
    setTransport(next);
  }, []);

  const drawBlobToCanvas = useCallback(async (blob: Blob) => {
    if (frameDrawingRef.current) return;
    const canvas = frameCanvasRef.current;
    if (!canvas) return;

    frameDrawingRef.current = true;
    try {
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(blob);
        const target = frameCanvasRef.current;
        if (target) {
          if (target.width !== bitmap.width || target.height !== bitmap.height) {
            target.width = bitmap.width;
            target.height = bitmap.height;
          }
          const ctx = target.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0);
          }
          if (!hasLiveFrameRef.current) {
            hasLiveFrameRef.current = true;
            setHasLiveFrame(true);
          }
        }
        bitmap.close();
      } else {
        const url = URL.createObjectURL(blob);
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const target = frameCanvasRef.current;
            if (target) {
              if (target.width !== img.naturalWidth || target.height !== img.naturalHeight) {
                target.width = img.naturalWidth;
                target.height = img.naturalHeight;
              }
              const ctx = target.getContext('2d', { alpha: false });
              if (ctx) ctx.drawImage(img, 0, 0);
              if (!hasLiveFrameRef.current) {
                hasLiveFrameRef.current = true;
                setHasLiveFrame(true);
              }
            }
            URL.revokeObjectURL(url);
            resolve();
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          img.src = url;
        });
      }
    } catch {
      // ignore corrupted frame
    } finally {
      frameDrawingRef.current = false;
    }
  }, []);

  const drawFrameToCanvas = useCallback(
    async (dataUrl: string) => {
      if (!dataUrl) return;
      lastFrameDataRef.current = dataUrl;
      const blob = dataUrlToBlob(dataUrl);
      if (!blob) return;
      await drawBlobToCanvas(blob);
    },
    [drawBlobToCanvas]
  );

  const requestFallbackMode = useCallback(
    (active: boolean) => {
      if (fallbackRequestedRef.current === active) return;
      fallbackRequestedRef.current = active;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'relay:fallback_state', streamId, active }));
        } catch {}
      }
      if (active && transportRef.current !== 'webrtc') {
        if (hasLiveFrameRef.current) {
          setActiveTransport('frames');
        }
      }
    },
    [setActiveTransport, streamId]
  );

  const teardownMse = useCallback(() => {
    const wasReady = mseReadyRef.current;
    mseReadyRef.current = false;
    mseStartedRef.current = false;
    mseCatchUpRef.current = false;
    mseLastTimeRef.current = -1;
    if (mseStartTimerRef.current !== null) {
      window.clearTimeout(mseStartTimerRef.current);
      mseStartTimerRef.current = null;
    }
    mseQueueRef.current = [];
    pendingInitBytesRef.current = null;
    sourceBufferRef.current = null;
    if (wasReady && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'relay:mse_state', streamId, active: false }));
      } catch {}
    }
    if (mediaSourceRef.current) {
      try {
        if (mediaSourceRef.current.readyState === 'open') {
          mediaSourceRef.current.endOfStream();
        }
      } catch {}
      mediaSourceRef.current = null;
    }
    if (mseVideoRef.current) {
      try {
        mseVideoRef.current.pause();
        mseVideoRef.current.removeAttribute('src');
        mseVideoRef.current.load();
      } catch {}
    }
    if (mseUrlRef.current) {
      try {
        URL.revokeObjectURL(mseUrlRef.current);
      } catch {}
      mseUrlRef.current = null;
    }
    mseMimeRef.current = null;
  }, [streamId]);

  const tryStartMsePlayback = useCallback(() => {
    const vid = mseVideoRef.current;
    if (!vid || transportRef.current === 'webrtc' || mseBrokenRef.current) return;
    if (!vid.paused && mseReadyRef.current) return;

    const markMseActive = () => {
      mseStartedRef.current = true;
      mseLastProgressAtRef.current = Date.now();
      mseResyncCountRef.current = 0;
      if (mseStartTimerRef.current !== null) {
        window.clearTimeout(mseStartTimerRef.current);
        mseStartTimerRef.current = null;
      }
      if (transportRef.current !== 'webrtc') {
        if (!mseReadyRef.current) {
          mseReadyRef.current = true;
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            try {
              wsRef.current.send(JSON.stringify({ type: 'relay:mse_state', streamId, active: true }));
            } catch {}
          }
        }
        if (fallbackRequestedRef.current) {
          requestFallbackMode(false);
        }
        setActiveTransport('mse');
      }
    };

    vid
      .play()
      .then(() => {
        setAutoplayBlocked(false);
        markMseActive();
      })
      .catch(() => {
        vid.muted = true;
        setMuted(true);
        vid
          .play()
          .then(() => {
            setAutoplayBlocked(true);
            markMseActive();
          })
          .catch(() => {});
      });
  }, [requestFallbackMode, setActiveTransport, streamId]);

  const updateMsePlaybackState = useCallback(() => {
    const sb = sourceBufferRef.current;
    const ms = mediaSourceRef.current;
    const vid = mseVideoRef.current;
    if (!sb || !ms || ms.readyState !== 'open' || sb.updating || !vid) return;
    if (!vid.buffered || vid.buffered.length === 0) return;

    const start = vid.buffered.start(0);
    const end = vid.buffered.end(vid.buffered.length - 1);
    const duration = end - start;

    if (!mseStartedRef.current) {
      // Build a small startup cushion so jitter never starves playback (snappier for audio-only live podcasts)
      const isAudioOnly = streamKindRef.current === 'podcast';
      const minCushion = isAudioOnly ? 0.75 : 1.6;
      const startFallbackMs = isAudioOnly ? 1400 : 3200;
      if (duration >= minCushion) {
        if (duration > 6.5) {
          try {
            vid.currentTime = Math.max(start, end - 3.0);
          } catch {}
        } else if (vid.currentTime < start || vid.currentTime > end) {
          try {
            vid.currentTime = start;
          } catch {}
        }
        tryStartMsePlayback();
      } else if (mseStartTimerRef.current === null) {
        mseStartTimerRef.current = window.setTimeout(() => {
          mseStartTimerRef.current = null;
          tryStartMsePlayback();
        }, startFallbackMs);
      }
      return;
    }

    // If currentTime drifted before trimmed start, snap safely inside buffered range
    if (vid.currentTime < start) {
      try {
        vid.currentTime = start;
      } catch {}
    }
    const behind = end - vid.currentTime;
    if (behind > 11.0) {
      try {
        vid.currentTime = Math.max(start, end - 2.5);
        mseCatchUpRef.current = false;
      } catch {}
    } else if (behind > 6.5) {
      mseCatchUpRef.current = true;
    } else if (behind < 3.0) {
      mseCatchUpRef.current = false;
    }
    // Use hysteresis and only mutate playbackRate when it actually changes to prevent audio/decoder stutter
    const targetRate = mseCatchUpRef.current ? 1.06 : 1.0;
    if (Math.abs(vid.playbackRate - targetRate) > 0.01) {
      vid.playbackRate = targetRate;
    }
    if (vid.paused) {
      tryStartMsePlayback();
    }
  }, [tryStartMsePlayback]);

  const flushMseQueue = useCallback(() => {
    const sb = sourceBufferRef.current;
    const ms = mediaSourceRef.current;
    if (!sb || !ms || ms.readyState !== 'open' || sb.updating) return;

    const vid = mseVideoRef.current;
    // Trim old buffered range before appending so SourceBuffer stays lean on long streams
    if (vid && vid.buffered && vid.buffered.length > 0) {
      const start = vid.buffered.start(0);
      const end = vid.buffered.end(vid.buffered.length - 1);
      if (end - start > 35) {
        try {
          sb.remove(start, Math.max(start, end - 14));
          return;
        } catch {}
      }
    }

    // Always evaluate playback startup & live-edge catch-up when SourceBuffer is idle
    updateMsePlaybackState();

    if (mseQueueRef.current.length === 0) {
      return;
    }

    const nextChunk = mseQueueRef.current.shift()!;
    try {
      sb.appendBuffer(nextChunk as unknown as BufferSource);
    } catch {
      if (mseResyncCountRef.current < 2 && wsRef.current?.readyState === WebSocket.OPEN) {
        mseResyncCountRef.current += 1;
        teardownMse();
        try {
          wsRef.current.send(JSON.stringify({ type: 'relay:resync', streamId }));
        } catch {}
        return;
      }
      mseBrokenRef.current = true;
      teardownMse();
      requestFallbackMode(true);
    }
  }, [requestFallbackMode, streamId, teardownMse, updateMsePlaybackState]);

  const initMseWithBytes = useCallback(
    (mime: string, initBytes: Uint8Array) => {
      if (mseBrokenRef.current || transportRef.current === 'webrtc') return;
      if (typeof MediaSource === 'undefined' || !MediaSource.isTypeSupported(mime)) {
        mseBrokenRef.current = true;
        requestFallbackMode(true);
        return;
      }

      // Do not tear down an active or opening MediaSource for the same MIME (preserves queued 0x02 chunks)
      if (mediaSourceRef.current && mseMimeRef.current === mime && mediaSourceRef.current.readyState !== 'closed') {
        return;
      }

      teardownMse();
      mseMimeRef.current = mime;

      const ms = new MediaSource();
      mediaSourceRef.current = ms;
      const objUrl = URL.createObjectURL(ms);
      mseUrlRef.current = objUrl;

      if (mseVideoRef.current) {
        mseVideoRef.current.src = objUrl;
      }

      ms.addEventListener('sourceopen', () => {
        if (mediaSourceRef.current !== ms) return;
        try {
          try {
            ms.duration = Infinity;
          } catch {}
          const sb = ms.addSourceBuffer(mime);
          sb.mode = 'sequence';
          sourceBufferRef.current = sb;
          sb.addEventListener('updateend', () => {
            flushMseQueue();
          });
          mseQueueRef.current.unshift(initBytes);
          flushMseQueue();
        } catch {
          mseBrokenRef.current = true;
          teardownMse();
          requestFallbackMode(true);
        }
      });
    },
    [flushMseQueue, requestFallbackMode, teardownMse]
  );

  const initMseWithHeader = useCallback(
    (mime: string, initB64: string) => {
      initMseWithBytes(mime, base64ToUint8Array(initB64));
    },
    [initMseWithBytes]
  );

  const subscribeRelay = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (relaySubscribedRef.current) return;
    relaySubscribedRef.current = true;
    ws.send(JSON.stringify({ type: 'relay:subscribe', streamId }));
  }, [streamId]);

  const unsubscribeRelay = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && relaySubscribedRef.current) {
      ws.send(JSON.stringify({ type: 'relay:unsubscribe', streamId }));
    }
    relaySubscribedRef.current = false;
    teardownMse();
  }, [streamId, teardownMse]);

  const closePc = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    pendingIceRef.current = [];
    remoteStreamRef.current = null;
    if (webrtcVideoRef.current) {
      webrtcVideoRef.current.srcObject = null;
    }
  }, []);

  const teardownGuestAudio = useCallback(() => {
    if (guestPcRef.current) {
      try {
        guestPcRef.current.onicecandidate = null;
        guestPcRef.current.onconnectionstatechange = null;
        guestPcRef.current.close();
      } catch {}
      guestPcRef.current = null;
    }
    guestPendingIceRef.current = [];
    if (guestMicStreamRef.current) {
      guestMicStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      guestMicStreamRef.current = null;
    }
    setGuestSelfMuted(false);
    setHostMutedNotice(false);
    setGuestBusy(false);
    setInvitedByHostName(null);
  }, []);

  const startGuestWebRtc = useCallback(async () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    setGuestBusy(true);
    setGuestError(null);
    setGuestNotice(null);
    setInvitedByHostName(null);

    teardownGuestAudio();
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          isEn
            ? 'Microphone access requires HTTPS or a supported browser.'
            : 'دسترسی به میکروفون نیازمند HTTPS یا مرورگر سازگار است.'
        );
      }
      const ms = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      guestMicStreamRef.current = ms;
      const servers =
        iceServersRef.current && iceServersRef.current.length > 0
          ? iceServersRef.current
          : [{ urls: 'stun:stun.l.google.com:19302' }];
      const pc = new RTCPeerConnection({ iceServers: servers });
      guestPcRef.current = pc;

      ms.getAudioTracks().forEach((track) => {
        track.enabled = true;
        pc.addTrack(track, ms);
      });

      pc.onicecandidate = (ev) => {
        const sock = wsRef.current;
        if (ev.candidate && sock && sock.readyState === WebSocket.OPEN) {
          try {
            sock.send(
              JSON.stringify({
                type: 'guest:webrtc:ice',
                streamId,
                candidate: ev.candidate.toJSON(),
              })
            );
          } catch {}
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          teardownGuestAudio();
          setGuestError(
            isEn
              ? 'Guest audio connection was lost.'
              : 'اتصال صوتی مهمان قطع شد.'
          );
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'guest:webrtc:offer',
            streamId,
            sdp: offer,
          })
        );
      }
      setGuestBusy(false);
    } catch (err: any) {
      teardownGuestAudio();
      try {
        wsRef.current?.send(JSON.stringify({ type: 'guest:leave', streamId }));
      } catch {}
      setGuestError(
        err?.name === 'NotAllowedError'
          ? isEn
            ? 'Microphone permission denied. Please allow access to join on air.'
            : 'مجوز میکروفون داده نشد. برای صحبت کردن روی خط، دسترسی میکروفون را فعال کنید.'
          : err?.message ||
            (isEn ? 'Could not start guest microphone.' : 'راه‌اندازی میکروفون مهمان ناموفق بود.')
      );
    }
  }, [isEn, streamId, teardownGuestAudio]);

  const setupPeerConnection = useCallback(() => {
    closePc();
    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
    pcRef.current = pc;

    pc.ontrack = (ev) => {
      let incoming = ev.streams && ev.streams[0];
      if (!incoming) {
        if (!remoteStreamRef.current) remoteStreamRef.current = new MediaStream();
        remoteStreamRef.current.addTrack(ev.track);
        incoming = remoteStreamRef.current;
      }
      const vid = webrtcVideoRef.current;
      if (vid && incoming) {
        if (vid.srcObject !== incoming) {
          vid.srcObject = incoming;
        }
        vid
          .play()
          .then(() => {
            if (fallbackTimerRef.current !== null) {
              window.clearTimeout(fallbackTimerRef.current);
              fallbackTimerRef.current = null;
            }
            setActiveTransport('webrtc');
            setAutoplayBlocked(false);
            unsubscribeRelay();
          })
          .catch(() => {
            // Autoplay with audio may be blocked by mobile browsers — try muted so live picture plays immediately
            vid.muted = true;
            setMuted(true);
            vid
              .play()
              .then(() => {
                if (fallbackTimerRef.current !== null) {
                  window.clearTimeout(fallbackTimerRef.current);
                  fallbackTimerRef.current = null;
                }
                setActiveTransport('webrtc');
                setAutoplayBlocked(true);
                unsubscribeRelay();
              })
              .catch(() => {});
          });
      }
    };

    pc.onicecandidate = (ev) => {
      const ws = wsRef.current;
      if (ev.candidate && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'webrtc:ice',
            streamId,
            candidate: ev.candidate.toJSON(),
          })
        );
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        if (fallbackTimerRef.current !== null) {
          window.clearTimeout(fallbackTimerRef.current);
          fallbackTimerRef.current = null;
        }
      } else if (
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed'
      ) {
        if (transportRef.current === 'webrtc') {
          setActiveTransport(mseReadyRef.current ? 'mse' : hasLiveFrameRef.current ? 'frames' : 'connecting');
        }
        closePc();
        subscribeRelay();
      } else if (pc.connectionState === 'disconnected') {
        if (transportRef.current === 'webrtc') {
          setActiveTransport(mseReadyRef.current ? 'mse' : hasLiveFrameRef.current ? 'frames' : 'connecting');
        }
        subscribeRelay();
      }
    };

    return pc;
  }, [closePc, setActiveTransport, streamId, subscribeRelay, unsubscribeRelay]);

  const requestReconnect = useCallback(() => {
    mseBrokenRef.current = false;
    mseResyncCountRef.current = 0;
    fallbackRequestedRef.current = false;
    lastBinaryFrameAtRef.current = 0;
    connectStartedAtRef.current = Date.now();
    mseLastProgressAtRef.current = Date.now();
    teardownMse();
    relaySubscribedRef.current = false;
    setActiveTransport('connecting');
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      closePc();
      subscribeRelay();
    }
  }, [closePc, setActiveTransport, subscribeRelay, teardownMse]);

  useEffect(() => {
    let active = true;
    mseBrokenRef.current = false;
    mseResyncCountRef.current = 0;
    fallbackRequestedRef.current = false;
    lastBinaryFrameAtRef.current = 0;
    connectStartedAtRef.current = Date.now();
    mseLastProgressAtRef.current = Date.now();
    relaySubscribedRef.current = false;
    reconnectAttemptRef.current = 0;

    if (lastFrameDataRef.current) {
      void drawFrameToCanvas(lastFrameDataRef.current);
    }

    const openSocket = () => {
      if (!active || streamEndedRef.current) return;
      const ws = new WebSocket(getLiveWsUrl());
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) {
          try {
            ws.close();
          } catch {}
          return;
        }
        reconnectAttemptRef.current = 0;
        relaySubscribedRef.current = false;
        ws.send(
          JSON.stringify({
            type: 'viewer:join',
            streamId,
            viewerId: viewerIdRef.current,
            voterId: pollVoterIdRef.current,
            displayName: guestName.trim() || undefined,
            token: getAuthToken(),
          })
        );
      };

      ws.onmessage = async (ev) => {
        // ---- Fast Binary Media Frame Path (zero base64/JSON overhead) ----
        if (ev.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(ev.data);
          if (bytes.byteLength < 2) return;
          const kind = bytes[0];
          const payload = bytes.subarray(1);
          if (kind === WS_BIN_FRAME_JPEG) {
            if (transportRef.current !== 'webrtc' && transportRef.current !== 'mse') {
              lastBinaryFrameAtRef.current = Date.now();
              void drawBlobToCanvas(new Blob([payload], { type: 'image/jpeg' }));
              if (transportRef.current === 'connecting') {
                setActiveTransport('frames');
              }
            }
            return;
          }
          if (kind === WS_BIN_MSE_INIT) {
            if (transportRef.current !== 'webrtc') {
              const initCopy = payload.slice();
              if (mseMimeRef.current) {
                initMseWithBytes(mseMimeRef.current, initCopy);
              } else {
                // Hold init packet if it arrived ahead of live:media_mime
                pendingInitBytesRef.current = initCopy;
              }
            }
            return;
          }
          if (kind === WS_BIN_MSE_CHUNK) {
            if (transportRef.current !== 'webrtc' && !mseBrokenRef.current) {
              if (mseQueueRef.current.length >= 80) {
                // Request a clean GOP resync instead of silently corrupting WebM stream
                if (ws.readyState === WebSocket.OPEN) {
                  mseQueueRef.current = [];
                  teardownMse();
                  try {
                    ws.send(JSON.stringify({ type: 'relay:resync', streamId }));
                  } catch {}
                }
                return;
              }
              mseQueueRef.current.push(payload.slice());
              flushMseQueue();
            }
            return;
          }
          return;
        }

        let msg: any;
        try {
          msg = JSON.parse(String(ev.data || '{}'));
        } catch {
          return;
        }

        if (msg.type === 'error') {
          setError(msg.message || (isEn ? 'Stream error' : 'خطا در پخش زنده'));
          return;
        }
        if (msg.type === 'room:state' && msg.stream) {
          setStream(msg.stream);
          streamEndedRef.current = msg.stream.status === 'ended';
          streamStatusRef.current = msg.stream.status;
          streamKindRef.current = msg.stream.streamKind === 'podcast' ? 'podcast' : 'video';
          setViewerCount(msg.stream.viewerCount);
          setLikesCount(msg.stream.likesCount);
          setBroadcasterOnline(msg.stream.broadcasterOnline);
          if (typeof msg.viewerId === 'string' && msg.viewerId.trim()) {
            viewerIdRef.current = msg.viewerId.trim();
            setMyViewerId(msg.viewerId.trim());
          }
          if (Array.isArray(msg.cohosts)) {
            setCohosts(msg.cohosts);
          }
          if (Array.isArray(msg.polls)) {
            setPolls(msg.polls);
          }
          if (msg.stream.previewImageDataUrl && !hasLiveFrameRef.current) {
            void drawFrameToCanvas(msg.stream.previewImageDataUrl);
          }
          if (Array.isArray(msg.chatMessages)) {
            setChatMessages(msg.chatMessages);
          }
          if (typeof msg.viewerIp === 'string' && msg.viewerIp.trim()) {
            setViewerIp(msg.viewerIp.trim());
          }
          // Subscribe strictly after server confirms viewer:join completed so audio/video starts on first open
          if (msg.stream.status === 'live') {
            relaySubscribedRef.current = false;
            subscribeRelay();
          }
          return;
        }
        if (msg.type === 'cohosts:state' && Array.isArray(msg.cohosts)) {
          const list: CoHostDto[] = msg.cohosts;
          setCohosts(list);
          const mine = list.find((c) => c.viewerId === viewerIdRef.current);
          if (!mine || mine.status !== 'on_air') {
            if (guestPcRef.current || guestMicStreamRef.current) {
              teardownGuestAudio();
            }
          }
          if (!mine || mine.status !== 'invited') {
            setInvitedByHostName(null);
          }
          if (mine && mine.status === 'on_air') {
            const mutedByHost = Boolean(mine.mutedByHost);
            setHostMutedNotice(mutedByHost);
            if (guestMicStreamRef.current) {
              guestMicStreamRef.current.getAudioTracks().forEach((t) => {
                t.enabled = !mutedByHost && !guestSelfMutedRef.current;
              });
            }
          }
          return;
        }
        if (msg.type === 'guest:invited') {
          setGuestError(null);
          setGuestNotice(null);
          setInvitedByHostName(
            typeof msg.hostName === 'string' && msg.hostName.trim()
              ? msg.hostName.trim()
              : isEn ? 'the host' : 'میزبان'
          );
          return;
        }
        if (msg.type === 'guest:approved') {
          void startGuestWebRtc();
          return;
        }
        if (msg.type === 'guest:webrtc:answer' && msg.sdp) {
          const pc = guestPcRef.current;
          if (pc) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const queued = guestPendingIceRef.current.splice(0, guestPendingIceRef.current.length);
              for (const cand of queued) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch {}
              }
            } catch {}
          }
          return;
        }
        if (msg.type === 'guest:webrtc:ice' && msg.candidate) {
          const pc = guestPcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {}
          } else if (guestPendingIceRef.current.length < 40) {
            guestPendingIceRef.current.push(msg.candidate);
          }
          return;
        }
        if (msg.type === 'guest:host_mute') {
          const mutedByHost = Boolean(msg.muted);
          setHostMutedNotice(mutedByHost);
          if (guestMicStreamRef.current) {
            guestMicStreamRef.current.getAudioTracks().forEach((t) => {
              t.enabled = !mutedByHost && !guestSelfMutedRef.current;
            });
          }
          setGuestNotice(
            mutedByHost
              ? isEn
                ? 'Your microphone was muted by the host.'
                : 'میکروفون شما توسط میزبان قطع شد.'
              : isEn
              ? 'Your microphone was unmuted by the host.'
              : 'میکروفون شما توسط میزبان وصل شد.'
          );
          return;
        }
        if (msg.type === 'guest:declined') {
          teardownGuestAudio();
          setGuestNotice(
            isEn ? 'Your request to speak was declined.' : 'درخواست شما برای صحبت توسط میزبان پذیرفته نشد.'
          );
          return;
        }
        if (msg.type === 'guest:removed') {
          teardownGuestAudio();
          setGuestNotice(
            isEn ? 'You were removed from the stage by the host.' : 'شما توسط میزبان از روی خط برداشته شدید.'
          );
          return;
        }
        if (msg.type === 'guest:error' && msg.message) {
          teardownGuestAudio();
          const raw = String(msg.message);
          if (isEn) {
            if (raw.includes('غیرفعال')) {
              setGuestError('Guest mic requests have been disabled by the host.');
            } else if (raw.includes('ظرفیت')) {
              setGuestError('Maximum number of concurrent guests reached.');
            } else {
              setGuestError('Guest microphone action could not be completed.');
            }
          } else {
            setGuestError(raw);
          }
          return;
        }
        if (msg.type === 'broadcaster:ready') {
          setBroadcasterOnline(true);
          // Connect directly to smooth server-buffered stream
          relaySubscribedRef.current = false;
          subscribeRelay();
          return;
        }
        if (msg.type === 'broadcaster:offline') {
          setBroadcasterOnline(false);
          closePc();
          teardownMse();
          setActiveTransport('connecting');
          return;
        }
        if (msg.type === 'webrtc:offer' && msg.sdp && !useRelayOnlyRef.current) {
          const pc = setupPeerConnection();
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const queued = pendingIceRef.current.splice(0, pendingIceRef.current.length);
            for (const cand of queued) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(cand));
              } catch {}
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            ws.send(
              JSON.stringify({
                type: 'webrtc:answer',
                streamId,
                sdp: answer,
              })
            );
          } catch {}
          return;
        }
        if (msg.type === 'webrtc:ice' && msg.candidate && !useRelayOnlyRef.current) {
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {}
          } else if (pendingIceRef.current.length < 40) {
            pendingIceRef.current.push(msg.candidate);
          }
          return;
        }
        if (msg.type === 'live:resync') {
          mseBrokenRef.current = false;
          teardownMse();
          return;
        }
        if (msg.type === 'live:media_mime' && msg.mime) {
          const nextMime = String(msg.mime);
          mseMimeRef.current = nextMime;
          if (pendingInitBytesRef.current && transportRef.current !== 'webrtc') {
            const held = pendingInitBytesRef.current;
            pendingInitBytesRef.current = null;
            initMseWithBytes(nextMime, held);
          }
          return;
        }
        if (msg.type === 'live:media_init' && msg.mime && msg.data) {
          if (transportRef.current !== 'webrtc') {
            initMseWithHeader(String(msg.mime), String(msg.data));
          }
          return;
        }
        if (msg.type === 'live:media_chunk' && msg.data) {
          if (transportRef.current !== 'webrtc' && !mseBrokenRef.current && sourceBufferRef.current) {
            try {
              const bytes = base64ToUint8Array(String(msg.data));
              if (mseQueueRef.current.length > 4) mseQueueRef.current.shift();
              mseQueueRef.current.push(bytes);
              flushMseQueue();
            } catch {}
          }
          return;
        }
        if (msg.type === 'live:frame' && msg.dataUrl) {
          // Static cover preview only: do NOT switch transport to 'frames' so the watchdog
          // continues requesting live MSE or continuous binary JPEG frames instead of freezing on frame 1.
          if (transportRef.current === 'connecting') {
            void drawFrameToCanvas(String(msg.dataUrl));
          }
          return;
        }
        if (msg.type === 'live:stats') {
          if (typeof msg.viewerCount === 'number') setViewerCount(msg.viewerCount);
          if (typeof msg.likesCount === 'number') setLikesCount(msg.likesCount);
          if (typeof msg.broadcasterOnline === 'boolean') setBroadcasterOnline(msg.broadcasterOnline);
          return;
        }
        if (msg.type === 'live:reaction' && typeof msg.likesCount === 'number') {
          setLikesCount(msg.likesCount);
          return;
        }
        if (msg.type === 'live:emoji_reaction' && msg.emoji) {
          const id = String(msg.id || `${Date.now()}-${Math.random()}`);
          const item: FloatingReactionItem = {
            id,
            emoji: String(msg.emoji),
            rightPct: 5 + Math.floor(Math.random() * 24),
            swayPx: (Math.random() > 0.5 ? 1 : -1) * (10 + Math.floor(Math.random() * 18)),
          };
          setFloatingReactions((prev) => [...prev.slice(-24), item]);
          window.setTimeout(() => {
            setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
          }, 2700);
          return;
        }
        if (msg.type === 'live:started' && msg.stream) {
          streamEndedRef.current = false;
          setStream(msg.stream);
          setBroadcasterOnline(Boolean(msg.stream.broadcasterOnline));
          if (msg.stream.previewImageDataUrl && transportRef.current === 'connecting') {
            void drawFrameToCanvas(msg.stream.previewImageDataUrl);
          }
          relaySubscribedRef.current = false;
          subscribeRelay();
          return;
        }
        if (msg.type === 'live:updated' && msg.stream) {
          if (msg.stream.visibility === 'internal' && !isAuthenticated) {
            closePc();
            teardownMse();
            setError(
              isEn
                ? 'This broadcast is now internal. Please sign in to continue watching.'
                : 'این پخش زنده به حالت داخلی تغییر یافته است. برای ادامه تماشا وارد حساب کاربری شوید.'
            );
            return;
          }
          const prevStatus = streamStatusRef.current;
          streamStatusRef.current = msg.stream.status;
          streamKindRef.current = msg.stream.streamKind === 'podcast' ? 'podcast' : 'video';
          setStream(msg.stream);
          if (msg.stream.allowGuestRequests !== false) {
            setGuestError((prev) =>
              prev && prev.includes('غیرفعال') ? null : prev
            );
          }
          if (msg.stream.status === 'live' && prevStatus === 'scheduled' && transportRef.current === 'connecting') {
            relaySubscribedRef.current = false;
            subscribeRelay();
          }
          if (msg.stream.previewImageDataUrl && transportRef.current === 'connecting') {
            void drawFrameToCanvas(msg.stream.previewImageDataUrl);
          }
          return;
        }
        if (msg.type === 'live:ended' && msg.stream) {
          streamEndedRef.current = true;
          setStream(msg.stream);
          setBroadcasterOnline(false);
          setCohosts([]);
          teardownGuestAudio();
          closePc();
          teardownMse();
          setActiveTransport('connecting');
          return;
        }
        if (msg.type === 'chat:deleted' && msg.messageId) {
          setChatMessages((prev) => prev.filter((m) => m.id !== msg.messageId));
          return;
        }
        if (msg.type === 'chat:message' && msg.message) {
          setChatMessages((prev) =>
            prev.some((m) => m.id === msg.message.id) ? prev : [...prev.slice(-199), msg.message]
          );
          return;
        }
        if (msg.type === 'poll:created' && msg.poll) {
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
          return;
        }
        if (msg.type === 'poll:updated' && msg.poll) {
          const incoming: LivePollDto = msg.poll;
          setPolls((prev) => {
            if (!prev.some((p) => p.id === incoming.id)) return [incoming, ...prev];
            return prev.map((p) =>
              p.id === incoming.id
                ? { ...incoming, myOptionId: p.myOptionId ?? incoming.myOptionId ?? null }
                : p
            );
          });
          return;
        }
        if (msg.type === 'poll:deleted' && msg.pollId) {
          setPolls((prev) => prev.filter((p) => p.id !== msg.pollId));
          return;
        }
        if (msg.type === 'poll:vote_ack' && msg.pollId) {
          setVotingOptionKey(null);
          setPollError(null);
          setPolls((prev) =>
            prev.map((p) =>
              p.id === msg.pollId ? { ...p, myOptionId: msg.myOptionId || p.myOptionId } : p
            )
          );
          return;
        }
        if (msg.type === 'poll:error') {
          setVotingOptionKey(null);
          setPollError(
            String(isEn ? msg.errorEn || msg.errorFa || 'Poll error.' : msg.errorFa || msg.errorEn || 'خطا در نظرسنجی.')
          );
        }
      };

      ws.onclose = () => {
        if (!active || streamEndedRef.current) return;
        const attempt = Math.min(reconnectAttemptRef.current + 1, 4);
        reconnectAttemptRef.current = attempt;
        const delay = attempt * 1500;
        reconnectTimerRef.current = window.setTimeout(() => {
          openSocket();
        }, delay);
      };

      ws.onerror = () => {
        // Handled cleanly by onclose reconnect backoff
      };
    };

    const loadAndConnect = async () => {
      try {
        const detail = await fetchLiveStreamDetail(streamId, pollVoterIdRef.current);
        if (!active) return;
        setStream(detail.stream);
        streamEndedRef.current = detail.stream.status === 'ended';
        setViewerCount(detail.stream.viewerCount);
        setLikesCount(detail.stream.likesCount);
        setBroadcasterOnline(detail.stream.broadcasterOnline);
        setChatMessages(detail.chatMessages || []);
        setPolls(Array.isArray(detail.polls) ? detail.polls : []);
        setElapsedSeconds(detail.stream.durationSeconds || 0);
        if (typeof detail.viewerIp === 'string' && detail.viewerIp.trim()) {
          setViewerIp(detail.viewerIp.trim());
        }
        if (detail.stream.previewImageDataUrl) {
          void drawFrameToCanvas(detail.stream.previewImageDataUrl);
        }
        iceServersRef.current = Array.isArray(detail.iceServers) ? detail.iceServers : [];
        useRelayOnlyRef.current = Boolean(detail.useRelayOnly);
        setLoading(false);
        if (detail.stream.status === 'ended') return;
      } catch (err: any) {
        if (!active) return;
        setError(err?.message || (isEn ? 'Failed to load live stream.' : 'خطا در دریافت اطلاعات پخش زنده.'));
        setLoading(false);
        return;
      }

      // Brief delay avoids aborting the WS handshake during fast navigation/StrictMode mounts
      connectTimerRef.current = window.setTimeout(() => {
        openSocket();
      }, 120);
    };

    void loadAndConnect();

    return () => {
      active = false;
      if (connectTimerRef.current !== null) {
        window.clearTimeout(connectTimerRef.current);
        connectTimerRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      closePc();
      teardownGuestAudio();
      teardownMse();
      if (wsRef.current) {
        const ws = wsRef.current;
        wsRef.current = null;
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onclose = null;
          ws.onerror = null;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'viewer:leave', streamId }));
          }
          ws.close();
        } catch {}
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamId]);

  // Attach deferred MSE object URL if the media element mounted after source creation
  useEffect(() => {
    const vid = mseVideoRef.current;
    const url = mseUrlRef.current;
    if (vid && url && vid.src !== url) {
      vid.src = url;
      tryStartMsePlayback();
    }
  }, [stream?.id, stream?.status, tryStartMsePlayback]);

  // Automatic stall recovery & Safari/unsupported-MSE fallback watchdog
  useEffect(() => {
    if (!stream || stream.status !== 'live' || !broadcasterOnline) return;
    let askedInitialResync = false;
    const timer = window.setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      const mode = transportRef.current;

      if (mode === 'connecting') {
        const waited = now - (connectStartedAtRef.current || now);
        // Do not tear down an already-buffering MediaSource with a premature resync
        if (waited > 4500 && !askedInitialResync && !mediaSourceRef.current) {
          askedInitialResync = true;
          try {
            ws.send(JSON.stringify({ type: 'relay:resync', streamId }));
          } catch {}
        }
        if (waited > 9500 && !fallbackRequestedRef.current) {
          requestFallbackMode(true);
        }
        return;
      }

      if (mode === 'frames') {
        const sinceLastJpeg = now - (lastBinaryFrameAtRef.current || 0);
        if (sinceLastJpeg > 3500) {
          try {
            fallbackRequestedRef.current = true;
            ws.send(JSON.stringify({ type: 'relay:fallback_state', streamId, active: true }));
          } catch {}
        }
        return;
      }

      if (mode === 'mse') {
        const vid = mseVideoRef.current;
        if (!vid) return;
        const ct = vid.currentTime;
        if (Math.abs(ct - mseLastTimeRef.current) > 0.05) {
          mseLastTimeRef.current = ct;
          mseLastProgressAtRef.current = now;
          return;
        }
        const stalledMs = now - (mseLastProgressAtRef.current || now);
        if (stalledMs > 5000 && vid.buffered && vid.buffered.length > 0) {
          const end = vid.buffered.end(vid.buffered.length - 1);
          if (end - ct > 0.6) {
            try {
              vid.currentTime = Math.max(vid.buffered.start(0), end - 2.0);
              vid.play().catch(() => {});
            } catch {}
          }
        }
        if (stalledMs > 9500) {
          mseLastProgressAtRef.current = now;
          if (mseResyncCountRef.current < 2) {
            mseResyncCountRef.current += 1;
            teardownMse();
            try {
              ws.send(JSON.stringify({ type: 'relay:resync', streamId }));
            } catch {}
          } else {
            mseBrokenRef.current = true;
            teardownMse();
            requestFallbackMode(true);
          }
        }
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [broadcasterOnline, requestFallbackMode, stream, streamId, teardownMse]);

  // Live duration ticker
  useEffect(() => {
    if (!stream || stream.status !== 'live') return;
    const startMs = new Date(stream.startedAt).getTime();
    const tick = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [stream]);

  // Keep only the inner chat box scrolled to latest messages — never scroll the outer modal/mobile viewport
  useEffect(() => {
    const el = chatListRef.current;
    if (!el || chatMessages.length === 0) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [chatMessages.length]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (webrtcVideoRef.current) {
      webrtcVideoRef.current.muted = next;
      if (!next && transport === 'webrtc') webrtcVideoRef.current.play().catch(() => {});
    }
    if (mseVideoRef.current) {
      mseVideoRef.current.muted = next;
      if (!next && transport === 'mse') mseVideoRef.current.play().catch(() => {});
    }
    if (!next) setAutoplayBlocked(false);
  };

  useEffect(() => {
    setReminded(getStoredLiveReminderIds().includes(streamId));
    setRemindersCountOverride(null);
    setReminderMsg(null);
  }, [streamId]);

  useEffect(() => {
    if (stream?.status !== 'scheduled') return;
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [stream?.status]);

  const handleToggleViewerReminder = async () => {
    if (!stream || reminderBusy) return;
    setReminderBusy(true);
    setReminderMsg(null);
    try {
      const res = await toggleLiveReminderWithWebPush(stream.id, reminded, isEn);
      setReminded(res.reminded);
      if (typeof res.remindersCount === 'number') {
        setRemindersCountOverride(res.remindersCount);
      }
      setReminderMsg({ type: 'ok', text: res.message });
    } catch (err: any) {
      setReminderMsg({
        type: 'err',
        text:
          err?.message ||
          (isEn ? 'Could not update reminder.' : 'خطا در ثبت یادآور پخش زنده.'),
      });
    } finally {
      setReminderBusy(false);
    }
  };

  // Expose live/replay playback controls to background mini-player & OS Media Session
  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      togglePlay: () => {
        if (stream?.status === 'ended' && replayControlRef.current) {
          replayControlRef.current.togglePlay();
        } else {
          handleToggleMute();
        }
      },
      toggleMute: () => {
        if (stream?.status === 'ended' && replayControlRef.current) {
          replayControlRef.current.toggleMute();
        } else {
          handleToggleMute();
        }
      },
      skipBy: (deltaSeconds: number) => {
        if (stream?.status === 'ended' && replayControlRef.current) {
          replayControlRef.current.skipBy(deltaSeconds);
        }
      },
    };
    return () => {
      if (controlRef) controlRef.current = null;
    };
  });

  // Report live or replay audio state upward for the floating mini-player & lock-screen metadata
  useEffect(() => {
    if (!onAudioSnapshotChange || !stream) return;
    const isLiveStatus = stream.status === 'live';
    onAudioSnapshotChange({
      title: stream.title,
      artist: stream.hostFullName || stream.categoryName || 'Podcast',
      album: stream.categoryName || '',
      coverUrl: stream.previewImageDataUrl || null,
      isLive: isLiveStatus,
      isPlaying: isLiveStatus ? broadcasterOnline && !autoplayBlocked : replaySnap.isPlaying,
      isMuted: isLiveStatus ? muted : replaySnap.isMuted,
      currentTime: isLiveStatus ? elapsedSeconds : replaySnap.currentTime,
      duration: isLiveStatus ? 0 : replaySnap.duration || stream.durationSeconds || 0,
      viewerCount,
    });
  }, [
    autoplayBlocked,
    broadcasterOnline,
    elapsedSeconds,
    muted,
    onAudioSnapshotChange,
    replaySnap,
    stream,
    viewerCount,
  ]);

  // Tap real audio frequency levels ONLY while a podcast is minimized in background mode
  // Uses createMediaStreamSource (never createMediaElementSource) so playback audio is never interrupted or silenced
  useEffect(() => {
    if (!onAudioLevelsChange) return;
    const isPod = stream?.streamKind === 'podcast';
    const isLiveStatus = stream?.status === 'live';
    const isActiveAudio = isLiveStatus
      ? broadcasterOnline && !autoplayBlocked && !muted
      : replaySnap.isPlaying && !replaySnap.isMuted;

    if (!minimized || !isPod || !isActiveAudio) {
      onAudioLevelsChange(null);
      return;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) {
      onAudioLevelsChange(null);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let retryTimer: number | null = null;
    let ctx: AudioContext | null = null;
    let srcNode: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let attachedTrackId: string | null = null;

    const cleanupGraph = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (srcNode) {
        try {
          srcNode.disconnect();
        } catch {}
        srcNode = null;
      }
      analyser = null;
      attachedTrackId = null;
      if (ctx) {
        try {
          ctx.close().catch(() => {});
        } catch {}
        ctx = null;
      }
    };

    const resolveAudioStream = (): MediaStream | null => {
      if (isLiveStatus) {
        if (transport === 'webrtc') {
          const ms = webrtcVideoRef.current?.srcObject;
          if (ms instanceof MediaStream) {
            const tracks = ms.getAudioTracks();
            if (tracks.length > 0) return new MediaStream(tracks);
          }
        } else if (transport === 'mse') {
          const el = mseVideoRef.current as
            | (HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream })
            | null;
          if (el) {
            try {
              const captured =
                typeof el.captureStream === 'function'
                  ? el.captureStream()
                  : typeof el.mozCaptureStream === 'function'
                  ? el.mozCaptureStream()
                  : null;
              const tracks = captured ? captured.getAudioTracks() : [];
              if (tracks.length > 0) return new MediaStream(tracks);
            } catch {}
          }
        }
        return null;
      }
      const audioEl = replayControlRef.current?.getAudioElement?.() as
        | (HTMLAudioElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream })
        | null
        | undefined;
      if (!audioEl) return null;
      try {
        const captured =
          typeof audioEl.captureStream === 'function'
            ? audioEl.captureStream()
            : typeof audioEl.mozCaptureStream === 'function'
            ? audioEl.mozCaptureStream()
            : null;
        const tracks = captured ? captured.getAudioTracks() : [];
        if (tracks.length > 0) return new MediaStream(tracks);
      } catch {}
      return null;
    };

    const tryAttach = (attempt: number) => {
      if (cancelled) return;
      const ms = resolveAudioStream();
      const firstTrack = ms?.getAudioTracks()[0];
      if (!ms || !firstTrack) {
        onAudioLevelsChange(null);
        if (attempt < 6) {
          retryTimer = window.setTimeout(() => tryAttach(attempt + 1), 450);
        }
        return;
      }
      if (attachedTrackId === firstTrack.id && analyser) return;

      cleanupGraph();
      try {
        ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        srcNode = ctx.createMediaStreamSource(ms);
        srcNode.connect(analyser);
        attachedTrackId = firstTrack.id;

        const bins = new Uint8Array(analyser.frequencyBinCount);
        // Focus on vocal & music fundamental/presence range (lower ~72% of bins)
        const usableBins = Math.max(8, Math.floor(bins.length * 0.72));
        const barCount = 8;
        let lastTick = 0;

        const tick = (now: number) => {
          if (cancelled || !analyser || !ctx) return;
          if (now - lastTick >= 65) {
            lastTick = now;
            if (ctx.state !== 'running') {
              onAudioLevelsChange(null);
            } else {
              analyser.getByteFrequencyData(bins);
              const levels: number[] = [];
              for (let i = 0; i < barCount; i++) {
                const start = Math.floor((i / barCount) * usableBins);
                const end = Math.max(start + 1, Math.floor(((i + 1) / barCount) * usableBins));
                let peak = 0;
                for (let b = start; b < end && b < bins.length; b++) {
                  if (bins[b] > peak) peak = bins[b];
                }
                levels.push(Math.max(0.14, Math.min(1, peak / 235)));
              }
              onAudioLevelsChange(levels);
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        cleanupGraph();
        onAudioLevelsChange(null);
      }
    };

    tryAttach(0);

    return () => {
      cancelled = true;
      cleanupGraph();
      onAudioLevelsChange(null);
    };
  }, [
    autoplayBlocked,
    broadcasterOnline,
    minimized,
    muted,
    onAudioLevelsChange,
    replaySnap.isMuted,
    replaySnap.isPlaying,
    stream?.status,
    stream?.streamKind,
    transport,
  ]);

  useEffect(() => {
    const getFsElement = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      return doc.fullscreenElement || doc.webkitFullscreenElement || null;
    };
    const onFsChange = () => {
      const active = Boolean(getFsElement());
      setIsFullscreen(active);
      if (!active) {
        setPseudoFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pseudoFullscreen) {
        setPseudoFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange as EventListener);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange as EventListener);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pseudoFullscreen]);

  useScrollLock((!fullPage && !minimized) || pseudoFullscreen);

  const handleFullscreen = () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const activeFsEl = doc.fullscreenElement || doc.webkitFullscreenElement || null;

    if (activeFsEl || pseudoFullscreen) {
      setPseudoFullscreen(false);
      if (activeFsEl) {
        try {
          if (typeof doc.exitFullscreen === 'function') {
            doc.exitFullscreen().catch(() => {});
          } else if (typeof doc.webkitExitFullscreen === 'function') {
            doc.webkitExitFullscreen();
          }
        } catch {}
      }
      return;
    }

    const el = playerContainerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    if (!el) return;

    if (typeof el.requestFullscreen === 'function') {
      el.requestFullscreen().catch(() => {
        if (typeof el.webkitRequestFullscreen === 'function') {
          try {
            el.webkitRequestFullscreen();
            return;
          } catch {}
        }
        setPseudoFullscreen(true);
      });
    } else if (typeof el.webkitRequestFullscreen === 'function') {
      try {
        el.webkitRequestFullscreen();
      } catch {
        setPseudoFullscreen(true);
      }
    } else {
      setPseudoFullscreen(true);
    }
  };

  const handleSendReaction = (emoji: string) => {
    if (!stream || stream.status !== 'live' || stream.allowReactions === false || reactionCooldown) return;
    setReactionCooldown(true);
    window.setTimeout(() => setReactionCooldown(false), 180);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'live:emoji_reaction', streamId, emoji }));
    }
  };

  const handleLike = async () => {
    if (!stream || stream.status !== 'live' || !stream.allowLikes || likeCooldown) return;
    setLikeCooldown(true);
    window.setTimeout(() => setLikeCooldown(false), 350);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'live:like', streamId }));
    } else {
      try {
        const res = await likeLiveStreamApi(streamId);
        setLikesCount(res.likesCount);
      } catch {}
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(buildLiveShareUrl(streamId));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  const handleSendGuestWs = (payload: Record<string, any>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setGuestError(
        isEn ? 'Not connected to the live room.' : 'اتصال به اتاق پخش زنده برقرار نیست.'
      );
      return;
    }
    try {
      ws.send(JSON.stringify({ ...payload, streamId }));
    } catch {}
  };

  const handleRequestGuestMic = () => {
    setGuestError(null);
    setGuestNotice(null);
    handleSendGuestWs({ type: 'guest:request' });
  };

  const handleCancelGuestRequest = () => {
    setGuestError(null);
    handleSendGuestWs({ type: 'guest:cancel' });
  };

  const handleAcceptInvite = () => {
    setGuestError(null);
    setGuestNotice(null);
    setGuestBusy(true);
    handleSendGuestWs({ type: 'guest:accept_invite' });
  };

  const handleDeclineInvite = () => {
    setInvitedByHostName(null);
    handleSendGuestWs({ type: 'guest:decline_invite' });
  };

  const handleToggleGuestSelfMute = () => {
    if (hostMutedNotice) return;
    const next = !guestSelfMuted;
    setGuestSelfMuted(next);
    if (guestMicStreamRef.current) {
      guestMicStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next && !hostMutedRef.current;
      });
    }
    handleSendGuestWs({ type: 'guest:self_mute', muted: next });
  };

  const handleLeaveGuestStage = () => {
    teardownGuestAudio();
    handleSendGuestWs({ type: 'guest:leave' });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    const ws = wsRef.current;
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (!isAuthenticated && guestName.trim()) {
      try {
        localStorage.setItem('vg_live_guest_name', guestName.trim());
      } catch {}
    }
    ws.send(
      JSON.stringify({
        type: 'chat:send',
        streamId,
        text,
        displayName: !isAuthenticated ? guestName.trim() || undefined : undefined,
      })
    );
    setChatInput('');
  };

  const handleVotePoll = useCallback(
    (pollId: string, optionId: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setPollError(
          isEn ? 'Reconnecting to live stream — please try again.' : 'ارتباط زنده در حال برقراری است، دوباره تلاش کنید.'
        );
        return;
      }
      setPollError(null);
      setVotingOptionKey(`${pollId}:${optionId}`);
      ws.send(JSON.stringify({ type: 'poll:vote', streamId, pollId, optionId }));
      window.setTimeout(() => {
        setVotingOptionKey((cur) => (cur === `${pollId}:${optionId}` ? null : cur));
      }, 4000);
    },
    [isEn, streamId]
  );

  const panelBg = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0d1118] border-white/10 text-slate-100';
  const cardBg = isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.04] border-white/10';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-rose-500'
    : 'bg-slate-950/70 border-white/15 text-white focus:border-rose-500';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const wrapperCls = minimized
    ? 'fixed -left-[9999px] top-0 w-px h-px overflow-hidden opacity-0 pointer-events-none'
    : fullPage
    ? `min-h-screen w-full flex flex-col ${isLightMode ? 'bg-slate-50 text-slate-900' : 'bg-[#060911] text-slate-100'}`
    : 'fixed inset-0 z-[10550] flex items-center justify-center p-2 sm:p-4 overflow-y-auto overscroll-contain';

  const shellCls = fullPage
    ? 'w-full max-w-7xl mx-auto flex-1 flex flex-col p-3 sm:p-5 gap-4'
    : `relative z-10 w-full max-w-6xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[95vh] ${panelBg}`;

  const isPodcast = stream?.streamKind === 'podcast';
  const isEndedWithReplay = stream?.status === 'ended' && Boolean(stream.hasRecording);
  const replayUrl = isEndedWithReplay && stream ? buildLiveReplayUrl(stream.id) : '';
  const replayDownloadUrl = isEndedWithReplay && stream ? buildLiveReplayUrl(stream.id, true) : '';
  const inAnyFullscreen = isFullscreen || pseudoFullscreen;
  const onAirGuests = cohosts.filter((c) => c.status === 'on_air');
  const myCoHostEntry = cohosts.find((c) => c.viewerId === myViewerId) || null;

  const isShowingLiveFeed =
    stream?.status === 'live' &&
    broadcasterOnline &&
    (transport === 'webrtc' || transport === 'mse' || (transport === 'frames' && hasLiveFrame));

  const modalContent = (
    <div dir={isRtl ? 'rtl' : 'ltr'} className={wrapperCls} aria-hidden={minimized || undefined}>
      {!minimized && !fullPage && !pseudoFullscreen && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-0 overscroll-contain touch-none"
          onClick={isPodcast && onMinimize ? onMinimize : onClose}
          aria-hidden="true"
        />
      )}
      <div className={shellCls}>
        {/* Top Bar */}
        <div
          className={`px-4 py-3 flex items-center justify-between gap-3 shrink-0 ${
            fullPage
              ? `rounded-2xl border ${panelBg}`
              : `border-b ${isLightMode ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-black/30'}`
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold text-white shrink-0 ${
                stream?.status === 'live'
                  ? isPodcast
                    ? 'bg-violet-600'
                    : 'bg-rose-600'
                  : stream?.status === 'scheduled'
                  ? isPodcast
                    ? 'bg-violet-600'
                    : 'bg-amber-500 text-slate-950'
                  : 'bg-zinc-600'
              }`}
            >
              {stream?.status === 'scheduled' ? (
                <CalendarClock className="w-3.5 h-3.5" />
              ) : isPodcast ? (
                <Headphones className={`w-3.5 h-3.5 ${stream?.status === 'live' ? 'animate-pulse' : ''}`} />
              ) : (
                <Radio className={`w-3.5 h-3.5 ${stream?.status === 'live' ? 'animate-pulse' : ''}`} />
              )}
              <span>
                {stream?.status === 'live'
                  ? isPodcast
                    ? isEn
                      ? 'LIVE AUDIO'
                      : 'صوت زنده'
                    : isEn
                    ? 'LIVE'
                    : 'زنده'
                  : stream?.status === 'scheduled'
                  ? isEn
                    ? 'COMING SOON'
                    : 'به‌زودی'
                  : isEn
                  ? 'ENDED'
                  : 'پایان‌یافته'}
              </span>
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                {stream?.title || (isPodcast ? (isEn ? 'Live Podcast' : 'پادکست زنده') : isEn ? 'Live Broadcast' : 'پخش زنده')}
              </h2>
              {stream && (
                <p className={`text-[11px] truncate ${mutedText}`}>
                  {isPodcast ? (isEn ? 'Podcast Audio' : 'پادکست صوتی') : isEn ? 'Video Live' : 'پخش زنده ویدیویی'}
                  {' · '}
                  {stream.categoryName}
                  {' · '}
                  {stream.hostFullName}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isPodcast && onMinimize && !fullPage && (
              <button
                type="button"
                onClick={onMinimize}
                className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full text-[11px] font-bold transition cursor-pointer ${
                  isLightMode
                    ? 'bg-violet-100 hover:bg-violet-200 text-violet-700'
                    : 'bg-violet-500/20 hover:bg-violet-500/30 text-violet-200'
                }`}
                title={
                  isEn
                    ? 'Keep playing in background mini-player'
                    : 'ادامه پخش در پس‌زمینه (مینی‌پلیر شناور)'
                }
              >
                <Minimize className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isEn ? 'Background' : 'پخش در پس‌زمینه'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                isLightMode ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
              }`}
              aria-label={isEn ? 'Close' : 'بستن'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${fullPage ? '' : 'p-3 sm:p-4'}`}>
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-rose-500" />
              <span className={`text-xs ${mutedText}`}>
                {isEn ? 'Connecting to live stream...' : 'در حال اتصال به پخش زنده...'}
              </span>
            </div>
          ) : error ? (
            <div className="max-w-md mx-auto py-16 text-center space-y-4">
              <WifiOff className="w-10 h-10 text-rose-500 mx-auto" />
              <p className="text-sm font-medium">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className={`px-5 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${cardBg}`}
              >
                {isEn ? 'Back to Gallery' : 'بازگشت به گالری'}
              </button>
            </div>
          ) : stream ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Video Player & Meta */}
              <div className="lg:col-span-8 space-y-3">
                <div
                  ref={playerContainerRef}
                  className={
                    pseudoFullscreen
                      ? `${isPodcast ? 'podcast-stage-ui' : 'live-player-ui'} fixed inset-0 z-[12000] bg-[#0b0d17] flex items-center justify-center`
                      : isPodcast
                      ? 'podcast-stage-ui relative min-h-[380px] sm:min-h-[420px] rounded-3xl overflow-hidden bg-[#0e0c1d] border border-violet-500/25 shadow-xl'
                      : 'live-player-ui relative aspect-video rounded-2xl overflow-hidden bg-black border border-white/10'
                  }
                >
                  {/* Layer 1: Primary WebRTC Video */}
                  <video
                    ref={webrtcVideoRef}
                    autoPlay
                    muted={muted}
                    playsInline
                    className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-200 ${
                      transport === 'webrtc' ? 'opacity-100 z-[3]' : 'opacity-0 pointer-events-none z-[1]'
                    }`}
                  />

                  {/* Layer 2: Server-Relayed MSE Video (smooth video+audio over WebSocket through any NAT/firewall) */}
                  <video
                    ref={mseVideoRef}
                    autoPlay
                    muted={muted}
                    playsInline
                    onError={() => {
                      if (transportRef.current === 'webrtc') return;
                      if (mseResyncCountRef.current < 1 && wsRef.current?.readyState === WebSocket.OPEN) {
                        mseResyncCountRef.current += 1;
                        teardownMse();
                        try {
                          wsRef.current.send(JSON.stringify({ type: 'relay:resync', streamId }));
                        } catch {}
                      } else {
                        mseBrokenRef.current = true;
                        teardownMse();
                        requestFallbackMode(true);
                      }
                    }}
                    className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-200 ${
                      transport === 'mse' ? 'opacity-100 z-[3]' : 'opacity-0 pointer-events-none z-[1]'
                    }`}
                  />

                  {/* Layer 3: Universal Live Motion Frame Canvas (zero data-URI console/network spam, works on every browser) */}
                  <canvas
                    ref={frameCanvasRef}
                    className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-200 ${
                      transport === 'frames' && hasLiveFrame && stream.status === 'live' && broadcasterOnline
                        ? 'opacity-100 z-[2]'
                        : !isShowingLiveFeed && !isEndedWithReplay && hasLiveFrame
                        ? 'opacity-35 blur-[2px] z-[1]'
                        : 'opacity-0 pointer-events-none z-[0]'
                    }`}
                  />

                  {/* Layer 4: Recorded Replay Player (interactive circular audio player for podcasts, video for video streams) */}
                  {isEndedWithReplay && isPodcast ? (
                    <div className="relative z-[5] w-full h-full">
                      <PodcastAudioReplayPlayer
                        streamId={stream.id}
                        src={replayUrl}
                        title={stream.title}
                        subtitle={`${stream.categoryName} · ${stream.hostFullName}`}
                        coverUrl={stream.previewImageDataUrl}
                        fallbackDurationSeconds={stream.durationSeconds}
                        isEn={isEn}
                        controlRef={replayControlRef}
                        onPlaybackSnapshot={setReplaySnap}
                      />
                    </div>
                  ) : isEndedWithReplay ? (
                    <video
                      ref={replayVideoRef}
                      src={replayUrl}
                      poster={stream.previewImageDataUrl || undefined}
                      controls
                      playsInline
                      preload="metadata"
                      className="relative z-[5] w-full h-full object-contain bg-black"
                    />
                  ) : null}

                  {/* Podcast Live Audio Stage Overlay (animated circular dial + radial equalizer above hidden MSE/WebRTC audio element) */}
                  {isPodcast && stream.status === 'live' && isShowingLiveFeed && (
                    <div className="podcast-stage-ui absolute inset-0 z-[4] pointer-events-none flex flex-col items-center justify-center p-6 pb-14 text-white bg-gradient-to-br from-[#1f1340] via-[#131026] to-[#090b14]">
                      {stream.previewImageDataUrl && (
                        <img
                          src={stream.previewImageDataUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110"
                        />
                      )}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-24 -end-20 w-72 h-72 rounded-full bg-violet-600/20 blur-3xl"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-24 -start-20 w-64 h-64 rounded-full bg-fuchsia-600/15 blur-3xl"
                      />
                      <div className="relative z-10 flex flex-col items-center gap-4 text-center">
                        <CircularPodcastVisualizer
                          title={stream.title}
                          coverUrl={stream.previewImageDataUrl}
                          mode="live"
                          isActive={broadcasterOnline}
                          sizePx={220}
                        />
                        <div className="space-y-1 max-w-md">
                          <div className="text-[11px] font-medium text-violet-200/85">
                            {isEn ? 'Live Audio Podcast' : 'پخش زنده صوتی پادکست'}
                          </div>
                          <h3 className="text-base sm:text-lg font-extrabold line-clamp-1">{stream.title}</h3>
                          <p className="text-xs text-violet-100/70">
                            {stream.hostFullName} · {stream.categoryName}
                          </p>
                        </div>
                        {/* On-Air Speakers bar */}
                        {onAirGuests.length > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1 max-w-lg">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-500/30 border border-violet-300/35 text-[11px] font-bold text-white backdrop-blur-sm">
                              <Mic className="w-3 h-3 text-violet-200" />
                              <span>{stream.hostFullName}</span>
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-600/90">
                                {isEn ? 'Host' : 'میزبان'}
                              </span>
                            </span>
                            {onAirGuests.map((g) => {
                              const gMuted = g.mutedByHost || g.selfMuted;
                              return (
                                <span
                                  key={g.viewerId}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold backdrop-blur-sm ${
                                    gMuted
                                      ? 'bg-black/45 border-white/15 text-zinc-300'
                                      : 'bg-emerald-500/25 border-emerald-300/40 text-white'
                                  }`}
                                >
                                  {gMuted ? (
                                    <MicOff className="w-3 h-3 text-rose-300" />
                                  ) : (
                                    <Mic className="w-3 h-3 text-emerald-300" />
                                  )}
                                  <span className="truncate max-w-[120px]">
                                    {!g.displayName?.trim() ||
                                    g.displayName === 'بیننده' ||
                                    g.displayName === 'شنونده بی‌نام'
                                      ? isEn
                                        ? 'Anonymous Listener'
                                        : 'شنونده بی‌نام'
                                      : g.displayName}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Status overlay when ended (without recording), offline, or still negotiating */}
                  {!isShowingLiveFeed && !isEndedWithReplay && (
                    <div className={`absolute inset-0 z-[4] flex flex-col items-center justify-center text-white ${hasLiveFrame ? 'bg-black/55' : 'bg-zinc-950'}`}>
                      <div className="relative z-10 flex flex-col items-center gap-3 p-5 text-center">
                        {stream.status === 'scheduled' ? (() => {
                          const countdown = formatLiveCountdown(stream.scheduledFor, nowMs, isEn);
                          const effectiveCount =
                            remindersCountOverride !== null
                              ? remindersCountOverride
                              : stream.remindersCount || 0;
                          return (
                            <>
                              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg ${isPodcast ? 'bg-violet-600/85' : 'bg-amber-500/90 text-slate-950'}`}>
                                <CalendarClock className="w-6 h-6" />
                              </div>
                              <div className="space-y-1">
                                <div className="text-sm sm:text-base font-extrabold">
                                  {isEn ? 'Starting Soon' : 'این پخش زنده به‌زودی آغاز می‌شود'}
                                </div>
                                <div className="text-xs text-zinc-200/90">
                                  {formatScheduledDateTime(stream.scheduledFor, isEn)}
                                </div>
                              </div>
                              <div
                                dir="ltr"
                                className="font-mono text-2xl sm:text-4xl font-black tracking-tight tabular-nums text-white drop-shadow"
                              >
                                {countdown.label}
                              </div>
                              <button
                                type="button"
                                disabled={reminderBusy}
                                onClick={() => void handleToggleViewerReminder()}
                                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs sm:text-sm font-bold shadow-lg transition cursor-pointer disabled:opacity-60 ${
                                  reminded
                                    ? isPodcast
                                      ? 'bg-violet-600 hover:bg-violet-500 text-white'
                                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                    : 'bg-white text-black hover:bg-slate-100'
                                }`}
                              >
                                {reminderBusy ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : reminded ? (
                                  <BellRing className="w-4 h-4" />
                                ) : (
                                  <Bell className="w-4 h-4" />
                                )}
                                <span>
                                  {reminded
                                    ? isEn ? 'Reminder Active' : 'یادآور فعال است'
                                    : isEn ? 'Remind me before start' : 'یادآوری کن قبل از شروع'}
                                </span>
                              </button>
                              <div className="text-[11px] text-zinc-300/90 tabular-nums inline-flex items-center gap-1.5">
                                <Bell className="w-3.5 h-3.5" />
                                <span>
                                  {isEn
                                    ? `${effectiveCount} waiting`
                                    : `${effectiveCount.toLocaleString('fa-IR')} نفر یادآور فعال کرده‌اند`}
                                </span>
                              </div>
                              {reminderMsg && (
                                <div
                                  className={`max-w-sm px-3 py-1.5 rounded-xl text-[11px] font-medium border ${
                                    reminderMsg.type === 'ok'
                                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-100'
                                      : 'bg-rose-500/25 border-rose-400/40 text-rose-100'
                                  }`}
                                >
                                  {reminderMsg.text}
                                </div>
                              )}
                            </>
                          );
                        })() : stream.status === 'ended' ? (
                          <>
                            {stream.streamKind === 'podcast' ? (
                              <Headphones className="w-10 h-10 text-violet-300" />
                            ) : (
                              <Radio className="w-10 h-10 text-zinc-400" />
                            )}
                            <div className="text-sm font-bold">
                              {stream.streamKind === 'podcast'
                                ? isEn ? 'This live podcast has ended' : 'این پخش زنده پادکست به پایان رسیده است'
                                : isEn ? 'This live stream has ended' : 'این پخش زنده به پایان رسیده است'}
                            </div>
                            <p className="text-[11px] text-zinc-300/85 max-w-xs">
                              {stream.streamKind === 'podcast'
                                ? isEn
                                  ? 'No recorded audio file is available for this podcast broadcast.'
                                  : 'فایل صوتی ضبط‌شده‌ای برای این پخش پادکست در سرور موجود نیست.'
                                : isEn
                                ? 'No recorded video file is available for this broadcast.'
                                : 'فایل ویدیویی ضبط‌شده‌ای برای این پخش در سرور موجود نیست.'}
                            </p>
                            <div className="flex items-center gap-4 text-xs text-zinc-300 tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                {formatLiveDuration(stream.durationSeconds)}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Eye className="w-3.5 h-3.5" />
                                {stream.peakViewers}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Heart className="w-3.5 h-3.5 text-rose-400" />
                                {likesCount}
                              </span>
                            </div>
                          </>
                        ) : !broadcasterOnline ? (
                          <>
                            <WifiOff className="w-9 h-9 text-amber-400" />
                            <div className="text-sm font-semibold">
                              {isEn
                                ? 'Waiting for the broadcaster to reconnect...'
                                : 'در انتظار اتصال مجدد پخش‌کننده...'}
                            </div>
                          </>
                        ) : (
                          <>
                            <Loader2 className={`w-8 h-8 animate-spin ${isPodcast ? 'text-violet-400' : 'text-rose-500'}`} />
                            <div className="text-xs sm:text-sm font-semibold">
                              {isPodcast
                                ? isEn
                                  ? 'Buffering live audio stream...'
                                  : 'در حال بافر کردن پخش زنده صوتی...'
                                : isEn
                                ? 'Buffering live stream for smooth playback...'
                                : 'در حال بافر کردن پخش زنده برای پخش روان...'}
                            </div>
                            <button
                              type="button"
                              onClick={requestReconnect}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer backdrop-blur-sm"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Reconnect' : 'اتصال مجدد'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Recorded Replay Top Badge (video replays only; podcast player has its own header) */}
                  {isEndedWithReplay && !isPodcast && !inAnyFullscreen && (
                    <div className="absolute top-3 start-3 z-[7] pointer-events-none">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold shadow">
                        <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        <span>{isEn ? 'Recorded Video Replay' : 'بازپخش ویدیوی ضبط‌شده'}</span>
                      </span>
                    </div>
                  )}

                  {/* Replay Fullscreen Button (video replays only) */}
                  {isEndedWithReplay && !isPodcast && !inAnyFullscreen && (
                    <button
                      type="button"
                      onClick={handleFullscreen}
                      title={isEn ? 'Fullscreen' : 'تمام‌صفحه'}
                      className="absolute top-3 end-3 z-[8] px-2.5 py-1.5 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-lg cursor-pointer backdrop-blur-sm"
                    >
                      <Maximize className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{isEn ? 'Fullscreen' : 'تمام‌صفحه'}</span>
                    </button>
                  )}

                  {/* Prominent Exit Fullscreen Pill */}
                  {inAnyFullscreen && (
                    <button
                      type="button"
                      onClick={handleFullscreen}
                      className="absolute top-4 end-4 z-[9] px-3.5 py-2 rounded-full bg-black/80 hover:bg-rose-600 border border-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xl cursor-pointer transition backdrop-blur-sm"
                    >
                      <Minimize className="w-4 h-4" />
                      <span>{isEn ? 'Exit Fullscreen' : 'خروج از تمام‌صفحه'}</span>
                    </button>
                  )}

                  {/* Unmute overlay if autoplay audio was blocked */}
                  {autoplayBlocked && (transport === 'webrtc' || transport === 'mse') && (
                    <button
                      type="button"
                      onClick={() => handleToggleMute()}
                      className={`absolute ${inAnyFullscreen ? 'top-16' : 'top-3'} end-3 z-[8] px-3 py-1.5 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-lg cursor-pointer`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Unmute audio' : 'پخش صدا'}</span>
                    </button>
                  )}

                  {/* Floating Live Emoji Reactions */}
                  <FloatingReactionsOverlay items={floatingReactions} />

                  {/* Player bottom controls */}
                  {stream.status === 'live' && (
                    <div className="absolute bottom-0 inset-x-0 z-[6] px-3 py-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2 text-white">
                      <div className="flex items-center gap-2 text-xs tabular-nums">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold text-[10px] ${isPodcast ? 'bg-violet-600' : 'bg-rose-600'}`}>
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          <span>{isPodcast ? (isEn ? 'ON AIR' : 'زنده') : 'LIVE'}</span>
                        </span>
                        <span>{formatLiveDuration(elapsedSeconds)}</span>
                        <span className="inline-flex items-center gap-1 text-white/85">
                          <Users className="w-3.5 h-3.5" />
                          <span>{viewerCount}</span>
                        </span>
                      </div>

                      {/* Quick inline reaction buttons inside fullscreen too */}
                      {(isFullscreen || pseudoFullscreen) && stream.allowReactions !== false && (
                        <div className="hidden sm:flex items-center gap-1 bg-black/45 backdrop-blur-sm rounded-full px-2 py-1">
                          {(stream.allowedReactions?.length ? stream.allowedReactions : DEFAULT_LIVE_REACTIONS)
                            .slice(0, 6)
                            .map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleSendReaction(emoji)}
                                className="w-7 h-7 rounded-full hover:bg-white/20 text-base flex items-center justify-center transition transform active:scale-125 cursor-pointer"
                              >
                                {emoji}
                              </button>
                            ))}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={requestReconnect}
                          title={isEn ? 'Refresh stream' : 'تازه‌سازی پخش'}
                          className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                        {(transport === 'webrtc' || transport === 'mse') && (
                          <button
                            type="button"
                            onClick={handleToggleMute}
                            title={muted ? (isEn ? 'Unmute' : 'باصدا') : isEn ? 'Mute' : 'بی‌صدا'}
                            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                          >
                            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleFullscreen}
                          title={
                            isFullscreen || pseudoFullscreen
                              ? isEn ? 'Exit Fullscreen' : 'خروج از تمام‌صفحه'
                              : isEn ? 'Fullscreen' : 'تمام‌صفحه'
                          }
                          className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                        >
                          {isFullscreen || pseudoFullscreen ? (
                            <Minimize className="w-4 h-4" />
                          ) : (
                            <Maximize className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Podcast Guest Mic / Co-Host Control Bar (only for live podcast streams) */}
                {isPodcast && stream.status === 'live' && (
                  <div
                    className={`p-3 rounded-2xl border space-y-2 ${
                      myCoHostEntry?.status === 'invited' || invitedByHostName
                        ? isLightMode
                          ? 'bg-amber-50 border-amber-300 text-slate-900'
                          : 'bg-amber-500/15 border-amber-400/40 text-amber-100'
                        : myCoHostEntry?.status === 'on_air'
                        ? isLightMode
                          ? 'bg-emerald-50 border-emerald-300 text-slate-900'
                          : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-50'
                        : cardBg
                    }`}
                  >
                    {guestError && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[11px] font-medium">
                        {guestError}
                      </div>
                    )}
                    {guestNotice && !guestError && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-violet-500/15 border border-violet-500/30 text-violet-400 text-[11px] font-medium">
                        {guestNotice}
                      </div>
                    )}

                    {myCoHostEntry?.status === 'invited' || invitedByHostName ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <Mic className="w-4 h-4 text-amber-500 animate-pulse shrink-0" />
                          <span>
                            {isEn
                              ? `You were invited to join on air by ${invitedByHostName || stream.hostFullName}`
                              : `${invitedByHostName || stream.hostFullName} شما را به صحبت روی خط زنده دعوت کرده است`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={guestBusy}
                            onClick={handleAcceptInvite}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {guestBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Mic className="w-3.5 h-3.5" />
                            )}
                            <span>{isEn ? 'Accept & Join Mic' : 'پذیرش و ورود به میکروفون'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDeclineInvite}
                            className="px-3 py-1.5 rounded-full bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white border border-rose-500/30 text-[11px] font-bold cursor-pointer"
                          >
                            {isEn ? 'Decline' : 'رد کردن'}
                          </button>
                        </div>
                      </div>
                    ) : myCoHostEntry?.status === 'on_air' ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px]">
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                            <span>{isEn ? 'ON AIR' : 'روی خط زنده'}</span>
                          </span>
                          <span>
                            {hostMutedNotice
                              ? isEn
                                ? 'Muted by host'
                                : 'قطع‌شده توسط میزبان'
                              : guestSelfMuted
                              ? isEn
                                ? 'Your mic is muted'
                                : 'میکروفون شما بی‌صداست'
                              : isEn
                              ? 'Your voice is live'
                              : 'صدای شما روی آنتن است'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={hostMutedNotice}
                            onClick={handleToggleGuestSelfMute}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                              hostMutedNotice || guestSelfMuted
                                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                : 'bg-white/15 hover:bg-white/25 border border-current/20'
                            }`}
                          >
                            {hostMutedNotice || guestSelfMuted ? (
                              <MicOff className="w-3.5 h-3.5" />
                            ) : (
                              <Mic className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {hostMutedNotice
                                ? isEn ? 'Host Muted' : 'قطع توسط میزبان'
                                : guestSelfMuted
                                ? isEn ? 'Unmute Mic' : 'وصل میکروفون'
                                : isEn ? 'Mute Mic' : 'بی‌صدا کردن'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={handleLeaveGuestStage}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white border border-rose-500/30 text-[11px] font-bold cursor-pointer"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Leave Stage' : 'خروج از خط'}</span>
                          </button>
                        </div>
                      </div>
                    ) : myCoHostEntry?.status === 'requested' ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <Hand className="w-4 h-4 text-amber-500 animate-pulse shrink-0" />
                          <span>
                            {isEn
                              ? 'Request sent — waiting for host approval...'
                              : 'درخواست صحبت ارسال شد — در انتظار تایید میزبان...'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleCancelGuestRequest}
                          className={`px-3 py-1.5 rounded-full border text-[11px] font-semibold cursor-pointer ${panelBg}`}
                        >
                          {isEn ? 'Cancel Request' : 'لغو درخواست'}
                        </button>
                      </div>
                    ) : stream.allowGuestRequests === false ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 opacity-80">
                        <div className="flex items-center gap-2 min-w-0">
                          <MicOff className="w-4 h-4 text-rose-500 shrink-0" />
                          <span className={`text-xs font-semibold truncate ${mutedText}`}>
                            {isEn
                              ? 'Guest mic requests are disabled by the host'
                              : 'درخواست میکروفون توسط میزبان غیرفعال شده است'}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-500/20 text-slate-400 text-[11px] font-bold cursor-not-allowed"
                        >
                          <MicOff className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Requests Off' : 'درخواست بسته'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Mic className="w-4 h-4 text-violet-500 shrink-0" />
                          <span className="text-xs font-semibold truncate">
                            {isEn
                              ? 'Want to join the conversation?'
                              : 'می‌خواهید روی خط زنده صحبت کنید؟'}
                          </span>
                          {isAuthenticated && (
                            <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">
                              <ShieldCheck className="w-3 h-3" />
                              <span>{isEn ? 'Verified' : 'کاربر مجاز'}</span>
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!broadcasterOnline || guestBusy}
                          onClick={handleRequestGuestMic}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          <Hand className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Request Mic' : 'درخواست میکروفون'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Podcast Live Polls Card (visible to listeners during live & in replay) */}
                {isPodcast && polls.length > 0 && (
                  <ListenerLivePollCard
                    isLightMode={isLightMode}
                    isEn={isEn}
                    isRtl={isRtl}
                    polls={polls}
                    isStreamLive={stream.status === 'live'}
                    votingOptionKey={votingOptionKey}
                    pollError={pollError}
                    onVote={handleVotePoll}
                  />
                )}

                {/* Live Emoji Reactions Bar below player */}
                {stream.status === 'live' && stream.allowReactions !== false && (
                  <div className={`px-3 py-2 rounded-2xl border flex items-center justify-between gap-2 overflow-x-auto ${cardBg}`}>
                    <span className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${mutedText}`}>
                      {isEn ? 'React:' : 'واکنش سریع:'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(stream.allowedReactions?.length ? stream.allowedReactions : DEFAULT_LIVE_REACTIONS).map(
                        (emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleSendReaction(emoji)}
                            className={`w-9 h-9 rounded-xl border text-lg flex items-center justify-center transition transform hover:scale-110 active:scale-125 cursor-pointer shrink-0 ${
                              isLightMode
                                ? 'bg-white border-slate-200 hover:bg-rose-50 hover:border-rose-300'
                                : 'bg-white/[0.05] border-white/10 hover:bg-rose-500/20 hover:border-rose-500/40'
                            }`}
                            title={isEn ? 'Send reaction' : 'ارسال واکنش'}
                          >
                            {emoji}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}

                {/* Actions & Info */}
                <div className={`p-3.5 rounded-2xl border space-y-2.5 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Users className={`w-4 h-4 ${stream.streamKind === 'podcast' ? 'text-violet-500' : 'text-rose-500'}`} />
                        <span className="tabular-nums">{viewerCount}</span>
                        <span className={mutedText}>
                          {stream.streamKind === 'podcast'
                            ? isEn ? 'listening' : 'در حال شنیدن'
                            : isEn ? 'watching' : 'در حال تماشا'}
                        </span>
                      </span>
                      <span className={`inline-flex items-center gap-1 tabular-nums ${mutedText}`}>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{stream.totalViews}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isEndedWithReplay &&
                        (isPodcast ? (
                          <AudioDownloadFormatMenu
                            streamId={stream.id}
                            isEn={isEn}
                            isLightMode={isLightMode}
                            recordingMime={stream.recordingMime}
                          />
                        ) : (
                          <a
                            href={replayDownloadUrl}
                            download={`live-${stream.id}.${stream.recordingMime?.toLowerCase().includes('mp4') ? 'mp4' : 'webm'}`}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600/15 hover:bg-emerald-600 text-emerald-500 hover:text-white text-xs font-bold transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Download Video' : 'دانلود ویدیو'}</span>
                          </a>
                        ))}
                      {stream.allowLikes && stream.status === 'live' && (
                        <button
                          type="button"
                          onClick={() => void handleLike()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-600/15 hover:bg-rose-600 text-rose-500 hover:text-white text-xs font-bold transition cursor-pointer tabular-nums"
                        >
                          <Heart className="w-3.5 h-3.5 fill-current" />
                          <span>{likesCount}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleShare()}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-semibold cursor-pointer ${panelBg}`}
                      >
                        {copiedLink ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedLink
                            ? isEn
                              ? 'Copied'
                              : 'کپی شد'
                            : isEn
                            ? 'Share'
                            : 'اشتراک‌گذاری'}
                        </span>
                      </button>
                    </div>
                  </div>
                  {stream.description && (
                    <p className={`text-xs leading-relaxed whitespace-pre-wrap ${mutedText}`}>
                      {stream.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Live Chat Panel */}
              <div className={`lg:col-span-4 rounded-2xl border flex flex-col h-[360px] lg:h-[490px] overflow-hidden ${cardBg}`}>
                <div
                  className={`px-3.5 py-2.5 border-b flex items-center justify-between text-xs font-bold ${
                    isLightMode ? 'border-slate-200' : 'border-white/10'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className={`w-4 h-4 ${isPodcast ? 'text-violet-500' : 'text-rose-500'}`} />
                    <span>{isEn ? 'Live Chat' : 'چت زنده'}</span>
                  </span>
                  <span className={`tabular-nums ${mutedText}`}>{chatMessages.length}</span>
                </div>

                <div ref={chatListRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2.5">
                  {!stream.allowChat ? (
                    <div className={`text-center text-xs py-12 ${mutedText}`}>
                      {isEn ? 'Chat is disabled for this broadcast.' : 'چت برای این پخش زنده غیرفعال است.'}
                    </div>
                  ) : chatMessages.length === 0 ? (
                    <div className={`text-center text-xs py-12 ${mutedText}`}>
                      {isEn ? 'Be the first to say hello!' : 'اولین نفری باشید که پیام می‌دهد!'}
                    </div>
                  ) : (
                    chatMessages.map((msg) => (
                      <div key={msg.id} className="text-xs leading-relaxed">
                        <span
                          className={`font-bold me-1.5 ${
                            msg.isHost
                              ? isPodcast
                                ? 'text-violet-500'
                                : 'text-rose-500'
                              : isLightMode
                              ? 'text-slate-900'
                              : 'text-zinc-100'
                          }`}
                        >
                          {msg.senderName}
                          {msg.isHost && (
                            <span
                              className={`ms-1 px-1.5 py-0.5 rounded text-white text-[9px] font-bold ${
                                isPodcast ? 'bg-violet-600' : 'bg-rose-600'
                              }`}
                            >
                              {isEn ? 'HOST' : 'میزبان'}
                            </span>
                          )}
                        </span>
                        <span className={isLightMode ? 'text-slate-700' : 'text-zinc-300'}>
                          {msg.text}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {stream.allowChat && stream.status === 'live' && (
                  <form
                    onSubmit={handleSendChat}
                    className={`p-3 border-t space-y-2.5 ${
                      isLightMode ? 'border-slate-200 bg-slate-50/60' : 'border-white/10 bg-white/[0.02]'
                    }`}
                  >
                    {!isAuthenticated ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label
                            htmlFor={`live-guest-name-${stream.id}`}
                            className={`text-[10px] font-semibold inline-flex items-center gap-1 ${mutedText}`}
                          >
                            <User className="w-3 h-3 text-rose-500" />
                            <span>{isEn ? 'Your Name' : 'نام شما'}</span>
                          </label>
                          <input
                            id={`live-guest-name-${stream.id}`}
                            type="text"
                            value={guestName}
                            onChange={(e) => setGuestName(e.target.value)}
                            maxLength={50}
                            placeholder={isEn ? 'e.g. Ali Rezaei' : 'مثلاً: علی رضایی'}
                            className={`w-full h-8 px-2.5 rounded-lg border text-[11px] focus:outline-none ${inputCls}`}
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor={`live-viewer-ip-${stream.id}`}
                            className={`text-[10px] font-semibold inline-flex items-center gap-1 ${mutedText}`}
                          >
                            <Globe className="w-3 h-3 text-sky-500" />
                            <span>{isEn ? 'Your System IP' : 'آدرس IP سیستم شما'}</span>
                          </label>
                          <input
                            id={`live-viewer-ip-${stream.id}`}
                            type="text"
                            readOnly
                            dir="ltr"
                            value={viewerIp || '—'}
                            title={isEn ? 'Your detected IP address (read-only)' : 'آدرس IP شناسایی‌شده سیستم شما (فقط خواندنی)'}
                            className={`w-full h-8 px-2.5 rounded-lg border text-[11px] font-mono select-all cursor-default focus:outline-none ${
                              isLightMode
                                ? 'bg-slate-100 border-slate-300 text-slate-600'
                                : 'bg-white/[0.05] border-white/10 text-sky-300'
                            }`}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`live-viewer-ip-auth-${stream.id}`}
                          className={`text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 ${mutedText}`}
                        >
                          <Globe className="w-3 h-3 text-sky-500" />
                          <span>{isEn ? 'Your IP:' : 'آدرس IP شما:'}</span>
                        </label>
                        <input
                          id={`live-viewer-ip-auth-${stream.id}`}
                          type="text"
                          readOnly
                          dir="ltr"
                          value={viewerIp || '—'}
                          className={`w-40 h-7 px-2 rounded-lg border text-[10px] font-mono text-center select-all cursor-default focus:outline-none ${
                            isLightMode
                              ? 'bg-slate-100 border-slate-300 text-slate-600'
                              : 'bg-white/[0.05] border-white/10 text-sky-300'
                          }`}
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label
                        htmlFor={`live-chat-msg-${stream.id}`}
                        className={`text-[10px] font-semibold inline-flex items-center gap-1 ${mutedText}`}
                      >
                        <MessageSquare className="w-3 h-3 text-rose-500" />
                        <span>{isEn ? 'Your Message' : 'متن پیام'}</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id={`live-chat-msg-${stream.id}`}
                          type="text"
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          maxLength={500}
                          placeholder={isEn ? 'Write your message here...' : 'پیام خود را اینجا بنویسید...'}
                          className={`flex-1 h-9 px-3 rounded-lg border text-xs focus:outline-none ${inputCls}`}
                        />
                        <button
                          type="submit"
                          disabled={!chatInput.trim()}
                          className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 cursor-pointer shrink-0"
                          aria-label={isEn ? 'Send' : 'ارسال'}
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (!fullPage && typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
