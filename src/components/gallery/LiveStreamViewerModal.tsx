import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  RefreshCw,
  Loader2,
  WifiOff,
  Clock,
  Eye,
} from 'lucide-react';
import {
  buildLiveShareUrl,
  fetchLiveStreamDetail,
  formatLiveDuration,
  getLiveWsUrl,
  likeLiveStreamApi,
  LiveChatMessageDto,
  LiveStreamDto,
} from '../../services/liveApi';
import { getAuthToken } from '../../services/httpAuth';

interface LiveStreamViewerModalProps {
  streamId: string;
  initialStream?: LiveStreamDto | null;
  isAuthenticated: boolean;
  isRtl: boolean;
  isEn: boolean;
  isLightMode: boolean;
  fullPage?: boolean;
  onClose: () => void;
}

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

export const LiveStreamViewerModal: React.FC<LiveStreamViewerModalProps> = ({
  streamId,
  initialStream = null,
  isAuthenticated,
  isRtl,
  isEn,
  isLightMode,
  fullPage = false,
  onClose,
}) => {
  const [stream, setStream] = useState<LiveStreamDto | null>(initialStream);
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
  const [videoConnected, setVideoConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [likeCooldown, setLikeCooldown] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(initialStream?.durationSeconds || 0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const viewerIdRef = useRef<string>(getOrCreateViewerId());

  const closePc = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    setVideoConnected(false);
  }, []);

  const setupPeerConnection = useCallback(() => {
    closePc();
    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
    pcRef.current = pc;

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (videoRef.current && remoteStream) {
        videoRef.current.srcObject = remoteStream;
        videoRef.current
          .play()
          .then(() => {
            setVideoConnected(true);
            setAutoplayBlocked(false);
          })
          .catch(() => {
            setVideoConnected(true);
            setAutoplayBlocked(true);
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
        setVideoConnected(true);
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        setVideoConnected(false);
      }
    };

    return pc;
  }, [closePc, streamId]);

  const requestReconnect = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      closePc();
      ws.send(JSON.stringify({ type: 'webrtc:request_offer', streamId }));
    }
  }, [closePc, streamId]);

  useEffect(() => {
    let active = true;

    const loadAndConnect = async () => {
      try {
        const detail = await fetchLiveStreamDetail(streamId);
        if (!active) return;
        setStream(detail.stream);
        setViewerCount(detail.stream.viewerCount);
        setLikesCount(detail.stream.likesCount);
        setBroadcasterOnline(detail.stream.broadcasterOnline);
        setChatMessages(detail.chatMessages || []);
        setElapsedSeconds(detail.stream.durationSeconds || 0);
        if (detail.iceServers?.length) {
          iceServersRef.current = detail.iceServers;
        }
        setLoading(false);
      } catch (err: any) {
        if (!active) return;
        setError(err?.message || (isEn ? 'Failed to load live stream.' : 'خطا در دریافت اطلاعات پخش زنده.'));
        setLoading(false);
        return;
      }

      const ws = new WebSocket(getLiveWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'viewer:join',
            streamId,
            viewerId: viewerIdRef.current,
            displayName: guestName.trim() || undefined,
            token: getAuthToken(),
          })
        );
      };

      ws.onmessage = async (ev) => {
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
          setViewerCount(msg.stream.viewerCount);
          setLikesCount(msg.stream.likesCount);
          setBroadcasterOnline(msg.stream.broadcasterOnline);
          if (Array.isArray(msg.chatMessages)) {
            setChatMessages(msg.chatMessages);
          }
          return;
        }
        if (msg.type === 'broadcaster:ready') {
          setBroadcasterOnline(true);
          ws.send(JSON.stringify({ type: 'webrtc:request_offer', streamId }));
          return;
        }
        if (msg.type === 'broadcaster:offline') {
          setBroadcasterOnline(false);
          closePc();
          return;
        }
        if (msg.type === 'webrtc:offer' && msg.sdp) {
          const pc = setupPeerConnection();
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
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
        if (msg.type === 'webrtc:ice' && msg.candidate && pcRef.current) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {}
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
        if (msg.type === 'live:updated' && msg.stream) {
          setStream(msg.stream);
          return;
        }
        if (msg.type === 'live:ended' && msg.stream) {
          setStream(msg.stream);
          setBroadcasterOnline(false);
          closePc();
          return;
        }
        if (msg.type === 'chat:message' && msg.message) {
          setChatMessages((prev) =>
            prev.some((m) => m.id === msg.message.id) ? prev : [...prev.slice(-199), msg.message]
          );
        }
      };
    };

    void loadAndConnect();

    return () => {
      active = false;
      closePc();
      if (wsRef.current) {
        try {
          if (wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'viewer:leave', streamId }));
          }
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamId]);

  // Live duration ticker
  useEffect(() => {
    if (!stream || stream.status !== 'live') return;
    const startMs = new Date(stream.startedAt).getTime();
    const tick = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [stream]);

  // Scroll chat to newest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) {
      videoRef.current.muted = next;
      if (!next) {
        videoRef.current.play().catch(() => {});
        setAutoplayBlocked(false);
      }
    }
  };

  const handleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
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

  const panelBg = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0d1118] border-white/10 text-slate-100';
  const cardBg = isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.04] border-white/10';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-rose-500'
    : 'bg-slate-950/70 border-white/15 text-white focus:border-rose-500';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  const wrapperCls = fullPage
    ? `min-h-screen w-full flex flex-col ${isLightMode ? 'bg-slate-50 text-slate-900' : 'bg-[#060911] text-slate-100'}`
    : 'fixed inset-0 z-[10550] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto';

  const shellCls = fullPage
    ? `w-full max-w-7xl mx-auto flex-1 flex flex-col p-3 sm:p-5 gap-4`
    : `w-full max-w-6xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[95vh] ${panelBg}`;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className={wrapperCls}>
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
                stream?.status === 'live' ? 'bg-rose-600' : 'bg-zinc-600'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${stream?.status === 'live' ? 'animate-pulse' : ''}`} />
              <span>
                {stream?.status === 'live'
                  ? isEn
                    ? 'LIVE'
                    : 'زنده'
                  : isEn
                  ? 'ENDED'
                  : 'پایان‌یافته'}
              </span>
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                {stream?.title || (isEn ? 'Live Broadcast' : 'پخش زنده')}
              </h2>
              {stream && (
                <p className={`text-[11px] truncate ${mutedText}`}>
                  {stream.categoryName} · {stream.hostFullName}
                </p>
              )}
            </div>
          </div>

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

        {/* Content */}
        <div className={`flex-1 min-h-0 overflow-y-auto ${fullPage ? '' : 'p-3 sm:p-4'}`}>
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
                  className="relative aspect-video rounded-2xl overflow-hidden bg-black border border-white/10"
                >
                  <video
                    ref={videoRef}
                    autoPlay
                    muted={muted}
                    playsInline
                    className={`w-full h-full object-contain ${videoConnected ? 'opacity-100' : 'opacity-0'}`}
                  />

                  {/* Preview / Status Fallback Overlay */}
                  {!videoConnected && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 text-white">
                      {stream.previewImageDataUrl && (
                        <img
                          src={stream.previewImageDataUrl}
                          alt={stream.title}
                          className="absolute inset-0 w-full h-full object-cover opacity-35 blur-[2px]"
                        />
                      )}
                      <div className="relative z-10 flex flex-col items-center gap-3 p-5 text-center">
                        {stream.status === 'ended' ? (
                          <>
                            <Radio className="w-10 h-10 text-zinc-400" />
                            <div className="text-sm font-bold">
                              {isEn ? 'This live stream has ended' : 'این پخش زنده به پایان رسیده است'}
                            </div>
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
                            <Loader2 className="w-8 h-8 animate-spin text-rose-500" />
                            <div className="text-xs sm:text-sm">
                              {isEn ? 'Establishing live video feed...' : 'در حال برقراری تصویر زنده...'}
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

                  {/* Unmute overlay if autoplay was blocked */}
                  {autoplayBlocked && videoConnected && (
                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.muted = false;
                          videoRef.current.play().catch(() => {});
                        }
                        setMuted(false);
                        setAutoplayBlocked(false);
                      }}
                      className="absolute inset-0 m-auto w-fit h-fit px-4 py-2.5 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-2 shadow-xl cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>{isEn ? 'Tap to play live audio' : 'برای پخش صدا کلیک کنید'}</span>
                    </button>
                  )}

                  {/* Player bottom controls */}
                  {stream.status === 'live' && (
                    <div className="absolute bottom-0 inset-x-0 px-3 py-2 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-center justify-between gap-2 text-white">
                      <div className="flex items-center gap-2 text-xs tabular-nums">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 font-bold text-[10px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          <span>LIVE</span>
                        </span>
                        <span>{formatLiveDuration(elapsedSeconds)}</span>
                        <span className="inline-flex items-center gap-1 text-white/85">
                          <Users className="w-3.5 h-3.5" />
                          <span>{viewerCount}</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={requestReconnect}
                          title={isEn ? 'Reconnect video' : 'اتصال مجدد'}
                          className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleMute}
                          title={muted ? (isEn ? 'Unmute' : 'باصدا') : isEn ? 'Mute' : 'بی‌صدا'}
                          className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                        >
                          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={handleFullscreen}
                          title={isEn ? 'Fullscreen' : 'تمام‌صفحه'}
                          className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                        >
                          <Maximize className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Actions & Info */}
                <div className={`p-3.5 rounded-2xl border space-y-2.5 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Users className="w-4 h-4 text-rose-500" />
                        <span className="tabular-nums">{viewerCount}</span>
                        <span className={mutedText}>
                          {isEn ? 'watching' : 'در حال تماشا'}
                        </span>
                      </span>
                      <span className={`inline-flex items-center gap-1 tabular-nums ${mutedText}`}>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{stream.totalViews}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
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
                    <MessageSquare className="w-4 h-4 text-rose-500" />
                    <span>{isEn ? 'Live Chat' : 'چت زنده'}</span>
                  </span>
                  <span className={`tabular-nums ${mutedText}`}>{chatMessages.length}</span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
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
                              ? 'text-rose-500'
                              : isLightMode
                              ? 'text-slate-900'
                              : 'text-zinc-100'
                          }`}
                        >
                          {msg.senderName}
                          {msg.isHost && (
                            <span className="ms-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold">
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
                  <div ref={chatEndRef} />
                </div>

                {stream.allowChat && stream.status === 'live' && (
                  <form
                    onSubmit={handleSendChat}
                    className={`p-2.5 border-t space-y-2 ${
                      isLightMode ? 'border-slate-200' : 'border-white/10'
                    }`}
                  >
                    {!isAuthenticated && (
                      <input
                        type="text"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        maxLength={50}
                        placeholder={isEn ? 'Your name (optional)' : 'نام نمایشی شما (اختیاری)'}
                        className={`w-full h-8 px-2.5 rounded-lg border text-[11px] focus:outline-none ${inputCls}`}
                      />
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        maxLength={500}
                        placeholder={isEn ? 'Say something...' : 'پیام خود را بنویسید...'}
                        className={`flex-1 h-9 px-3 rounded-lg border text-xs focus:outline-none ${inputCls}`}
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim()}
                        className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 cursor-pointer"
                        aria-label={isEn ? 'Send' : 'ارسال'}
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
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
};
