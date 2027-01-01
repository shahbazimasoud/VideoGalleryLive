import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Radio,
  X,
  Camera,
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  SwitchCamera,
  MonitorUp,
  Smartphone,
  Laptop,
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
  UploadCloud,
} from 'lucide-react';
import {
  buildLiveShareUrl,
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
  getQualityVideoDimensions,
  listConnectedMediaDevices,
  LiveChannelOption,
  LiveChatMessageDto,
  LiveQualityPreset,
  LiveStreamDto,
  LiveStreamVisibility,
  MediaDeviceOption,
  publishLiveStreamApi,
  updateLiveStreamApi,
  WS_BIN_FRAME_JPEG,
  WS_BIN_MSE_CHUNK,
  WS_BIN_MSE_INIT,
  WS_BIN_RECORD_CHUNK,
} from '../../services/liveApi';
import { getAuthToken } from '../../services/httpAuth';
import { FloatingReactionItem, FloatingReactionsOverlay, ReactionPicker } from './LiveReactions';
import { useScrollLock } from '../../utils/useScrollLock';

interface GoLiveStudioModalProps {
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

interface IosSwitchRowProps {
  checked: boolean;
  disabled?: boolean;
  loading?: boolean;
  isLightMode: boolean;
  activeTrackClass?: string;
  activeIconClass: string;
  inactiveIconClass?: string;
  icon: React.ReactNode;
  label: string;
  statusText: string;
  onToggle: () => void;
}

const IosSwitchRow: React.FC<IosSwitchRowProps> = ({
  checked,
  disabled = false,
  loading = false,
  isLightMode,
  activeTrackClass = 'bg-emerald-500',
  activeIconClass,
  inactiveIconClass,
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
    className={`group w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-start transition-all duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
      isLightMode
        ? 'bg-white border-slate-200/90 hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
        : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.07] hover:border-white/20'
    }`}
  >
    <div className="flex items-center gap-2.5 min-w-0">
      <span
        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
          checked
            ? activeIconClass
            : inactiveIconClass ||
              (isLightMode
                ? 'bg-slate-100 text-slate-400'
                : 'bg-white/10 text-zinc-400')
        }`}
      >
        {icon}
      </span>
      <div className="min-w-0 leading-tight">
        <div
          className={`text-xs font-semibold truncate ${
            isLightMode ? 'text-slate-800' : 'text-zinc-100'
          }`}
        >
          {label}
        </div>
        <div
          className={`text-[10px] font-medium mt-0.5 truncate ${
            checked
              ? isLightMode
                ? 'text-emerald-600'
                : 'text-emerald-400'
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
      className={`relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 ease-out shadow-inner ${
        checked
          ? activeTrackClass
          : isLightMode
          ? 'bg-slate-300/90'
          : 'bg-zinc-600/80'
      }`}
    >
      <span
        className={`pointer-events-none flex h-[22px] w-[22px] items-center justify-center rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.22)] ring-1 ring-black/5 transition-transform duration-200 ease-out ${
          checked ? 'translate-x-[20px]' : 'translate-x-0'
        }`}
      >
        {loading && (
          <Loader2 className="w-3 h-3 animate-spin text-slate-500" />
        )}
      </span>
    </span>
  </button>
);

export const GoLiveStudioModal: React.FC<GoLiveStudioModalProps> = ({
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

  // Form settings
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [visibility, setVisibility] = useState<LiveStreamVisibility>('public');
  const [showOnHome, setShowOnHome] = useState(true);
  const [qualityPreset, setQualityPreset] = useState<LiveQualityPreset>('720p');
  const [allowChat, setAllowChat] = useState(true);
  const [allowLikes, setAllowLikes] = useState(true);
  const [allowReactions, setAllowReactions] = useState(true);
  const [allowedReactions, setAllowedReactions] = useState<string[]>([...DEFAULT_LIVE_REACTIONS]);
  const [showReactionSettings, setShowReactionSettings] = useState(false);
  const [settingsSavingKey, setSettingsSavingKey] = useState<string | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const settingsNoticeTimerRef = useRef<number | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReactionItem[]>([]);
  const [recordLocally, setRecordLocally] = useState(false);

  // Media devices & controls
  const [cameras, setCameras] = useState<MediaDeviceOption[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [selectedMicId, setSelectedMicId] = useState('');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [previewReady, setPreviewReady] = useState(false);

  // Live session state
  const [activeStream, setActiveStream] = useState<LiveStreamDto | null>(null);
  const [endedSummary, setEndedSummary] = useState<LiveStreamDto | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [peakViewers, setPeakViewers] = useState(0);
  const [likesCount, setLikesCount] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [chatMessages, setChatMessages] = useState<LiveChatMessageDto[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedExt, setRecordedExt] = useState('webm');
  const [formError, setFormError] = useState<string | null>(null);
  const [endingBusy, setEndingBusy] = useState(false);
  const [publishingBusy, setPublishingBusy] = useState(false);
  const [publishedVideoId, setPublishedVideoId] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [showEndConfirm, setShowEndConfirm] = useState(false);

  // Refs for cleanup & live media relay
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>([]);
  const useRelayOnlyRef = useRef(false);
  const activeStreamIdRef = useRef<string | null>(null);
  const broadcasterKeyRef = useRef<string>('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const serverRecorderRef = useRef<MediaRecorder | null>(null);
  const serverRecordStoppedPromiseRef = useRef<Promise<void> | null>(null);
  const relayDemandRef = useRef(false);
  const fallbackNeededRef = useRef(false);
  const relayRecorderRef = useRef<MediaRecorder | null>(null);
  const relayFrameIntervalRef = useRef<number | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameEncodingRef = useRef(false);
  const startRelayStreamingRef = useRef<() => void>(() => {});
  const startServerRecordingRef = useRef<(stream: MediaStream, ws: WebSocket, streamId: string) => void>(() => {});
  const frameIntervalRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const switchingDeviceRef = useRef(false);

  const stopAllTracks = useCallback(() => {
    if (screenTrackRef.current) {
      try {
        screenTrackRef.current.stop();
      } catch {}
      screenTrackRef.current = null;
    }
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) {
        try {
          t.stop();
        } catch {}
      }
      localStreamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setPreviewReady(false);
    setScreenSharing(false);
  }, []);

  const stopRelayStreaming = useCallback(() => {
    if (relayFrameIntervalRef.current !== null) {
      window.clearInterval(relayFrameIntervalRef.current);
      relayFrameIntervalRef.current = null;
    }
    const rRec = relayRecorderRef.current;
    relayRecorderRef.current = null;
    if (rRec && rRec.state !== 'inactive') {
      try {
        rRec.ondataavailable = null;
        rRec.stop();
      } catch {}
    }
  }, []);

  const sendBinaryWithPrefix = useCallback(
    async (ws: WebSocket, prefix: number, blob: Blob, maxBuffered: number): Promise<void> => {
      if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > maxBuffered) return;
      const arr = new Uint8Array(await blob.arrayBuffer());
      if (arr.byteLength === 0 || ws.readyState !== WebSocket.OPEN) return;
      const packet = new Uint8Array(arr.byteLength + 1);
      packet[0] = prefix;
      packet.set(arr, 1);
      try {
        ws.send(packet.buffer);
      } catch {}
    },
    []
  );

  const sendRelayMotionFrame = useCallback(() => {
    const video = previewVideoRef.current;
    const ws = wsRef.current;
    const streamId = activeStreamIdRef.current;
    if (!video || !ws || ws.readyState !== WebSocket.OPEN || !streamId) return;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    if (frameEncodingRef.current) return;
    if (ws.bufferedAmount > 1_200_000) return; // allow fallback frames alongside 0x04 recording uploads
    try {
      const congested = ws.bufferedAmount > 300_000;
      const targetW = congested ? 360 : qualityPreset === '360p' ? 420 : 480;
      const targetH = Math.max(180, Math.round((video.videoHeight / video.videoWidth) * targetW));
      const jpegQuality = congested ? 0.38 : 0.48;
      let canvas = captureCanvasRef.current;
      if (!canvas) {
        canvas = document.createElement('canvas');
        captureCanvasRef.current = canvas;
      }
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      frameEncodingRef.current = true;
      canvas.toBlob(
        (blob) => {
          frameEncodingRef.current = false;
          if (!blob || blob.size === 0 || blob.size > 275_000) return;
          const activeWs = wsRef.current;
          if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
          void sendBinaryWithPrefix(activeWs, WS_BIN_FRAME_JPEG, blob, 1_200_000);
        },
        'image/jpeg',
        jpegQuality
      );
    } catch {
      frameEncodingRef.current = false;
    }
  }, [qualityPreset, sendBinaryWithPrefix]);

  const startRelayStreaming = useCallback(() => {
    // Only send lightweight JPEG fallback frames (~7.5 fps) when the server reports
    // at least one viewer whose browser cannot play MSE (e.g. iOS Safari or stalled decode).
    // Healthy MSE viewers receive the single 0x04 recording stream with zero extra overhead.
    if (!fallbackNeededRef.current) {
      stopRelayStreaming();
      return;
    }
    if (relayFrameIntervalRef.current !== null) return;
    sendRelayMotionFrame();
    relayFrameIntervalRef.current = window.setInterval(sendRelayMotionFrame, 130);
  }, [sendRelayMotionFrame, stopRelayStreaming]);

  useEffect(() => {
    startRelayStreamingRef.current = startRelayStreaming;
  }, [startRelayStreaming]);

  const closeAllPeerConnections = useCallback(() => {
    for (const pc of peerConnectionsRef.current.values()) {
      try {
        pc.close();
      } catch {}
    }
    peerConnectionsRef.current.clear();
    pendingIceRef.current.clear();
  }, []);

  const stopServerRecording = useCallback(async (): Promise<void> => {
    const rec = serverRecorderRef.current;
    serverRecorderRef.current = null;
    if (!rec) return;
    const waitPromise = serverRecordStoppedPromiseRef.current;
    serverRecordStoppedPromiseRef.current = null;
    if (rec.state !== 'inactive') {
      try {
        rec.requestData?.();
      } catch {}
      try {
        rec.stop();
      } catch {}
      if (waitPromise) {
        await Promise.race([
          waitPromise,
          new Promise<void>((resolve) => window.setTimeout(resolve, 650)),
        ]);
      } else {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
      }
    }
  }, []);

  const startServerRecording = useCallback(
    (stream: MediaStream, ws: WebSocket, streamId: string) => {
      if (serverRecorderRef.current && serverRecorderRef.current.state !== 'inactive') return;
      if (typeof MediaRecorder === 'undefined') {
        fallbackNeededRef.current = true;
        startRelayStreamingRef.current();
        return;
      }

      const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
      const mimeCandidates = hasAudio
        ? [
            { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
            { mime: 'video/webm;codecs=vp8', ext: 'webm' },
            { mime: 'video/webm', ext: 'webm' },
            { mime: 'video/mp4', ext: 'mp4' },
          ]
        : [
            { mime: 'video/webm;codecs=vp8', ext: 'webm' },
            { mime: 'video/webm', ext: 'webm' },
            { mime: 'video/mp4', ext: 'mp4' },
          ];
      let chosen: { mime: string; ext: string } | null = null;
      for (const c of mimeCandidates) {
        try {
          if (MediaRecorder.isTypeSupported?.(c.mime)) {
            chosen = c;
            break;
          }
        } catch {}
      }

      const videoBps = qualityPreset === '360p' ? 320_000 : qualityPreset === '480p' ? 520_000 : 780_000;
      const baseOpts: MediaRecorderOptions = {
        videoBitsPerSecond: videoBps,
        ...(hasAudio ? { audioBitsPerSecond: 64_000 } : {}),
        ...(chosen ? { mimeType: chosen.mime } : {}),
      };

      // Cascade constructor options so non-standard videoKeyFrameIntervalDuration
      // or strict mime checks can never silently leave viewers with zero video chunks.
      let rec: MediaRecorder | null = null;
      const attempts: Array<() => MediaRecorder> = [
        () =>
          new MediaRecorder(stream, {
            ...baseOpts,
            videoKeyFrameIntervalDuration: 2000,
          } as MediaRecorderOptions),
        () => new MediaRecorder(stream, baseOpts),
        ...(chosen ? [() => new MediaRecorder(stream, { mimeType: chosen!.mime })] : []),
        () => new MediaRecorder(stream),
      ];
      for (const makeRec of attempts) {
        try {
          rec = makeRec();
          break;
        } catch {}
      }
      if (!rec) {
        console.warn('[GoLive] MediaRecorder could not be created; falling back to JPEG relay.');
        fallbackNeededRef.current = true;
        startRelayStreamingRef.current();
        return;
      }

      const effectiveMime = rec.mimeType || chosen?.mime || 'video/webm';
      const effectiveExt = effectiveMime.toLowerCase().includes('mp4') ? 'mp4' : 'webm';

      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'broadcaster:recording_meta',
              streamId,
              mime: effectiveMime,
              ext: effectiveExt,
            })
          );
        }
        let resolveStopped: (() => void) | null = null;
        serverRecordStoppedPromiseRef.current = new Promise<void>((resolve) => {
          resolveStopped = resolve;
        });
        rec.ondataavailable = (ev) => {
          if (!ev.data || ev.data.size === 0) return;
          const activeWs = wsRef.current;
          if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
          try {
            // Synchronous Blob send preserves strict WebM/MP4 chunk ordering without dropping bytes
            activeWs.send(new Blob([new Uint8Array([WS_BIN_RECORD_CHUNK]), ev.data]));
          } catch {}
        };
        rec.onerror = () => {
          console.warn('[GoLive] MediaRecorder error; enabling JPEG fallback for viewers.');
          fallbackNeededRef.current = true;
          startRelayStreamingRef.current();
        };
        rec.onstop = () => {
          resolveStopped?.();
        };
        rec.start(450);
        serverRecorderRef.current = rec;
      } catch (err) {
        console.warn('[GoLive] MediaRecorder start failed:', err);
        fallbackNeededRef.current = true;
        startRelayStreamingRef.current();
      }
    },
    [qualityPreset]
  );

  useEffect(() => {
    startServerRecordingRef.current = startServerRecording;
  }, [startServerRecording]);

  const clearTimersAndWs = useCallback(() => {
    relayDemandRef.current = false;
    fallbackNeededRef.current = false;
    stopRelayStreaming();
    const sRec = serverRecorderRef.current;
    serverRecorderRef.current = null;
    if (sRec && sRec.state !== 'inactive') {
      try {
        sRec.stop();
      } catch {}
    }
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (settingsNoticeTimerRef.current !== null) {
      window.clearTimeout(settingsNoticeTimerRef.current);
      settingsNoticeTimerRef.current = null;
    }
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      } catch {}
    }
    setWsConnected(false);
  }, [stopRelayStreaming]);

  const stopRecordingAndPrepareDownload = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    if (rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {}
    }
  }, []);

  const replaceOutgoingVideoTrack = useCallback(async (newTrack: MediaStreamTrack | null) => {
    if (!newTrack) return;
    for (const pc of peerConnectionsRef.current.values()) {
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        try {
          await sender.replaceTrack(newTrack);
        } catch {}
      }
    }
  }, []);

  const replaceOutgoingAudioTrack = useCallback(async (newTrack: MediaStreamTrack | null) => {
    if (!newTrack) return;
    for (const pc of peerConnectionsRef.current.values()) {
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
      if (sender) {
        try {
          await sender.replaceTrack(newTrack);
        } catch {}
      }
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await listConnectedMediaDevices(isEn);
      setCameras(list.cameras);
      setMicrophones(list.microphones);
      if (list.cameras.length > 0) {
        setSelectedCameraId((prev) =>
          prev && list.cameras.some((c) => c.deviceId === prev) ? prev : list.cameras[0].deviceId
        );
      }
      if (list.microphones.length > 0) {
        setSelectedMicId((prev) =>
          prev && list.microphones.some((m) => m.deviceId === prev) ? prev : list.microphones[0].deviceId
        );
      }
    } catch {}
  }, [isEn]);

  const startLocalPreview = useCallback(
    async (opts?: { cameraId?: string; micId?: string; facing?: 'user' | 'environment'; preset?: LiveQualityPreset }) => {
      const supportErr = getMediaSupportError(isEn);
      if (supportErr) {
        setMediaError(supportErr);
        return null;
      }
      if (switchingDeviceRef.current) return null;
      switchingDeviceRef.current = true;
      setMediaError(null);

      try {
        const preset = opts?.preset || qualityPreset;
        const dims = getQualityVideoDimensions(preset);
        const camId = opts?.cameraId !== undefined ? opts.cameraId : selectedCameraId;
        const micId = opts?.micId !== undefined ? opts.micId : selectedMicId;
        const facing = opts?.facing || facingMode;

        const videoConstraint: MediaTrackConstraints = {
          ...dims,
          ...(deviceKind === 'mobile' && !camId
            ? { facingMode: { ideal: facing } }
            : camId
            ? { deviceId: { exact: camId } }
            : { facingMode: { ideal: facing } }),
        };

        const audioConstraint: MediaTrackConstraints | boolean = micId
          ? { deviceId: { exact: micId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraint,
            audio: audioConstraint,
          });
        } catch {
          // Graceful fallback if exact deviceId failed (e.g. mobile lens switch)
          stream = await navigator.mediaDevices.getUserMedia({
            video: { ...dims, facingMode: { ideal: facing } },
            audio: true,
          });
        }

        const prevStream = localStreamRef.current;
        const newVideoTrack = stream.getVideoTracks()[0] || null;
        const newAudioTrack = stream.getAudioTracks()[0] || null;

        if (newAudioTrack) newAudioTrack.enabled = !micMuted;
        if (newVideoTrack) newVideoTrack.enabled = !cameraOff;

        localStreamRef.current = stream;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
        setPreviewReady(true);

        // Hot-swap tracks on active peer connections & restart server recorder so viewers never freeze on stopped tracks
        if (activeStreamIdRef.current) {
          if (newVideoTrack) await replaceOutgoingVideoTrack(newVideoTrack);
          if (newAudioTrack) await replaceOutgoingAudioTrack(newAudioTrack);
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            const activeId = activeStreamIdRef.current;
            const activeWs = wsRef.current;
            void stopServerRecording().then(() => {
              if (activeStreamIdRef.current === activeId && wsRef.current === activeWs && activeWs.readyState === WebSocket.OPEN) {
                startServerRecordingRef.current(stream, activeWs, activeId);
              }
            });
          }
          if (fallbackNeededRef.current) {
            window.setTimeout(() => startRelayStreamingRef.current(), 120);
          }
        }

        if (screenTrackRef.current) {
          try {
            screenTrackRef.current.stop();
          } catch {}
          screenTrackRef.current = null;
          setScreenSharing(false);
        }

        if (prevStream && prevStream !== stream) {
          for (const t of prevStream.getTracks()) {
            try {
              t.stop();
            } catch {}
          }
        }

        await refreshDevices();
        return stream;
      } catch (err: any) {
        const msg =
          err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
            ? isEn
              ? 'Camera/microphone permission was denied. Please allow access in your browser settings.'
              : 'دسترسی به دوربین یا میکروفون رد شد. لطفاً در تنظیمات مرورگر اجازه دسترسی را فعال کنید.'
            : err?.name === 'NotFoundError'
            ? isEn
              ? 'No camera or microphone was detected on this device.'
              : 'هیچ دوربین یا میکروفونی روی این دستگاه شناسایی نشد.'
            : isEn
            ? `Unable to access camera: ${err?.message || 'Unknown error'}`
            : `امکان اتصال به دوربین وجود ندارد: ${err?.message || 'خطای نامشخص'}`;
        setMediaError(msg);
        return null;
      } finally {
        switchingDeviceRef.current = false;
      }
    },
    [
      isEn,
      qualityPreset,
      selectedCameraId,
      selectedMicId,
      facingMode,
      deviceKind,
      micMuted,
      cameraOff,
      refreshDevices,
      replaceOutgoingAudioTrack,
      replaceOutgoingVideoTrack,
    ]
  );

  // Load authorized channels + start preview when modal opens
  useEffect(() => {
    if (!open) return;

    setStage('setup');
    setEndedSummary(null);
    setPublishingBusy(false);
    setPublishedVideoId(null);
    setPublishError(null);
    setActiveStream(null);
    setChatMessages([]);
    setViewerCount(0);
    setPeakViewers(0);
    setLikesCount(0);
    setElapsedSeconds(0);
    setFormError(null);
    setMediaError(null);
    setShowEndConfirm(false);
    setEndingBusy(false);
    setShowReactionSettings(false);
    setSettingsSavingKey(null);
    setSettingsNotice(null);
    setFloatingReactions([]);
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }

    if (scheduledStream) {
      setTitle(scheduledStream.title || '');
      setDescription(scheduledStream.description || '');
      setCategoryId(scheduledStream.categoryId || '');
      setVisibility(scheduledStream.visibility || 'public');
      setShowOnHome(scheduledStream.showOnHome !== false);
      setAllowChat(scheduledStream.allowChat !== false);
      setAllowLikes(scheduledStream.allowLikes !== false);
      setAllowReactions(scheduledStream.allowReactions !== false);
      if (scheduledStream.allowedReactions?.length) {
        setAllowedReactions([...scheduledStream.allowedReactions]);
      }
    }

    setLoadingChannels(true);
    fetchLiveChannels()
      .then((data) => {
        setChannels(data.channels || []);
        const preferred = scheduledStream?.categoryId || defaultCategoryId;
        if (preferred && data.channels.some((c) => c.id === preferred)) {
          setCategoryId(preferred);
        } else if (data.channels.length > 0) {
          setCategoryId((prev) =>
            prev && data.channels.some((c) => c.id === prev) ? prev : data.channels[0].id
          );
        }
      })
      .catch((err) => {
        setFormError(err?.message || (isEn ? 'Failed to load channels.' : 'خطا در دریافت لیست کانال‌ها.'));
      })
      .finally(() => setLoadingChannels(false));

    void startLocalPreview();

    const handleDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Cleanup when modal closes or unmounts
  useEffect(() => {
    if (open) return;
    stopRecordingAndPrepareDownload();
    clearTimersAndWs();
    closeAllPeerConnections();
    stopAllTracks();
    activeStreamIdRef.current = null;
    broadcasterKeyRef.current = '';
  }, [open, stopRecordingAndPrepareDownload, clearTimersAndWs, closeAllPeerConnections, stopAllTracks]);

  // Keep only the inner chat box scrolled to latest messages — never scroll the outer modal/mobile viewport
  useEffect(() => {
    const el = chatListRef.current;
    if (!el || chatMessages.length === 0) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [chatMessages.length]);

  const sendPreviewSnapshot = useCallback(() => {
    const video = previewVideoRef.current;
    const ws = wsRef.current;
    if (!video || !ws || ws.readyState !== WebSocket.OPEN || !activeStreamIdRef.current) return;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    try {
      const targetW = 480;
      const targetH = Math.max(180, Math.round((video.videoHeight / video.videoWidth) * targetW));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
      if (dataUrl.length < 240_000) {
        ws.send(
          JSON.stringify({
            type: 'broadcaster:frame',
            streamId: activeStreamIdRef.current,
            dataUrl,
          })
        );
      }
    } catch {}
  }, []);

  const createOfferForViewer = useCallback(async (viewerId: string) => {
    if (useRelayOnlyRef.current) return;
    const stream = localStreamRef.current;
    const ws = wsRef.current;
    const streamId = activeStreamIdRef.current;
    if (!stream || !ws || ws.readyState !== WebSocket.OPEN || !streamId) return;

    const existing = peerConnectionsRef.current.get(viewerId);
    if (existing) {
      try {
        existing.close();
      } catch {}
      peerConnectionsRef.current.delete(viewerId);
    }

    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
    peerConnectionsRef.current.set(viewerId, pc);

    for (const track of stream.getTracks()) {
      pc.addTrack(track, stream);
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'webrtc:ice',
            streamId,
            targetViewerId: viewerId,
            candidate: ev.candidate.toJSON(),
          })
        );
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        peerConnectionsRef.current.delete(viewerId);
        try {
          pc.close();
        } catch {}
      }
    };

    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
      await pc.setLocalDescription(offer);
      ws.send(
        JSON.stringify({
          type: 'webrtc:offer',
          streamId,
          targetViewerId: viewerId,
          sdp: offer,
        })
      );
    } catch {}
  }, []);

  const handleToggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    const stream = localStreamRef.current;
    if (stream) {
      for (const t of stream.getAudioTracks()) t.enabled = !next;
    }
  };

  const handleToggleCamera = () => {
    const next = !cameraOff;
    setCameraOff(next);
    const stream = localStreamRef.current;
    if (stream) {
      for (const t of stream.getVideoTracks()) t.enabled = !next;
    }
  };

  const handleSwitchMobileCamera = async () => {
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    // Clear exact deviceId so facingMode picks the opposite lens cleanly on phones
    setSelectedCameraId('');
    await startLocalPreview({ cameraId: '', facing: nextFacing });
  };

  const handleCameraChange = async (newCamId: string) => {
    setSelectedCameraId(newCamId);
    await startLocalPreview({ cameraId: newCamId });
  };

  const handleMicChange = async (newMicId: string) => {
    setSelectedMicId(newMicId);
    await startLocalPreview({ micId: newMicId });
  };

  const handleQualityChange = async (preset: LiveQualityPreset) => {
    setQualityPreset(preset);
    if (stage === 'setup') {
      await startLocalPreview({ preset });
    }
  };

  const handleToggleScreenShare = async () => {
    if (screenSharing) {
      if (screenTrackRef.current) {
        try {
          screenTrackRef.current.stop();
        } catch {}
        screenTrackRef.current = null;
      }
      setScreenSharing(false);
      await startLocalPreview();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError(
        isEn
          ? 'Screen sharing is not supported on this browser.'
          : 'اشتراک صفحه نمایش در این مرورگر پشتیبانی نمی‌شود.'
      );
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const dispTrack = displayStream.getVideoTracks()[0];
      if (!dispTrack) return;

      screenTrackRef.current = dispTrack;
      setScreenSharing(true);

      const audioTracks = localStreamRef.current?.getAudioTracks() || [];
      const combined = new MediaStream([dispTrack, ...audioTracks]);
      const oldVideoTracks = localStreamRef.current?.getVideoTracks() || [];
      for (const t of oldVideoTracks) {
        try {
          t.stop();
        } catch {}
      }
      localStreamRef.current = combined;
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = combined;
        previewVideoRef.current.play().catch(() => {});
      }
      if (activeStreamIdRef.current) {
        await replaceOutgoingVideoTrack(dispTrack);
        if (relayDemandRef.current) {
          window.setTimeout(() => startRelayStreamingRef.current(), 120);
        }
      }

      dispTrack.onended = () => {
        screenTrackRef.current = null;
        setScreenSharing(false);
        void startLocalPreview();
      };
    } catch {}
  };

  const startOptionalRecording = (stream: MediaStream) => {
    if (!recordLocally || typeof MediaRecorder === 'undefined') return;
    const candidates = [
      { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
      { mime: 'video/mp4', ext: 'mp4' },
    ];
    let chosen: { mime: string; ext: string } | null = null;
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported?.(c.mime)) {
        chosen = c;
        break;
      }
    }
    try {
      recordedChunksRef.current = [];
      const recorder = chosen
        ? new MediaRecorder(stream, { mimeType: chosen.mime })
        : new MediaRecorder(stream);
      setRecordedExt(chosen?.ext || 'webm');
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        if (recordedChunksRef.current.length > 0) {
          const blob = new Blob(recordedChunksRef.current, {
            type: recorder.mimeType || 'video/webm',
          });
          setRecordedUrl(URL.createObjectURL(blob));
        }
      };
      recorder.start(2000);
      recorderRef.current = recorder;
    } catch {}
  };

  const handleGoLive = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError(isEn ? 'Please enter a title for your live stream.' : 'لطفاً عنوان پخش زنده را وارد کنید.');
      return;
    }
    if (!categoryId) {
      setFormError(isEn ? 'Please select a channel.' : 'لطفاً کانال مورد نظر را انتخاب کنید.');
      return;
    }

    let stream = localStreamRef.current;
    if (!stream || stream.getTracks().length === 0) {
      stream = await startLocalPreview();
    }
    if (!stream) {
      setFormError(
        isEn
          ? 'Camera stream is required before going live.'
          : 'برای شروع پخش زنده، دسترسی به دوربین الزامی است.'
      );
      return;
    }

    setStage('starting');
    try {
      const created = scheduledStream
        ? await startScheduledLiveStreamApi(scheduledStream.id, {
            qualityPreset,
            deviceType: deviceKind,
          })
        : await createLiveStream({
            title: title.trim(),
            description: description.trim(),
            categoryId,
            visibility,
            showOnHome,
            allowChat,
            allowLikes,
            allowReactions,
            allowedReactions,
            qualityPreset,
            deviceType: deviceKind,
          });

      activeStreamIdRef.current = created.stream.id;
      broadcasterKeyRef.current = created.broadcasterKey;
      useRelayOnlyRef.current = Boolean(created.useRelayOnly);
      iceServersRef.current = Array.isArray(created.iceServers) ? created.iceServers : [];
      setActiveStream(created.stream);
      setViewerCount(0);
      setPeakViewers(0);
      setLikesCount(0);
      setElapsedSeconds(0);
      setChatMessages([]);
      setStage('live');

      startOptionalRecording(stream);

      const ws = new WebSocket(getLiveWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'broadcaster:join',
            streamId: created.stream.id,
            broadcasterKey: created.broadcasterKey,
            token: getAuthToken(),
          })
        );
        // Send initial preview frame quickly once live
        window.setTimeout(sendPreviewSnapshot, 800);
      };

      ws.onmessage = async (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(String(ev.data || '{}'));
        } catch {
          return;
        }
        if (msg.type === 'broadcaster:joined') {
          if (Array.isArray(msg.chatMessages)) {
            setChatMessages(msg.chatMessages);
          }
          fallbackNeededRef.current = Boolean(msg.needsFallback);
          startRelayStreamingRef.current();
          // Single unified recording stream: persists to disk for replay AND serves smooth low-latency live playback
          if (localStreamRef.current && wsRef.current === ws) {
            startServerRecordingRef.current(localStreamRef.current, ws, created.stream.id);
          }
          return;
        }
        if (msg.type === 'relay:demand') {
          // Only spin up lightweight JPEG fallback loop when at least one viewer requests it
          relayDemandRef.current = Boolean(msg.active);
          fallbackNeededRef.current = Boolean(msg.needsFallback);
          startRelayStreamingRef.current();
          return;
        }
        if (msg.type === 'viewer:joined' && msg.viewerId) {
          // Viewers watch the smooth server-buffered stream; avoid heavy per-viewer P2P uploads from host device
          return;
        }
        if (msg.type === 'viewer:left' && msg.viewerId) {
          const vid = String(msg.viewerId);
          pendingIceRef.current.delete(vid);
          const pc = peerConnectionsRef.current.get(vid);
          if (pc) {
            try {
              pc.close();
            } catch {}
            peerConnectionsRef.current.delete(vid);
          }
          return;
        }
        if (msg.type === 'webrtc:answer' && msg.viewerId && msg.sdp) {
          const vid = String(msg.viewerId);
          const pc = peerConnectionsRef.current.get(vid);
          if (pc) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const queued = pendingIceRef.current.get(vid) || [];
              pendingIceRef.current.delete(vid);
              for (const cand of queued) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch {}
              }
            } catch {}
          }
          return;
        }
        if (msg.type === 'webrtc:ice' && msg.viewerId && msg.candidate) {
          const vid = String(msg.viewerId);
          const pc = peerConnectionsRef.current.get(vid);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {}
          } else {
            const list = pendingIceRef.current.get(vid) || [];
            if (list.length < 40) list.push(msg.candidate);
            pendingIceRef.current.set(vid, list);
          }
          return;
        }
        if (msg.type === 'live:stats') {
          if (typeof msg.viewerCount === 'number') setViewerCount(msg.viewerCount);
          if (typeof msg.peakViewers === 'number') setPeakViewers(msg.peakViewers);
          if (typeof msg.likesCount === 'number') setLikesCount(msg.likesCount);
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
            rightPct: 6 + Math.floor(Math.random() * 24),
            swayPx: (Math.random() > 0.5 ? 1 : -1) * (10 + Math.floor(Math.random() * 18)),
          };
          setFloatingReactions((prev) => [...prev.slice(-24), item]);
          window.setTimeout(() => {
            setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
          }, 2700);
          return;
        }
        if (msg.type === 'live:updated' && msg.stream) {
          setActiveStream(msg.stream);
          if (typeof msg.stream.allowChat === 'boolean') setAllowChat(msg.stream.allowChat);
          if (typeof msg.stream.allowLikes === 'boolean') setAllowLikes(msg.stream.allowLikes);
          if (typeof msg.stream.allowReactions === 'boolean') setAllowReactions(msg.stream.allowReactions);
          if (Array.isArray(msg.stream.allowedReactions) && msg.stream.allowedReactions.length > 0) {
            setAllowedReactions(msg.stream.allowedReactions);
          }
          if (typeof msg.stream.showOnHome === 'boolean') setShowOnHome(msg.stream.showOnHome);
          if (msg.stream.visibility === 'public' || msg.stream.visibility === 'internal') {
            setVisibility(msg.stream.visibility);
          }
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
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
      };

      const startedMs = Date.now();
      timerIntervalRef.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startedMs) / 1000));
      }, 1000);

      // Refresh static homepage cover thumbnail occasionally (60s) instead of spamming every 5s
      frameIntervalRef.current = window.setInterval(sendPreviewSnapshot, 60_000);
      onStreamStarted?.(created.stream);
    } catch (err: any) {
      setStage('setup');
      setFormError(err?.message || (isEn ? 'Failed to start live stream.' : 'خطا در شروع پخش زنده.'));
    }
  };

  const handleEndLive = async () => {
    const streamId = activeStreamIdRef.current;
    setEndingBusy(true);
    setShowEndConfirm(false);
    stopRecordingAndPrepareDownload();
    // Flush final server recording chunks while WS is still open
    await stopServerRecording();
    clearTimersAndWs();
    closeAllPeerConnections();
    stopAllTracks();

    let summary = activeStream;
    if (streamId) {
      try {
        await finalizeLiveRecordingApi(streamId);
      } catch {}
      try {
        const res = await endLiveStreamApi(streamId);
        summary = res.stream;
      } catch {}
    }

    activeStreamIdRef.current = null;
    broadcasterKeyRef.current = '';
    setEndedSummary(summary || activeStream);
    setStage('ended');
    setEndingBusy(false);
    if (summary) onStreamEnded?.(summary);
  };

  const handlePublishToGallery = async () => {
    const targetId = endedSummary?.id || activeStream?.id;
    if (!targetId || publishingBusy || publishedVideoId) return;
    setPublishingBusy(true);
    setPublishError(null);
    try {
      const res = await publishLiveStreamApi(targetId);
      setPublishedVideoId(res.itemId);
      setEndedSummary(res.stream);
      onStreamEnded?.(res.stream);
    } catch (err: any) {
      setPublishError(
        err?.message || (isEn ? 'Failed to publish to video gallery.' : 'خطا در انتشار در گالری ویدیو.')
      );
    } finally {
      setPublishingBusy(false);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    const ws = wsRef.current;
    if (!text || !ws || ws.readyState !== WebSocket.OPEN || !activeStreamIdRef.current) return;
    ws.send(
      JSON.stringify({
        type: 'chat:send',
        streamId: activeStreamIdRef.current,
        text,
      })
    );
    setChatInput('');
  };

  const handleCopyShare = async () => {
    if (!activeStream) return;
    const url = buildLiveShareUrl(activeStream.id);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  };

  const flashSettingsNotice = useCallback((type: 'ok' | 'err', text: string) => {
    if (settingsNoticeTimerRef.current !== null) {
      window.clearTimeout(settingsNoticeTimerRef.current);
    }
    setSettingsNotice({ type, text });
    settingsNoticeTimerRef.current = window.setTimeout(() => {
      setSettingsNotice(null);
      settingsNoticeTimerRef.current = null;
    }, 2200);
  }, []);

  const applyLiveSetting = useCallback(
    async (
      key: string,
      patch: {
        allowChat?: boolean;
        allowLikes?: boolean;
        allowReactions?: boolean;
        allowedReactions?: string[];
        showOnHome?: boolean;
        visibility?: LiveStreamVisibility;
      },
      successMsg: string,
      rollback: () => void
    ) => {
      const streamId = activeStreamIdRef.current;
      if (!streamId) return;
      setSettingsSavingKey(key);
      try {
        const res = await updateLiveStreamApi(streamId, patch);
        setActiveStream(res.stream);
        flashSettingsNotice('ok', successMsg);
      } catch (err: any) {
        rollback();
        flashSettingsNotice(
          'err',
          err?.message || (isEn ? 'Failed to apply change.' : 'اعمال تغییر انجام نشد.')
        );
      } finally {
        setSettingsSavingKey((prev) => (prev === key ? null : prev));
      }
    },
    [flashSettingsNotice, isEn]
  );

  const handleToggleLiveChat = () => {
    const prev = allowChat;
    const next = !prev;
    setAllowChat(next);
    void applyLiveSetting(
      'allowChat',
      { allowChat: next },
      next
        ? isEn ? 'Live chat enabled' : 'چت زنده فعال شد'
        : isEn ? 'Live chat disabled' : 'چت زنده قطع شد',
      () => setAllowChat(prev)
    );
  };

  const handleToggleLiveLikes = () => {
    const prev = allowLikes;
    const next = !prev;
    setAllowLikes(next);
    void applyLiveSetting(
      'allowLikes',
      { allowLikes: next },
      next
        ? isEn ? 'Likes enabled' : 'لایک فعال شد'
        : isEn ? 'Likes disabled' : 'لایک غیرفعال شد',
      () => setAllowLikes(prev)
    );
  };

  const handleToggleLiveReactions = () => {
    const prev = allowReactions;
    const next = !prev;
    setAllowReactions(next);
    void applyLiveSetting(
      'allowReactions',
      { allowReactions: next },
      next
        ? isEn ? 'Emoji reactions enabled' : 'ری‌اکت ایموجی فعال شد'
        : isEn ? 'Emoji reactions disabled' : 'ری‌اکت ایموجی غیرفعال شد',
      () => setAllowReactions(prev)
    );
  };

  const handleToggleLiveShowOnHome = () => {
    const prev = showOnHome;
    const next = !prev;
    setShowOnHome(next);
    void applyLiveSetting(
      'showOnHome',
      { showOnHome: next },
      next
        ? isEn ? 'Visible on homepage' : 'نمایش در صفحه اصلی فعال شد'
        : isEn ? 'Hidden from homepage' : 'از صفحه اصلی پنهان شد',
      () => setShowOnHome(prev)
    );
  };

  const handleToggleLiveVisibility = () => {
    const prev = visibility;
    const next: LiveStreamVisibility = prev === 'public' ? 'internal' : 'public';
    setVisibility(next);
    void applyLiveSetting(
      'visibility',
      { visibility: next },
      next === 'public'
        ? isEn ? 'Set to Public' : 'پخش به حالت عمومی تغییر یافت'
        : isEn ? 'Set to Internal' : 'پخش به حالت داخلی (فقط کاربران واردشده) تغییر یافت',
      () => setVisibility(prev)
    );
  };

  const handleCloseAttempt = () => {
    if (stage === 'live') {
      setShowEndConfirm(true);
      return;
    }
    onClose();
  };

  useScrollLock(open);

  if (!open) return null;

  const panelBg = isLightMode
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-[#0f131b] border-white/10 text-slate-100';
  const cardBg = isLightMode ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.04] border-white/10';
  const inputCls = isLightMode
    ? 'bg-white border-slate-300 text-slate-900 focus:border-rose-500'
    : 'bg-slate-950/70 border-white/15 text-white focus:border-rose-500';
  const mutedText = isLightMode ? 'text-slate-500' : 'text-zinc-400';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[10600] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto overscroll-contain"
    >
      <div
        className={`w-full max-w-5xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[94vh] ${panelBg}`}
      >
        {/* Header */}
        <div
          className={`px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
            isLightMode ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-10 h-10 rounded-xl bg-gradient-to-br from-rose-600 to-orange-500 flex items-center justify-center text-white shadow-lg shadow-rose-600/30 shrink-0 ${
                stage === 'live' ? 'animate-pulse' : ''
              }`}
            >
              <Radio className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold truncate">
                  {stage === 'live'
                    ? isEn
                      ? 'On Air — Video Live Studio'
                      : 'در حال پخش زنده ویدیویی'
                    : stage === 'ended'
                    ? isEn
                      ? 'Broadcast Ended'
                      : 'پخش زنده پایان یافت'
                    : isEn
                    ? 'Go Live — Video Studio'
                    : 'استودیو پخش زنده ویدیویی'}
                </h2>
                {stage === 'ended' ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px] font-bold">
                    <Check className="w-3 h-3" />
                    <span>{isEn ? 'WRAPPED' : 'پایان‌یافته'}</span>
                  </span>
                ) : stage === 'live' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    <span>{isEn ? 'ON AIR' : 'زنده'}</span>
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      isLightMode ? 'bg-slate-200 text-slate-700' : 'bg-white/10 text-zinc-200'
                    }`}
                  >
                    {deviceKind === 'mobile' ? (
                      <Smartphone className="w-3 h-3" />
                    ) : (
                      <Laptop className="w-3 h-3" />
                    )}
                    <span>
                      {deviceKind === 'mobile'
                        ? isEn
                          ? 'Mobile Camera'
                          : 'گوشی موبایل'
                        : isEn
                        ? 'Laptop / Desktop'
                        : 'لپ‌تاپ / دسکتاپ'}
                    </span>
                  </span>
                )}
              </div>
              {stage === 'ended' ? (
                <p className={`text-[11px] truncate ${mutedText}`}>
                  {isEn
                    ? 'Review broadcast stats, replay video, download recording, or publish directly to your gallery'
                    : 'مرور آمار برنامه، بازپخش ویدیو، دانلود فایل ضبط‌شده و انتشار مستقیم در گالری ویدیو'}
                </p>
              ) : stage === 'live' && activeStream ? (
                <p className={`text-[11px] truncate ${mutedText}`}>
                  {activeStream.title} · {activeStream.categoryName}
                </p>
              ) : (
                <p className={`text-[11px] truncate ${mutedText}`}>
                  {isEn
                    ? 'Live video streaming with real-time chat, reactions & automatic replay'
                    : 'پخش زنده ویدیویی با دوربین، میکروفون، چت زنده، واکنش‌ها و ضبط خودکار'}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {stage === 'live' && (
              <>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-600 text-white text-xs font-bold tabular-nums">
                  <Circle className="w-2 h-2 fill-current animate-ping" />
                  <span>LIVE</span>
                  <span>{formatLiveDuration(elapsedSeconds)}</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopyShare}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${cardBg}`}
                  title={isEn ? 'Copy live link' : 'کپی لینک پخش زنده'}
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{copiedLink ? (isEn ? 'Copied' : 'کپی شد') : isEn ? 'Share' : 'لینک لایو'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleCloseAttempt}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                isLightMode ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-white/10 text-zinc-300'
              }`}
              aria-label={isEn ? 'Close' : 'بستن'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {stage === 'ended' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Left Column: Video Replay Showcase Stage */}
              <div className="lg:col-span-7 flex flex-col">
                {recordedUrl ? (
                  <div className="live-player-ui relative flex-1 rounded-3xl overflow-hidden border border-rose-500/30 shadow-2xl shadow-rose-950/20 bg-[#0b0d14] min-h-[340px] flex flex-col">
                    <div className="px-4 py-3 bg-gradient-to-b from-black/80 to-black/30 border-b border-white/10 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">
                          {endedSummary?.title || activeStream?.title || (isEn ? 'Live Video Recording' : 'ضبط پخش زنده ویدیویی')}
                        </div>
                        {(endedSummary?.categoryName || activeStream?.categoryName) && (
                          <div className="text-[11px] text-zinc-300 truncate">
                            {endedSummary?.categoryName || activeStream?.categoryName}
                          </div>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] font-bold text-white shrink-0">
                        <VideoIcon className="w-3 h-3 text-rose-400" />
                        <span>{isEn ? 'Replay' : 'بازپخش'}</span>
                      </span>
                    </div>

                    <div className="relative flex-1 min-h-[260px] bg-black flex items-center justify-center">
                      <video
                        controls
                        playsInline
                        src={recordedUrl}
                        poster={endedSummary?.previewImageDataUrl || activeStream?.previewImageDataUrl || undefined}
                        className="w-full h-full max-h-[460px] object-contain bg-black"
                      />
                    </div>

                    <div className="px-4 py-2.5 bg-black/70 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-zinc-300 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 text-rose-400" />
                        <span>
                          {isEn
                            ? `Studio Recording · ${recordedExt.toUpperCase()}`
                            : `ضبط استودیویی · ${recordedExt.toUpperCase()}`}
                        </span>
                      </span>
                      <span>
                        {formatLiveDuration(endedSummary?.durationSeconds ?? elapsedSeconds)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="live-player-ui relative flex-1 rounded-3xl overflow-hidden border border-rose-500/30 bg-gradient-to-br from-[#2b1020] via-[#14111b] to-[#080a12] p-8 flex flex-col items-center justify-center text-center text-white min-h-[340px] shadow-2xl shadow-rose-950/20">
                    {(endedSummary?.previewImageDataUrl || activeStream?.previewImageDataUrl) && (
                      <img
                        src={endedSummary?.previewImageDataUrl || activeStream?.previewImageDataUrl || ''}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-20 -end-20 w-64 h-64 rounded-full bg-rose-500/20 blur-3xl"
                    />
                    <div className="relative z-10 flex flex-col items-center gap-4 max-w-sm">
                      <div className="relative w-28 h-28 rounded-3xl border-2 border-rose-400/50 bg-rose-600/25 flex items-center justify-center overflow-hidden shadow-2xl">
                        {endedSummary?.previewImageDataUrl || activeStream?.previewImageDataUrl ? (
                          <img
                            src={endedSummary?.previewImageDataUrl || activeStream?.previewImageDataUrl || ''}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <VideoIcon className="w-11 h-11 text-rose-200" />
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] font-bold text-white backdrop-blur-sm">
                          <Check className="w-3 h-3 text-emerald-300" />
                          <span className="text-white">
                            {endedSummary?.hasRecording
                              ? isEn ? 'Saved on Server' : 'ذخیره‌شده روی سرور'
                              : isEn ? 'Broadcast Complete' : 'پخش به پایان رسید'}
                          </span>
                        </span>
                        <h3 className="text-lg font-extrabold text-white line-clamp-2 pt-1">
                          {endedSummary?.title || activeStream?.title || (isEn ? 'Live Broadcast Session' : 'پخش زنده ویدیویی')}
                        </h3>
                        {(endedSummary?.categoryName || activeStream?.categoryName) && (
                          <p className="text-xs text-rose-200/85">
                            {endedSummary?.categoryName || activeStream?.categoryName}
                          </p>
                        )}
                      </div>
                      {!endedSummary?.hasRecording && (
                        <p className="text-[11px] text-white/65 leading-relaxed">
                          {isEn
                            ? 'No video recording was captured for this session.'
                            : 'فایل ویدیویی برای این نشست ضبط نشده است.'}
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
                        {isEn ? 'Live Broadcast Ended Successfully' : 'پخش زنده ویدیویی با موفقیت پایان یافت'}
                      </h3>
                      <p className={`text-xs truncate ${isLightMode ? 'text-slate-600' : 'text-zinc-300'}`}>
                        {endedSummary?.title || activeStream?.title || (isEn ? 'Video Broadcast' : 'برنامه ویدیویی')}
                      </p>
                      {(endedSummary?.categoryName || activeStream?.categoryName) && (
                        <p className={`text-[11px] ${isLightMode ? 'text-emerald-700' : 'text-emerald-300/90'}`}>
                          {endedSummary?.categoryName || activeStream?.categoryName}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* KPI Metrics Grid */}
                  <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                    <div className={`rounded-2xl border p-3.5 flex items-center gap-3 ${cardBg}`}>
                      <span className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black leading-tight">
                          {formatLiveDuration(endedSummary?.durationSeconds ?? elapsedSeconds)}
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
                        <div className="text-sm font-black leading-tight">
                          {endedSummary?.peakViewers ?? peakViewers}
                        </div>
                        <div className={`text-[10px] font-medium ${mutedText}`}>
                          {isEn ? 'Peak Viewers' : 'اوج بیننده'}
                        </div>
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-3.5 flex items-center gap-3 ${cardBg}`}>
                      <span className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                        <Heart className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-black leading-tight">
                          {endedSummary?.likesCount ?? likesCount}
                        </div>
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
                  {endedSummary?.hasRecording && (
                    <div
                      className={`rounded-2xl border p-4 space-y-3 ${
                        publishedVideoId
                          ? isLightMode
                            ? 'bg-emerald-50 border-emerald-200'
                            : 'bg-emerald-500/10 border-emerald-500/30'
                          : isLightMode
                          ? 'bg-rose-50/70 border-rose-200'
                          : 'bg-rose-500/[0.08] border-rose-500/25'
                      }`}
                    >
                      {publishError && (
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-500 text-[11px] px-3 py-2 flex items-center gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{publishError}</span>
                        </div>
                      )}

                      {publishedVideoId ? (
                        <div className="flex items-start gap-2.5">
                          <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                            <Check className="w-4 h-4" />
                          </span>
                          <div className="space-y-0.5">
                            <div className={`text-xs font-extrabold ${isLightMode ? 'text-emerald-800' : 'text-emerald-300'}`}>
                              {isEn ? 'Published to Video Gallery' : 'در گالری ویدیو منتشر شد'}
                            </div>
                            <p className={`text-[11px] leading-relaxed ${isLightMode ? 'text-emerald-700' : 'text-emerald-200/80'}`}>
                              {isEn
                                ? 'Saved to your channel with its cover, title, and description.'
                                : 'همراه با کاور، عنوان و توضیحات در همان کانال ثبت شد.'}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="space-y-0.5">
                            <div className={`text-xs font-extrabold ${isLightMode ? 'text-rose-950' : 'text-white'}`}>
                              {isEn ? 'Publish to Video Gallery' : 'انتشار فوری در گالری ویدیو'}
                            </div>
                            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
                              {isEn
                                ? 'Publish this live recording with its cover, title, and description in one click.'
                                : 'فایل ضبط‌شده را با یک کلیک همراه کاور، عنوان و توضیحات در همان کانال منتشر کنید.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handlePublishToGallery()}
                            disabled={publishingBusy}
                            className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-gradient-to-r from-rose-600 to-orange-600 hover:from-rose-500 hover:to-orange-500 disabled:opacity-60 text-white text-xs font-bold shadow-lg shadow-rose-600/25 transition cursor-pointer"
                          >
                            {publishingBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <UploadCloud className="w-4 h-4" />
                            )}
                            <span>
                              {publishingBusy
                                ? isEn ? 'Publishing...' : 'در حال انتشار...'
                                : isEn ? 'Publish to Video Gallery' : 'انتشار در گالری ویدیو'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Download Section */}
                  {recordedUrl && (
                    <div className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
                      <div className={`text-[11px] font-bold flex items-center gap-1.5 ${mutedText}`}>
                        <Download className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Download Video Recording' : 'دانلود فایل ویدیویی'}</span>
                      </div>
                      <a
                        href={recordedUrl}
                        download={`live-${endedSummary?.id || Date.now()}.${recordedExt}`}
                        className={`w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-[11px] font-bold transition ${
                          isLightMode
                            ? 'bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-600 hover:text-white hover:border-emerald-600'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-600 hover:text-white'
                        }`}
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isEn
                            ? `Download Recording (${recordedExt.toUpperCase()})`
                            : `دانلود فایل اصلی (${recordedExt.toUpperCase()})`}
                        </span>
                      </a>
                    </div>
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
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Camera Preview + Live Controls */}
              <div className={stage === 'live' ? 'lg:col-span-8 space-y-3' : 'lg:col-span-5 space-y-4'}>
                <div className="live-player-ui relative aspect-video rounded-2xl overflow-hidden bg-gradient-to-br from-rose-950 via-[#15121d] to-black border border-rose-500/30 shadow-xl shadow-rose-950/15">
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${cameraOff ? 'opacity-0' : 'opacity-100'}`}
                  />

                  {!previewReady && !mediaError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-white/85 gap-2 bg-zinc-950">
                      <Loader2 className="w-7 h-7 animate-spin text-rose-500" />
                      <span className="text-xs text-white">
                        {isEn ? 'Connecting to camera...' : 'در حال اتصال به دوربین...'}
                      </span>
                    </div>
                  )}

                  {cameraOff && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-white/85 gap-2 bg-zinc-950">
                      <VideoOff className="w-10 h-10 text-zinc-400" />
                      <span className="text-xs text-white">{isEn ? 'Camera is off' : 'دوربین خاموش است'}</span>
                    </div>
                  )}

                  {mediaError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-5 gap-3 bg-zinc-950/95 text-white">
                      <AlertTriangle className="w-9 h-9 text-amber-400" />
                      <p className="text-xs sm:text-sm max-w-md leading-relaxed text-white">{mediaError}</p>
                      <button
                        type="button"
                        onClick={() => void startLocalPreview()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-white" />
                        <span className="text-white">{isEn ? 'Retry Camera' : 'تلاش مجدد'}</span>
                      </button>
                    </div>
                  )}

                  {/* Live Overlay Stats */}
                  {stage === 'live' && (
                    <div className="absolute top-3 start-3 end-3 flex items-center justify-between gap-2 pointer-events-none">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold shadow">
                          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                          <span className="text-white">{isEn ? 'LIVE' : 'زنده'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/70 text-white text-xs font-semibold backdrop-blur-sm tabular-nums">
                          <Users className="w-3.5 h-3.5 text-white" />
                          <span className="text-white">{viewerCount}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/70 text-white text-xs font-semibold backdrop-blur-sm tabular-nums">
                          <Heart className="w-3.5 h-3.5 text-rose-400" />
                          <span className="text-white">{likesCount}</span>
                        </span>
                      </div>
                      <span
                        className={`px-2 py-1 rounded-lg text-[10px] font-semibold backdrop-blur-sm text-white ${
                          wsConnected ? 'bg-emerald-600/85 text-white' : 'bg-amber-600/85 text-white'
                        }`}
                      >
                        {wsConnected
                          ? isEn
                            ? 'On Air'
                            : 'متصل و در حال پخش'
                          : isEn
                          ? 'Reconnecting...'
                          : 'در حال اتصال...'}
                      </span>
                    </div>
                  )}

                  {/* Viewer Floating Emoji Reactions Overlay on Host Preview */}
                  <FloatingReactionsOverlay items={floatingReactions} />
                </div>

                {/* Camera / Mic Control Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleMic}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border cursor-pointer transition ${
                        micMuted
                          ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-500'
                          : cardBg
                      }`}
                    >
                      {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{micMuted ? (isEn ? 'Unmute Mic' : 'وصل میکروفون') : isEn ? 'Mute Mic' : 'میکروفون'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleCamera}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border cursor-pointer transition ${
                        cameraOff
                          ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-500'
                          : cardBg
                      }`}
                    >
                      {cameraOff ? <VideoOff className="w-3.5 h-3.5" /> : <VideoIcon className="w-3.5 h-3.5" />}
                      <span>{cameraOff ? (isEn ? 'Cam Off' : 'دوربین خاموش') : isEn ? 'Camera' : 'دوربین'}</span>
                    </button>

                    {/* Mobile One-Tap Switch Camera (Front / Rear) */}
                    {deviceKind === 'mobile' && (
                      <button
                        type="button"
                        onClick={() => void handleSwitchMobileCamera()}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border cursor-pointer transition ${cardBg}`}
                      >
                        <SwitchCamera className="w-3.5 h-3.5 text-rose-500" />
                        <span>
                          {facingMode === 'user'
                            ? isEn
                              ? 'Rear Cam'
                              : 'دوربین عقب'
                            : isEn
                            ? 'Front Cam'
                            : 'دوربین جلو'}
                        </span>
                      </button>
                    )}

                    {/* Desktop Screen Share Toggle */}
                    {deviceKind === 'desktop' && (
                      <button
                        type="button"
                        onClick={() => void handleToggleScreenShare()}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border cursor-pointer transition ${
                          screenSharing
                            ? 'bg-blue-600 border-blue-600 text-white hover:bg-blue-500'
                            : cardBg
                        }`}
                      >
                        <MonitorUp className="w-3.5 h-3.5" />
                        <span>
                          {screenSharing
                            ? isEn
                              ? 'Stop Share'
                              : 'توقف اشتراک'
                            : isEn
                            ? 'Share Screen'
                            : 'اشتراک صفحه'}
                        </span>
                      </button>
                    )}
                  </div>

                  {stage === 'live' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowReactionSettings((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                          showReactionSettings ? 'bg-rose-600/20 border-rose-500 text-rose-500' : cardBg
                        }`}
                        title={isEn ? 'Choose reaction emojis' : 'انتخاب ایموجی‌های ری‌اکت'}
                      >
                        <Smile className="w-4 h-4" />
                        <span className="hidden sm:inline">{isEn ? 'Emojis' : 'انتخاب ایموجی‌ها'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowEndConfirm(true)}
                        disabled={endingBusy}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {endingBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-3.5 h-3.5 fill-current" />}
                        <span>{isEn ? 'End Live' : 'پایان پخش زنده'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Instant Live Interaction Controls (applied immediately to all viewers) */}
                {stage === 'live' && (
                  <div className={`p-3 rounded-xl border space-y-2.5 ${cardBg}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-[11px] font-bold ${mutedText}`}>
                        {isEn ? 'Live Viewer Controls (Instant):' : 'کنترل لحظه‌ای تعامل بینندگان:'}
                      </span>
                      {settingsNotice && (
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            settingsNotice.type === 'ok'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}
                        >
                          {settingsNotice.text}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      <IosSwitchRow
                        checked={allowChat}
                        loading={settingsSavingKey === 'allowChat'}
                        isLightMode={isLightMode}
                        activeTrackClass="bg-[#34C759]"
                        activeIconClass="bg-emerald-500/15 text-emerald-500"
                        icon={allowChat ? <MessageSquare className="w-3.5 h-3.5" /> : <MessageSquareOff className="w-3.5 h-3.5" />}
                        label={isEn ? 'Live Chat' : 'کامنت (چت زنده)'}
                        statusText={allowChat ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'قطع'}
                        onToggle={handleToggleLiveChat}
                      />

                      <IosSwitchRow
                        checked={allowLikes}
                        loading={settingsSavingKey === 'allowLikes'}
                        isLightMode={isLightMode}
                        activeTrackClass="bg-rose-500"
                        activeIconClass="bg-rose-500/15 text-rose-500"
                        icon={<Heart className={`w-3.5 h-3.5 ${allowLikes ? 'fill-current' : ''}`} />}
                        label={isEn ? 'Likes' : 'لایک'}
                        statusText={allowLikes ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'قطع'}
                        onToggle={handleToggleLiveLikes}
                      />

                      <IosSwitchRow
                        checked={allowReactions}
                        loading={settingsSavingKey === 'allowReactions'}
                        isLightMode={isLightMode}
                        activeTrackClass="bg-amber-500"
                        activeIconClass="bg-amber-500/15 text-amber-500"
                        icon={<Smile className="w-3.5 h-3.5" />}
                        label={isEn ? 'Emoji Reactions' : 'ایموجی (ری‌اکت)'}
                        statusText={allowReactions ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'قطع'}
                        onToggle={handleToggleLiveReactions}
                      />

                      <IosSwitchRow
                        checked={showOnHome}
                        loading={settingsSavingKey === 'showOnHome'}
                        isLightMode={isLightMode}
                        activeTrackClass="bg-sky-500"
                        activeIconClass="bg-sky-500/15 text-sky-500"
                        icon={showOnHome ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        label={isEn ? 'Homepage' : 'نمایش در صفحه اصلی'}
                        statusText={showOnHome ? (isEn ? 'Visible' : 'فعال') : isEn ? 'Hidden' : 'مخفی'}
                        onToggle={handleToggleLiveShowOnHome}
                      />

                      <IosSwitchRow
                        checked={visibility === 'public'}
                        loading={settingsSavingKey === 'visibility'}
                        isLightMode={isLightMode}
                        activeTrackClass="bg-[#34C759]"
                        activeIconClass="bg-emerald-500/15 text-emerald-500"
                        inactiveIconClass="bg-amber-500/15 text-amber-500"
                        icon={visibility === 'public' ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        label={isEn ? 'Public Access' : 'دسترسی عمومی'}
                        statusText={visibility === 'public' ? (isEn ? 'Public' : 'عمومی') : isEn ? 'Internal only' : 'فقط داخلی'}
                        onToggle={handleToggleLiveVisibility}
                      />
                    </div>

                    {showReactionSettings && (
                      <div className="pt-2 border-t border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                          <span>
                            {isEn ? 'Select allowed reaction emojis:' : 'ایموجی‌های مجاز برای ری‌اکت:'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowReactionSettings(false)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                          >
                            {isEn ? 'Done' : 'بستن'}
                          </button>
                        </div>
                        <ReactionPicker
                          selected={allowedReactions}
                          onChange={(next) => {
                            const prev = allowedReactions;
                            setAllowedReactions(next);
                            void applyLiveSetting(
                              'allowedReactions',
                              { allowedReactions: next },
                              isEn ? 'Reaction emojis updated' : 'ایموجی‌ها به‌روزرسانی شد',
                              () => setAllowedReactions(prev)
                            );
                          }}
                          isLightMode={isLightMode}
                          isEn={isEn}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Device Selector Card (Laptop / External USB Camera & Mic + Quality in Setup) */}
                <div
                  className={`p-3.5 rounded-2xl border grid gap-3 ${cardBg} ${
                    stage === 'live' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${mutedText}`}>
                        <Camera className="w-3.5 h-3.5 text-rose-500" />
                        <span>
                          {isEn
                            ? `Camera Input (${cameras.length})`
                            : `انتخاب دوربین (${cameras.length} شناسایی شد)`}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => void refreshDevices()}
                        className={`text-[10px] inline-flex items-center gap-1 cursor-pointer ${mutedText} hover:text-rose-500`}
                        title={isEn ? 'Refresh devices' : 'بروزرسانی لیست دوربین‌ها'}
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </div>
                    <select
                      value={selectedCameraId}
                      onChange={(e) => void handleCameraChange(e.target.value)}
                      className={`w-full h-9 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                    >
                      {cameras.length === 0 ? (
                        <option value="">
                          {isEn ? 'Default camera' : 'دوربین پیش‌فرض دستگاه'}
                        </option>
                      ) : (
                        cameras.map((cam) => (
                          <option key={cam.deviceId} value={cam.deviceId}>
                            {cam.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${mutedText}`}>
                      <Mic className="w-3.5 h-3.5 text-blue-500" />
                      <span>
                        {isEn
                          ? `Microphone Input (${microphones.length})`
                          : `انتخاب میکروفون (${microphones.length} شناسایی شد)`}
                      </span>
                    </label>
                    <select
                      value={selectedMicId}
                      onChange={(e) => void handleMicChange(e.target.value)}
                      className={`w-full h-9 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                    >
                      {microphones.length === 0 ? (
                        <option value="">
                          {isEn ? 'Default microphone' : 'میکروفون پیش‌فرض دستگاه'}
                        </option>
                      ) : (
                        microphones.map((mic) => (
                          <option key={mic.deviceId} value={mic.deviceId}>
                            {mic.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {stage !== 'live' && (
                    <div className="space-y-1.5">
                      <label className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${mutedText}`}>
                        <VideoIcon className="w-3.5 h-3.5 text-amber-500" />
                        <span>{isEn ? 'Stream Quality' : 'کیفیت پخش ویدیو'}</span>
                      </label>
                      <select
                        value={qualityPreset}
                        onChange={(e) => void handleQualityChange(e.target.value as LiveQualityPreset)}
                        className={`w-full h-9 px-3 rounded-xl border text-xs focus:outline-none ${inputCls}`}
                      >
                        <option value="720p">720p HD</option>
                        <option value="480p">480p SD</option>
                        <option value="360p">{isEn ? '360p (Low Data)' : '360p (کم‌مصرف)'}</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Setup Form OR Live Chat */}
              {stage === 'live' ? (
                <div className={`lg:col-span-4 rounded-2xl border flex flex-col h-[380px] lg:h-[460px] overflow-hidden ${cardBg}`}>
                  <div
                    className={`px-3.5 py-2.5 border-b flex items-center justify-between text-xs font-bold ${
                      isLightMode ? 'border-slate-200' : 'border-white/10'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-rose-500" />
                      <span>{isEn ? 'Live Chat' : 'چت زنده بینندگان'}</span>
                    </span>
                    <span className={`tabular-nums ${mutedText}`}>{chatMessages.length}</span>
                  </div>
                  <div ref={chatListRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2.5">
                    {chatMessages.length === 0 ? (
                      <div className={`text-center text-xs py-10 ${mutedText}`}>
                        {isEn ? 'Waiting for viewer messages...' : 'هنوز پیامی ارسال نشده است.'}
                      </div>
                    ) : (
                      chatMessages.map((msg) => (
                        <div key={msg.id} className="text-xs leading-relaxed">
                          <span
                            className={`font-bold me-1.5 ${
                              msg.isHost
                                ? 'text-rose-500'
                                : isLightMode
                                ? 'text-slate-800'
                                : 'text-zinc-200'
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
                          {msg.ipAddress && (
                            <span
                              dir="ltr"
                              className={`ms-1.5 inline-block px-1.5 py-0.2 rounded font-mono text-[9px] ${
                                isLightMode ? 'bg-slate-200/80 text-slate-600' : 'bg-white/10 text-zinc-400'
                              }`}
                            >
                              {msg.ipAddress}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                  {allowChat ? (
                    <form
                      onSubmit={handleSendChat}
                      className={`p-2.5 border-t flex items-center gap-2 ${
                        isLightMode ? 'border-slate-200' : 'border-white/10'
                      }`}
                    >
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={isEn ? 'Reply as host...' : 'پاسخ به‌عنوان میزبان...'}
                        maxLength={500}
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
                    </form>
                  ) : (
                    <div
                      className={`p-2.5 border-t flex items-center justify-between gap-2 text-xs ${
                        isLightMode
                          ? 'border-slate-200 bg-amber-50 text-amber-800'
                          : 'border-white/10 bg-amber-500/10 text-amber-300'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <MessageSquareOff className="w-3.5 h-3.5 shrink-0" />
                        <span>{isEn ? 'Chat is paused for viewers.' : 'کامنت برای بینندگان قطع است.'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleLiveChat}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {isEn ? 'Enable' : 'فعال‌سازی'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleGoLive} className="lg:col-span-7 space-y-4">
                  {formError && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className={`text-xs font-semibold block ${mutedText}`}>
                        {isEn ? 'Live Video Title' : 'عنوان پخش زنده'} *
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        required
                        maxLength={140}
                        placeholder={
                          isEn ? 'e.g. Weekly Team Briefing' : 'مثلاً: جلسه زنده آموزشی یا گزارش هفتگی'
                        }
                        className={`w-full h-10 px-3.5 rounded-xl border text-xs sm:text-sm focus:outline-none ${inputCls}`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className={`text-xs font-semibold block ${mutedText}`}>
                        {isEn ? 'Video Channel' : 'کانال مقصد'} *
                      </label>
                      {loadingChannels ? (
                        <div className={`h-10 rounded-xl border px-3 flex items-center gap-2 text-xs ${cardBg}`}>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                          <span>{isEn ? 'Loading channels...' : 'در حال دریافت کانال‌ها...'}</span>
                        </div>
                      ) : channels.length === 0 ? (
                        <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-[11px]">
                          {isEn
                            ? 'No channels assigned.'
                            : 'کانال مجازی برای پخش زنده تخصیص نیافته است.'}
                        </div>
                      ) : (
                        <select
                          value={categoryId}
                          onChange={(e) => setCategoryId(e.target.value)}
                          required
                          className={`w-full h-10 px-3 rounded-xl border text-xs sm:text-sm focus:outline-none ${inputCls}`}
                        >
                          {channels.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              {ch.name}
                            </option>
                          ))}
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
                            visibility === 'public' ? 'bg-rose-600 text-white' : mutedText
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

                  <div className="space-y-1.5">
                    <label className={`text-xs font-semibold block ${mutedText}`}>
                      {isEn ? 'Description' : 'توضیحات (اختیاری)'}
                    </label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={2}
                      maxLength={1000}
                      placeholder={
                        isEn
                          ? 'Short overview of this live video broadcast...'
                          : 'توضیح کوتاهی درباره موضوع این پخش زنده...'
                      }
                      className={`w-full p-3 rounded-xl border text-xs sm:text-sm focus:outline-none resize-none ${inputCls}`}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <IosSwitchRow
                      checked={showOnHome}
                      isLightMode={isLightMode}
                      activeTrackClass="bg-rose-500"
                      activeIconClass="bg-rose-500/15 text-rose-500"
                      icon={showOnHome ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      label={isEn ? 'Show on Live Page' : 'نمایش در صفحه پخش زنده'}
                      statusText={showOnHome ? (isEn ? 'Visible' : 'فعال') : isEn ? 'Hidden' : 'مخفی'}
                      onToggle={() => setShowOnHome((v) => !v)}
                    />
                    <IosSwitchRow
                      checked={allowChat}
                      isLightMode={isLightMode}
                      activeTrackClass="bg-sky-500"
                      activeIconClass="bg-sky-500/15 text-sky-500"
                      icon={allowChat ? <MessageSquare className="w-4 h-4" /> : <MessageSquareOff className="w-4 h-4" />}
                      label={isEn ? 'Live Chat' : 'چت زنده بینندگان'}
                      statusText={allowChat ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'بسته'}
                      onToggle={() => setAllowChat((v) => !v)}
                    />
                    <IosSwitchRow
                      checked={allowLikes}
                      isLightMode={isLightMode}
                      activeTrackClass="bg-rose-500"
                      activeIconClass="bg-rose-500/15 text-rose-500"
                      icon={<Heart className={`w-4 h-4 ${allowLikes ? 'fill-current' : ''}`} />}
                      label={isEn ? 'Likes' : 'پسندیدن (لایک)'}
                      statusText={allowLikes ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'غیرفعال'}
                      onToggle={() => setAllowLikes((v) => !v)}
                    />
                    <IosSwitchRow
                      checked={allowReactions}
                      isLightMode={isLightMode}
                      activeTrackClass="bg-amber-500"
                      activeIconClass="bg-amber-500/15 text-amber-500"
                      icon={<Smile className="w-4 h-4" />}
                      label={isEn ? 'Emoji Reactions' : 'واکنش ایموجی'}
                      statusText={allowReactions ? (isEn ? 'Enabled' : 'فعال') : isEn ? 'Disabled' : 'غیرفعال'}
                      onToggle={() => setAllowReactions((v) => !v)}
                    />
                    <div className="sm:col-span-2">
                      <IosSwitchRow
                        checked={recordLocally}
                        isLightMode={isLightMode}
                        activeTrackClass="bg-emerald-500"
                        activeIconClass="bg-emerald-500/15 text-emerald-500"
                        icon={<Download className="w-4 h-4" />}
                        label={isEn ? 'Record replay locally' : 'ضبط نسخه بازپخش روی دستگاه'}
                        statusText={recordLocally ? (isEn ? 'Recording enabled' : 'فعال') : isEn ? 'Off' : 'غیرفعال'}
                        onToggle={() => setRecordLocally((v) => !v)}
                      />
                    </div>
                  </div>

                  {allowReactions && (
                    <ReactionPicker
                      selected={allowedReactions}
                      onChange={setAllowedReactions}
                      isLightMode={isLightMode}
                      isEn={isEn}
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
                      type="submit"
                      disabled={stage === 'starting' || channels.length === 0 || !title.trim()}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-orange-600 hover:brightness-110 text-white text-xs sm:text-sm font-bold shadow-lg shadow-rose-600/30 disabled:opacity-50 cursor-pointer transition"
                    >
                      {stage === 'starting' ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isEn ? 'Starting...' : 'در حال راه‌اندازی...'}</span>
                        </>
                      ) : (
                        <>
                          <Radio className="w-4 h-4" />
                          <span>{isEn ? 'Start Live Broadcast' : 'شروع پخش زنده'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* End Live Confirmation */}
      {showEndConfirm && (
        <div className="fixed inset-0 z-[10700] bg-black/70 flex items-center justify-center p-4 overscroll-contain">
          <div className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${panelBg}`}>
            <h3 className="text-base font-bold">
              {isEn ? 'End live broadcast?' : 'آیا از پایان دادن پخش زنده مطمئن هستید؟'}
            </h3>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              {isEn
                ? 'All watching viewers will be disconnected from this live session.'
                : 'با تأیید، پخش زنده برای تمام بینندگان در حال تماشا متوقف می‌شود.'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEndConfirm(false)}
                className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${cardBg}`}
              >
                {isEn ? 'Keep Live' : 'ادامه پخش'}
              </button>
              <button
                type="button"
                onClick={() => void handleEndLive()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {isEn ? 'End Now' : 'پایان پخش'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
