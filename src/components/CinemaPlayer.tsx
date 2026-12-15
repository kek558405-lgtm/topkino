"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  RotateCcw,
  RotateCw,
  Maximize2,
  Minimize2,
  SkipForward,
  Subtitles,
  Settings,
  Headphones,
  Loader2,
  PictureInPicture2,
  ExternalLink,
} from "lucide-react";
import { formatTimecode } from "@/lib/client-id";

interface CinemaPlayerProps {
  mediaId: number;
  title: string;
  subtitleLabel?: string;
  videoUrl: string;
  streamKind?: "hls" | "mp4";
  posterUrl: string;
  clientId: string;
  seasonNumber?: number;
  episodeNumber?: number;
  initialProgressSeconds?: number;
  hasNextEpisode?: boolean;
  onNextEpisode?: () => void;
}

interface AudioTrackItem {
  index: number;
  name: string;
  lang?: string;
}

interface QualityLevelItem {
  index: number; // -1 = Auto
  label: string;
  height: number;
}

interface SubtitleTrackItem {
  index: number; // -1 = Off
  name: string;
}

type VendorDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type VendorElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type VendorVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function CinemaPlayer({
  mediaId,
  title,
  subtitleLabel,
  videoUrl,
  streamKind,
  posterUrl,
  clientId,
  seasonNumber,
  episodeNumber,
  initialProgressSeconds = 0,
  hasNextEpisode = false,
  onNextEpisode,
}: CinemaPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastSavedRef = useRef<number>(0);
  const appliedResumeRef = useRef<boolean>(false);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.95);
  const [isMuted, setIsMuted] = useState(false);

  // Fullscreen states: Native OS Fullscreen + Guaranteed Full-Window Fullscreen fallback (for iframes/previews)
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isWindowFullscreen, setIsWindowFullscreen] = useState(false);
  const [isEmbeddedFrame, setIsEmbeddedFrame] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);

  // Real HLS tracks & levels
  const [audioTracks, setAudioTracks] = useState<AudioTrackItem[]>([]);
  const [activeAudioIndex, setActiveAudioIndex] = useState<number>(0);
  const [qualityLevels, setQualityLevels] = useState<QualityLevelItem[]>([]);
  const [activeQualityIndex, setActiveQualityIndex] = useState<number>(-1);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrackItem[]>([]);
  const [activeSubtitleIndex, setActiveSubtitleIndex] = useState<number>(-1);
  const [activeCueText, setActiveCueText] = useState<string>("");

  const [speed, setSpeed] = useState(1);
  const [openMenu, setOpenMenu] = useState<
    "none" | "audio" | "subs" | "settings"
  >("none");
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);

  const isFullscreen = isNativeFullscreen || isWindowFullscreen;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        setIsEmbeddedFrame(window.self !== window.top);
      } catch {
        setIsEmbeddedFrame(true);
      }
      setPipSupported(
        typeof document !== "undefined" &&
          Boolean(document.pictureInPictureEnabled)
      );
    }
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 2600);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  // Auto-hide controls after mouse inactivity while playing
  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, 3200);
  }, []);

  useEffect(() => {
    if (!isPlaying || openMenu !== "none") {
      setControlsVisible(true);
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
      }
      return;
    }
    revealControls();
    return () => {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [isPlaying, openMenu, revealControls]);

  const isHlsStream =
    streamKind === "hls" ||
    /\.m3u8(\?|$)/i.test(videoUrl) ||
    (streamKind !== "mp4" && videoUrl.startsWith("/api/stream-proxy"));

  // Attach HLS.js or Native HTML5 Video whenever videoUrl changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    setIsPlaying(false);
    setIsBuffering(true);
    setStreamError(null);
    setCurrentTime(0);
    setDuration(0);
    setAudioTracks([]);
    setQualityLevels([]);
    setSubtitleTracks([]);
    setActiveSubtitleIndex(-1);
    setActiveCueText("");
    setOpenMenu("none");
    lastSavedRef.current = 0;
    appliedResumeRef.current = false;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (isHlsStream && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
        maxBufferLength: 45,
        startLevel: -1,
        renderTextTracksNatively: true,
      });
      hlsRef.current = hls;

      hls.loadSource(videoUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        setIsBuffering(false);

        const seenHeights = new Set<number>();
        const levels: QualityLevelItem[] = [
          { index: -1, label: "Авто (Макс.)", height: 9999 },
        ];
        data.levels.forEach((lvl, idx) => {
          const h = lvl.height || 0;
          if (h > 0 && !seenHeights.has(h)) {
            seenHeights.add(h);
            levels.push({
              index: idx,
              label: h >= 1080 ? `${h}p Full HD` : `${h}p HD`,
              height: h,
            });
          }
        });
        levels.sort((a, b) => b.height - a.height);
        setQualityLevels(levels);

        video.play().catch(() => {
          setIsPlaying(false);
        });
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
        const tracks: AudioTrackItem[] = data.audioTracks.map((t, idx) => ({
          index: idx,
          name: t.name || `Дорожка ${idx + 1}`,
          lang: t.lang,
        }));
        setAudioTracks(tracks);

        const preferredIdx = tracks.findIndex((t) =>
          /rus|рус|дубляж|многоголос|lostfilm|hdrezka|jaskier|невав?/i.test(
            `${t.name} ${t.lang || ""}`
          )
        );
        const chosen = preferredIdx >= 0 ? preferredIdx : hls.audioTrack || 0;
        if (chosen >= 0 && chosen < tracks.length) {
          hls.audioTrack = chosen;
          setActiveAudioIndex(chosen);
        }
      });

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
        setActiveAudioIndex(data.id);
      });

      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
        const subs: SubtitleTrackItem[] = [
          { index: -1, name: "Субтитры выкл." },
          ...data.subtitleTracks.map((st, idx) => ({
            index: idx,
            name: st.name || st.lang || `Субтитры ${idx + 1}`,
          })),
        ];
        setSubtitleTracks(subs);
        hls.subtitleDisplay = false;
        hls.subtitleTrack = -1;
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            setStreamError(
              "Поток временно недоступен — выберите соседний сервер выше или нажмите «Обновить поток»."
            );
            setIsBuffering(false);
          }
        }
      });

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    } else {
      video.src = videoUrl;
      video.load();
      video.play().catch(() => {
        setIsPlaying(false);
      });
    }
  }, [videoUrl, isHlsStream]);

  // Listen for native TextTrack cues when subtitles are active
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const syncTextTracks = () => {
      const tracks = video.textTracks;
      let cueStr = "";
      for (let i = 0; i < tracks.length; i++) {
        const tr = tracks[i];
        if (tr.mode === "showing" || tr.mode === "hidden") {
          if (
            activeSubtitleIndex >= 0 &&
            tr.activeCues &&
            tr.activeCues.length > 0
          ) {
            const texts: string[] = [];
            for (let c = 0; c < tr.activeCues.length; c++) {
              const cue = tr.activeCues[c] as VTTCue;
              if (cue?.text) texts.push(cue.text.replace(/<[^>]*>/g, ""));
            }
            if (texts.length > 0) {
              cueStr = texts.join("\n");
              break;
            }
          }
        }
      }
      setActiveCueText(activeSubtitleIndex >= 0 ? cueStr : "");
    };

    video.addEventListener("timeupdate", syncTextTracks);
    return () => video.removeEventListener("timeupdate", syncTextTracks);
  }, [activeSubtitleIndex]);

  // Track standard, WebKit, and iOS <video> fullscreen events
  useEffect(() => {
    const doc = document as VendorDocument;
    const vid = videoRef.current as VendorVideoElement | null;

    const onFsChange = () => {
      const active = Boolean(
        doc.fullscreenElement || doc.webkitFullscreenElement
      );
      setIsNativeFullscreen(active);
      if (active) {
        setIsWindowFullscreen(false);
      }
    };

    const onWebkitBegin = () => setIsNativeFullscreen(true);
    const onWebkitEnd = () => setIsNativeFullscreen(false);

    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    if (vid) {
      vid.addEventListener("webkitbeginfullscreen", onWebkitBegin);
      vid.addEventListener("webkitendfullscreen", onWebkitEnd);
    }

    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      if (vid) {
        vid.removeEventListener("webkitbeginfullscreen", onWebkitBegin);
        vid.removeEventListener("webkitendfullscreen", onWebkitEnd);
      }
    };
  }, []);

  // Lock body scroll when Full-Window Fullscreen fallback is active
  useEffect(() => {
    if (!isWindowFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isWindowFullscreen]);

  // Multi-tier Fullscreen Toggle (works in standalone tabs, iOS Safari, AND restricted preview iframes!)
  const toggleFullscreen = useCallback(async () => {
    const doc = document as VendorDocument;
    const el = containerRef.current as VendorElement | null;
    const vid = videoRef.current as VendorVideoElement | null;

    const currentlyNative = Boolean(
      doc.fullscreenElement ||
        doc.webkitFullscreenElement ||
        vid?.webkitDisplayingFullscreen
    );

    // EXIT FULLSCREEN
    if (currentlyNative || isWindowFullscreen) {
      setIsWindowFullscreen(false);
      if (doc.fullscreenElement && typeof doc.exitFullscreen === "function") {
        await doc.exitFullscreen().catch(() => {});
      } else if (
        doc.webkitFullscreenElement &&
        typeof doc.webkitExitFullscreen === "function"
      ) {
        await Promise.resolve(doc.webkitExitFullscreen()).catch(() => {});
      } else if (
        vid?.webkitDisplayingFullscreen &&
        typeof vid.webkitExitFullscreen === "function"
      ) {
        try {
          vid.webkitExitFullscreen();
        } catch {
          // ignore
        }
      }
      return;
    }

    // ENTER FULLSCREEN
    let enteredNative = false;

    // Tier 1: Standard / WebKit Element Fullscreen API
    if (el) {
      try {
        if (typeof el.requestFullscreen === "function") {
          await el.requestFullscreen();
          enteredNative = Boolean(
            doc.fullscreenElement || doc.webkitFullscreenElement
          );
        } else if (typeof el.webkitRequestFullscreen === "function") {
          await Promise.resolve(el.webkitRequestFullscreen());
          enteredNative = Boolean(
            doc.fullscreenElement || doc.webkitFullscreenElement
          );
        }
      } catch {
        enteredNative = false;
      }
    }

    // Tier 2: iOS Safari <video> Native Fullscreen
    if (!enteredNative && vid && typeof vid.webkitEnterFullscreen === "function") {
      const isIOS =
        typeof navigator !== "undefined" &&
        /iPad|iPhone|iPod/.test(navigator.userAgent);
      if (isIOS) {
        try {
          vid.webkitEnterFullscreen();
          enteredNative = true;
        } catch {
          enteredNative = false;
        }
      }
    }

    // Tier 3: Guaranteed 100% Full-Window Viewport Fullscreen (when inside sandboxed/preview iframe)
    if (!enteredNative) {
      setIsWindowFullscreen(true);
      showToast("На весь экран (Esc — свернуть)");
    }
  }, [isWindowFullscreen, showToast]);

  const togglePictureInPicture = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || typeof document === "undefined") return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await vid.requestPictureInPicture();
      }
    } catch {
      showToast("Режим «Картинка в картинке» недоступен");
    }
  }, [showToast]);

  const persistProgress = useCallback(
    (sec: number, dur: number) => {
      if (!clientId || dur <= 0 || mediaId <= 0) return;
      fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          mediaId,
          seasonNumber: seasonNumber ?? null,
          episodeNumber: episodeNumber ?? null,
          progressSeconds: Math.floor(sec),
          durationSeconds: Math.floor(dur),
        }),
      }).catch(() => {});
    },
    [clientId, mediaId, seasonNumber, episodeNumber]
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
      persistProgress(v.currentTime, v.duration || duration);
    }
  }, [duration, persistProgress]);

  const skipSeconds = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const next = Math.min(
        v.duration || 999999,
        Math.max(0, v.currentTime + delta)
      );
      v.currentTime = next;
      setCurrentTime(next);
      showToast(delta > 0 ? `+${delta} сек` : `${delta} сек`);
    },
    [showToast]
  );

  // Keyboard shortcuts: Esc exits window fullscreen; F / А toggles fullscreen; Space toggles Play; Arrows seek
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || "";
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === "Escape" && isWindowFullscreen) {
        e.preventDefault();
        setIsWindowFullscreen(false);
        return;
      }

      if (
        (e.key === "f" || e.key === "F" || e.key === "а" || e.key === "А") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      if (e.key === " " && isFullscreen) {
        e.preventDefault();
        togglePlay();
        return;
      }

      if (e.key === "ArrowLeft" && isFullscreen) {
        e.preventDefault();
        skipSeconds(-10);
        return;
      }

      if (e.key === "ArrowRight" && isFullscreen) {
        e.preventDefault();
        skipSeconds(10);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isWindowFullscreen, isFullscreen, toggleFullscreen, togglePlay, skipSeconds]);

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(
      1,
      Math.max(0, (e.clientX - rect.left) / rect.width)
    );
    const next = ratio * duration;
    v.currentTime = next;
    setCurrentTime(next);
  };

  const handleVolumeChange = (val: number) => {
    const v = videoRef.current;
    setVolume(val);
    setIsMuted(val === 0);
    if (v) {
      v.volume = val;
      v.muted = val === 0;
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    const next = !isMuted;
    setIsMuted(next);
    if (v) v.muted = next;
  };

  const handleSelectAudio = (idx: number, name: string) => {
    if (hlsRef.current) {
      hlsRef.current.audioTrack = idx;
    }
    setActiveAudioIndex(idx);
    setOpenMenu("none");
    showToast(`Озвучка: ${name}`);
  };

  const handleSelectQuality = (lvlIndex: number, label: string) => {
    if (hlsRef.current) {
      hlsRef.current.currentLevel = lvlIndex;
    }
    setActiveQualityIndex(lvlIndex);
    setOpenMenu("none");
    showToast(`Качество: ${label}`);
  };

  const handleSelectSubtitle = (subIdx: number, name: string) => {
    if (hlsRef.current) {
      hlsRef.current.subtitleDisplay = subIdx >= 0;
      hlsRef.current.subtitleTrack = subIdx;
    }
    const video = videoRef.current;
    if (video) {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = i === subIdx ? "hidden" : "disabled";
      }
    }
    setActiveSubtitleIndex(subIdx);
    if (subIdx < 0) setActiveCueText("");
    setOpenMenu("none");
    showToast(subIdx < 0 ? "Субтитры выключены" : `Субтитры: ${name}`);
  };

  const changeSpeed = (nextSpeed: number) => {
    const v = videoRef.current;
    setSpeed(nextSpeed);
    if (v) v.playbackRate = nextSpeed;
    setOpenMenu("none");
    showToast(`Скорость: ${nextSpeed}x`);
  };

  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const activeAudioLabel =
    audioTracks.find((t) => t.index === activeAudioIndex)?.name ||
    (isHlsStream ? "Русский / Multi-Audio" : "Оригинал / MP4");

  const activeQualityLabel =
    qualityLevels.find((q) => q.index === activeQualityIndex)?.label ||
    (isHlsStream ? "1080p Full HD" : "HD MP4");

  const uiVisible = !isPlaying || controlsVisible || openMenu !== "none";

  return (
    <div
      ref={containerRef}
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      className={`group overflow-hidden bg-black select-none ${
        isWindowFullscreen
          ? "fixed inset-0 z-[9999] h-[100dvh] w-[100dvw] rounded-none border-0"
          : "relative aspect-video w-full rounded-2xl border border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.85)]"
      } ${isFullscreen && !uiVisible ? "cursor-none" : ""}`}
    >
      {/* Native HTML5 + HLS.js Video Element */}
      <video
        ref={videoRef}
        poster={posterUrl}
        playsInline
        crossOrigin="anonymous"
        onClick={() => {
          revealControls();
          setOpenMenu("none");
          togglePlay();
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          toggleFullscreen();
        }}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration || 0;
          if (Number.isFinite(dur) && dur > 0) {
            setDuration(dur);
            if (
              !appliedResumeRef.current &&
              initialProgressSeconds > 5 &&
              initialProgressSeconds < dur - 15
            ) {
              appliedResumeRef.current = true;
              e.currentTarget.currentTime = initialProgressSeconds;
              setCurrentTime(initialProgressSeconds);
              showToast(
                `Продолжено с ${formatTimecode(initialProgressSeconds)}`
              );
            }
          }
          setIsBuffering(false);
        }}
        onDurationChange={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) {
            setDuration(dur);
          }
        }}
        onTimeUpdate={(e) => {
          const ct = e.currentTarget.currentTime;
          const dur = e.currentTarget.duration || duration;
          setCurrentTime(ct);
          if (
            Number.isFinite(dur) &&
            dur > 0 &&
            Math.abs(ct - lastSavedRef.current) >= 8
          ) {
            lastSavedRef.current = ct;
            persistProgress(ct, dur);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          if (!isHlsStream) {
            setStreamError(
              "Не удалось загрузить видеофайл — выберите другой источник выше."
            );
            setIsBuffering(false);
          }
        }}
        className="h-full w-full cursor-pointer object-contain bg-black"
      />

      {/* Top Overlay Title + Active Audio/Quality + Quick Exit Fullscreen Button */}
      <div
        className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 via-black/40 to-transparent px-5 py-4 transition-opacity duration-300 ${
          uiVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="pointer-events-none min-w-0">
          <p className="truncate font-display text-sm sm:text-base font-bold text-white">
            {title}
          </p>
          {subtitleLabel && (
            <p className="truncate text-xs text-[#E50914] font-medium">
              {subtitleLabel}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="pointer-events-none rounded-md border border-[#E50914]/40 bg-black/75 px-2.5 py-1 font-mono-num text-[11px] font-bold text-[#E50914]">
            {activeQualityLabel}
          </span>
          <span className="pointer-events-none hidden sm:inline-block max-w-[220px] truncate rounded-md border border-white/15 bg-black/75 px-2.5 py-1 text-[11px] text-zinc-200">
            {activeAudioLabel}
          </span>

          {/* If inside an embedded preview iframe, allow popping out to a standalone browser tab for OS monitor fullscreen */}
          {isWindowFullscreen && isEmbeddedFrame && (
            <a
              href={
                typeof window !== "undefined" ? window.location.href : "#"
              }
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                const v = videoRef.current;
                if (v) v.pause();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/80 px-2.5 py-1 text-xs font-semibold text-zinc-200 transition hover:border-[#E50914] hover:text-[#E50914]"
              title="Открыть в отдельной вкладке браузера для системного Fullscreen на весь монитор"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden md:inline">В новой вкладке</span>
            </a>
          )}

          {isFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E50914]/50 bg-[#141414]/90 px-3 py-1 text-xs font-bold text-[#E50914] transition hover:bg-[#E50914] hover:text-white cursor-pointer"
              title="Выйти из полноэкранного режима (Esc)"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Свернуть</span>
            </button>
          )}
        </div>
      </div>

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="pointer-events-none absolute top-16 right-5 z-30 rounded-xl border border-[#E50914]/40 bg-[#141414]/95 px-4 py-2 text-xs font-bold text-[#E50914] backdrop-blur-md shadow-xl">
          {toastMsg}
        </div>
      )}

      {/* Buffering Spinner */}
      {isBuffering && !streamError && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/40">
          <Loader2 className="h-12 w-12 animate-spin text-[#E50914]" />
          <span className="rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-zinc-200">
            Загрузка видеопотока...
          </span>
        </div>
      )}

      {/* Stream Error Banner */}
      {streamError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
          <p className="max-w-md text-sm font-semibold text-red-400">
            {streamError}
          </p>
        </div>
      )}

      {/* Center Play Button when Paused */}
      {!isPlaying && !isBuffering && !streamError && (
        <button
          type="button"
          onClick={togglePlay}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-18 w-18 sm:h-22 sm:w-22 items-center justify-center rounded-full bg-[#E50914] text-white shadow-[0_0_50px_rgba(229,20,20,0.55)] transition transform hover:scale-110 cursor-pointer"
          aria-label="Смотреть"
        >
          <Play className="h-8 w-8 sm:h-10 sm:w-10 fill-white ml-1" />
        </button>
      )}

      {/* Active Subtitle Cue Overlay */}
      {activeCueText && (
        <div className="pointer-events-none absolute inset-x-6 bottom-22 flex justify-center text-center">
          <span className="whitespace-pre-line rounded-lg bg-black/80 px-4 py-1.5 text-xs sm:text-base font-medium text-white shadow-lg">
            {activeCueText}
          </span>
        </div>
      )}

      {/* 1. Real HLS Audio / Dubbing Studio Selector Menu */}
      {openMenu === "audio" && (
        <div className="absolute right-4 bottom-20 z-30 max-h-72 w-72 overflow-y-auto rounded-xl border border-white/15 bg-[#141414]/95 p-3 shadow-2xl backdrop-blur-xl">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
            Выбор озвучки / аудиодорожки ({audioTracks.length || 1})
          </p>
          {audioTracks.length > 0 ? (
            <div className="space-y-1">
              {audioTracks.map((track) => (
                <button
                  key={track.index}
                  type="button"
                  onClick={() => handleSelectAudio(track.index, track.name)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                    activeAudioIndex === track.index
                      ? "bg-[#E50914] text-white"
                      : "text-zinc-200 hover:bg-white/10"
                  }`}
                >
                  {track.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="px-2 py-2 text-xs text-zinc-400">
              В данном MP4-потоке используется единая встроенная аудиодорожка.
            </p>
          )}
        </div>
      )}

      {/* 2. Real HLS Subtitles Menu */}
      {openMenu === "subs" && (
        <div className="absolute right-4 bottom-20 z-30 max-h-64 w-64 overflow-y-auto rounded-xl border border-white/15 bg-[#141414]/95 p-3 shadow-2xl backdrop-blur-xl">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
            Субтитры
          </p>
          {subtitleTracks.length > 1 ? (
            <div className="space-y-1">
              {subtitleTracks.map((sub) => (
                <button
                  key={sub.index}
                  type="button"
                  onClick={() => handleSelectSubtitle(sub.index, sub.name)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                    activeSubtitleIndex === sub.index
                      ? "bg-[#E50914] text-white"
                      : "text-zinc-200 hover:bg-white/10"
                  }`}
                >
                  {sub.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="px-2 py-2 text-xs text-zinc-400">
              Встроенные субтитры для этого потока отсутствуют.
            </p>
          )}
        </div>
      )}

      {/* 3. Real Quality & Playback Speed Menu */}
      {openMenu === "settings" && (
        <div className="absolute right-4 bottom-20 z-30 w-68 rounded-xl border border-white/15 bg-[#141414]/95 p-3.5 shadow-2xl backdrop-blur-xl space-y-3.5">
          {qualityLevels.length > 1 && (
            <div>
              <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
                Разрешение видео
              </p>
              <div className="flex flex-wrap gap-1.5">
                {qualityLevels.map((q) => (
                  <button
                    key={q.index}
                    type="button"
                    onClick={() => handleSelectQuality(q.index, q.label)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                      activeQualityIndex === q.index
                        ? "bg-[#E50914] text-white"
                        : "bg-white/10 text-zinc-300 hover:bg-white/20"
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
              Скорость воспроизведения
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => changeSpeed(sp)}
                  className={`rounded-lg px-2.5 py-1 font-mono-num text-xs font-bold transition cursor-pointer ${
                    speed === sp
                      ? "bg-[#E50914] text-white"
                      : "bg-white/10 text-zinc-300 hover:bg-white/20"
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Controls Bar */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 pt-8 pb-3.5 transition-opacity duration-300 ${
          uiVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        {/* Scrubbing Progress Bar */}
        <div
          onClick={handleScrub}
          className="group/bar relative mb-3 h-2 w-full cursor-pointer rounded-full bg-white/20 transition-all hover:h-2.5"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#E50914] to-[#F40612]"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left Controls */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={togglePlay}
              className="rounded-lg bg-white/10 p-2 text-white transition hover:bg-[#E50914] hover:text-white cursor-pointer"
              title={isPlaying ? "Пауза" : "Воспроизвести"}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(-10)}
              className="rounded-lg p-2 text-zinc-200 transition hover:bg-white/10 hover:text-white cursor-pointer"
              title="Назад 10 секунд"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => skipSeconds(10)}
              className="rounded-lg p-2 text-zinc-200 transition hover:bg-white/10 hover:text-white cursor-pointer"
              title="Вперёд 10 секунд"
            >
              <RotateCw className="h-4 w-4" />
            </button>

            {/* Volume */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                className="rounded-lg p-2 text-zinc-200 transition hover:bg-white/10 hover:text-white cursor-pointer"
                title="Звук"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4 w-4 text-red-500" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="hidden sm:block h-1.5 w-20 accent-[#E50914] cursor-pointer"
              />
            </div>

            {/* Timecode */}
            <span className="font-mono-num text-xs text-zinc-300">
              {formatTimecode(currentTime)} /{" "}
              {duration ? formatTimecode(duration) : "0:00"}
            </span>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {hasNextEpisode && onNextEpisode && (
              <button
                type="button"
                onClick={onNextEpisode}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E50914] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#ff2b36] cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5 fill-white" />
                <span>След. серия</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setOpenMenu(openMenu === "audio" ? "none" : "audio")
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                openMenu === "audio"
                  ? "bg-[#E50914] text-white"
                  : "bg-white/10 text-zinc-200 hover:bg-white/20"
              }`}
              title="Выбор озвучки / дубляжа"
            >
              <Headphones className="h-3.5 w-3.5" />
              <span className="hidden md:inline">
                Озвучка{audioTracks.length > 1 ? ` (${audioTracks.length})` : ""}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setOpenMenu(openMenu === "subs" ? "none" : "subs")
              }
              className={`rounded-lg p-2 transition cursor-pointer ${
                activeSubtitleIndex >= 0 || openMenu === "subs"
                  ? "bg-[#E50914]/25 text-[#E50914] border border-[#E50914]/50"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              }`}
              title="Субтитры"
            >
              <Subtitles className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() =>
                setOpenMenu(openMenu === "settings" ? "none" : "settings")
              }
              className={`rounded-lg p-2 transition cursor-pointer ${
                openMenu === "settings"
                  ? "bg-[#E50914] text-white"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              }`}
              title="Качество 1080p и скорость"
            >
              <Settings className="h-4 w-4" />
            </button>

            {pipSupported && (
              <button
                type="button"
                onClick={togglePictureInPicture}
                className="hidden sm:inline-flex rounded-lg p-2 text-zinc-300 transition hover:bg-white/10 hover:text-white cursor-pointer"
                title="Картинка в картинке"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                isFullscreen
                  ? "bg-[#E50914] text-white"
                  : "bg-white/10 text-zinc-100 hover:bg-[#E50914] hover:text-white"
              }`}
              title={
                isFullscreen
                  ? "Выйти из полного экрана (Esc / F)"
                  : "Открыть на полный экран (F / двойной клик)"
              }
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-4 w-4" />
                  <span className="hidden lg:inline">Свернуть</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-4 w-4" />
                  <span className="hidden lg:inline">Во весь экран</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
