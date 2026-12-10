import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { recognizeSongAudioApi } from '../lib/api';
import { USER_AVATAR_URL } from '../lib/assets';
import type { AudioRecognitionResponse, AuthAccount, CustomUiConfig, Track, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallControls';
import { TrackThumbnail } from './TrackThumbnail';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

const VOICE_LANGS = [
  { code: 'en-IN', label: 'English / Hinglish' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'bn-IN', label: 'বাংলা (Bangla)' },
  { code: 'en-US', label: 'English (US)' },
];

const LISTEN_DURATION_SECONDS = 5;
const BAR_COUNT = 16;

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

interface GlobalHeaderProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onSearchSubmit: (query: string) => void;
  onClearSearch: () => void;
  onLogoClick: () => void;
  onOpenPhotoMatcher: () => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
  onBeforeMicStart?: () => void;
  onSongRecognized: (query: string, tracks: Track[]) => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  profile: UserProfile;
  authUser: AuthAccount | null;
  customUi?: CustomUiConfig;
}

export function GlobalHeader({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onClearSearch,
  onLogoClick,
  onOpenPhotoMatcher,
  onOpenSettings,
  onNotify,
  onBeforeMicStart,
  onSongRecognized,
  onPlayTrackInFeed,
  profile,
  authUser,
  customUi,
}: GlobalHeaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const micMenuRef = useRef<HTMLDivElement>(null);

  // Voice Speech Recognition refs/state
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const submittedRef = useRef<boolean>(false);

  const [micMenuOpen, setMicMenuOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Direct Song Listening (Audio Recognition) refs/state
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const listenTimerRef = useRef<number | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const listenCancelledRef = useRef<boolean>(false);
  const recordedMimeRef = useRef<string>('audio/webm');
  const peakAudioLevelRef = useRef<number>(0);
  const hasAnalyserRef = useRef<boolean>(false);

  const [songListenOpen, setSongListenOpen] = useState(false);
  const [songListenPhase, setSongListenPhase] = useState<
    'idle' | 'recording' | 'analyzing' | 'matched' | 'not_found' | 'error'
  >('idle');
  const [listenElapsed, setListenElapsed] = useState(0);
  const [spectrumBars, setSpectrumBars] = useState<number[]>(() =>
    Array.from({ length: BAR_COUNT }, () => 14)
  );
  const [songListenError, setSongListenError] = useState<string | null>(null);
  const [recognitionResult, setRecognitionResult] = useState<AudioRecognitionResponse | null>(null);

  // Close mic options popover on outside click or Escape key
  useEffect(() => {
    if (!micMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (micMenuRef.current && !micMenuRef.current.contains(e.target as Node)) {
        setMicMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMicMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [micMenuOpen]);

  // --- Voice Speech Search ---
  const stopVoiceSearch = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore already stopped
      }
    }
    setIsListening(false);
  }, []);

  const closeVoiceModal = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setVoiceModalOpen(false);
    setLiveTranscript('');
    setVoiceError(null);
  }, []);

  // --- Direct Song Listening Audio Capture ---
  const cleanupAudioCapture = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (listenTimerRef.current !== null) {
      window.clearInterval(listenTimerRef.current);
      listenTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {
        // ignore close error
      });
      audioCtxRef.current = null;
    }
    setSpectrumBars(Array.from({ length: BAR_COUNT }, () => 14));
  }, []);

  const closeSongListenModal = useCallback(() => {
    listenCancelledRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    cleanupAudioCapture();
    setSongListenOpen(false);
    setSongListenPhase('idle');
    setListenElapsed(0);
    setSongListenError(null);
    setRecognitionResult(null);
  }, [cleanupAudioCapture]);

  const stopRecordingAndIdentify = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const startSongListening = useCallback(async () => {
    setMicMenuOpen(false);
    // Pause any active RECO Pro song before recording so the mic captures external music cleanly
    onBeforeMicStart?.();
    setSongListenOpen(true);
    setSongListenError(null);
    setRecognitionResult(null);
    setListenElapsed(0);
    listenCancelledRef.current = false;
    recordedChunksRef.current = [];
    peakAudioLevelRef.current = 0;
    hasAnalyserRef.current = false;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setSongListenPhase('error');
      setSongListenError('Microphone recording is not supported in this browser.');
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setSongListenPhase('error');
      setSongListenError('Audio recording is unavailable on this browser.');
      return;
    }

    cleanupAudioCapture();

    try {
      // Disable echoCancellation & noiseSuppression so ambient music frequencies stay clear
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      if (listenCancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      mediaStreamRef.current = stream;

      // Real-time Web Audio API frequency analyzer for live waveform feedback
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          analyser.smoothingTimeConstant = 0.72;
          source.connect(analyser);
          audioCtxRef.current = ctx;

          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          hasAnalyserRef.current = true;
          const tickBars = () => {
            analyser.getByteFrequencyData(dataArr);
            const nextBars: number[] = [];
            for (let i = 0; i < BAR_COUNT; i++) {
              const binIdx = Math.min(i + 1, dataArr.length - 1);
              const val = dataArr[binIdx] || 0;
              if (val > peakAudioLevelRef.current) peakAudioLevelRef.current = val;
              nextBars.push(Math.max(12, Math.min(100, Math.round((val / 255) * 100))));
            }
            setSpectrumBars(nextBars);
            rafRef.current = window.requestAnimationFrame(tickBars);
          };
          rafRef.current = window.requestAnimationFrame(tickBars);
        }
      } catch {
        // Visualizer is optional enhancement; keep recording operational
      }

      const mimeType = pickSupportedAudioMime();
      recordedMimeRef.current = mimeType;
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 });
      } catch {
        recorder = new MediaRecorder(stream, { mimeType });
      }
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        cleanupAudioCapture();
        mediaRecorderRef.current = null;

        if (listenCancelledRef.current) return;

        const chunks = recordedChunksRef.current;
        if (chunks.length === 0) {
          setSongListenPhase('not_found');
          setSongListenError('No audio was captured. Hold near the playing music and try again.');
          return;
        }

        const audioBlob = new Blob(chunks, { type: recordedMimeRef.current });
        if (audioBlob.size < 400) {
          setSongListenPhase('not_found');
          setSongListenError('Recording was too short. Let it listen for a few seconds.');
          return;
        }
        if (hasAnalyserRef.current && peakAudioLevelRef.current < 3) {
          setSongListenPhase('not_found');
          setSongListenError('No music sound reached the microphone. Turn up the volume or hold closer and retry.');
          return;
        }

        setSongListenPhase('analyzing');
        try {
          const base64 = await blobToBase64(audioBlob);
          const result = await recognizeSongAudioApi(base64, recordedMimeRef.current);
          if (listenCancelledRef.current) return;

          setRecognitionResult(result);
          if (result.recognized && result.searchQuery) {
            setSongListenPhase('matched');
            onNotify(`Identified: ${result.songTitle || result.searchQuery}`);
          } else {
            setSongListenPhase('not_found');
            setSongListenError(
              result.notes || 'Could not identify the song. Hold closer to the music and try again.'
            );
          }
        } catch (err) {
          if (listenCancelledRef.current) return;
          setSongListenPhase('error');
          setSongListenError(
            err instanceof Error ? err.message : 'Song recognition failed. Please try again.'
          );
        }
      };

      setSongListenPhase('recording');
      recorder.start(250);

      const startedAt = Date.now();
      listenTimerRef.current = window.setInterval(() => {
        const secs = Math.min(LISTEN_DURATION_SECONDS, (Date.now() - startedAt) / 1000);
        setListenElapsed(secs);
        if (secs >= LISTEN_DURATION_SECONDS) {
          if (listenTimerRef.current !== null) {
            window.clearInterval(listenTimerRef.current);
            listenTimerRef.current = null;
          }
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            try {
              mediaRecorderRef.current.stop();
            } catch {
              // ignore
            }
          }
        }
      }, 100);
    } catch (err) {
      cleanupAudioCapture();
      setSongListenPhase('error');
      const domErr = err as { name?: string };
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setSongListenError(
          'Microphone access was blocked. Allow microphone permission to listen to playing songs.'
        );
      } else if (domErr?.name === 'NotFoundError') {
        setSongListenError('No microphone detected on this device.');
      } else {
        setSongListenError('Could not access the microphone. Please check permissions and retry.');
      }
    }
  }, [cleanupAudioCapture, onBeforeMicStart, onNotify]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      listenCancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupAudioCapture();
    };
  }, [cleanupAudioCapture]);

  const startVoiceSearch = useCallback(
    (langOverride?: string) => {
      setMicMenuOpen(false);
      onBeforeMicStart?.();
      const win = window as unknown as WindowWithSpeech;
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechCtor) {
        onNotify('Voice speech search is not supported in this browser.');
        return;
      }

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }

      const recognition = new SpeechCtor();
      recognition.lang = langOverride || voiceLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      latestTranscriptRef.current = '';
      submittedRef.current = false;
      setLiveTranscript('');
      setVoiceError(null);
      setVoiceModalOpen(true);

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = '';
        let finalText = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalText += text;
          } else {
            interim += text;
          }
        }
        const combined = (finalText || interim).trim();
        latestTranscriptRef.current = combined;
        setLiveTranscript(combined);

        if (finalText.trim() && !submittedRef.current) {
          submittedRef.current = true;
          const cleanQuery = finalText.trim();
          onSearchChange(cleanQuery);
          onSearchSubmit(cleanQuery);
          setIsListening(false);
          setVoiceModalOpen(false);
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError(
            'Microphone access was blocked. Allow microphone permission to search by voice.'
          );
        } else if (event.error === 'no-speech') {
          setVoiceError('No speech detected. Tap the microphone to try again.');
        } else if (event.error === 'audio-capture') {
          setVoiceError('No microphone detected on this device.');
        } else if (event.error !== 'aborted') {
          setVoiceError('Voice recognition interrupted. Tap retry to speak again.');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        const captured = latestTranscriptRef.current.trim();
        if (captured && !submittedRef.current) {
          submittedRef.current = true;
          onSearchChange(captured);
          onSearchSubmit(captured);
          setVoiceModalOpen(false);
        }
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        setIsListening(false);
        setVoiceError('Could not start voice capture. Try again.');
      }
    },
    [voiceLang, onBeforeMicStart, onNotify, onSearchChange, onSearchSubmit]
  );

  const handleMicTriggerClick = () => {
    if (isListening) {
      stopVoiceSearch();
      return;
    }
    setMicMenuOpen((prev) => !prev);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed) {
      onSearchSubmit(trimmed);
      inputRef.current?.blur();
    }
  };

  const isAnyAudioActive = isListening || songListenPhase === 'recording' || songListenPhase === 'analyzing';

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-40 h-14 bg-[#F6F6F8]/92 dark:bg-[#0A0A0C]/92 backdrop-blur-md border-b border-black/[0.08] dark:border-white/[0.08]">
        <div className="h-full max-w-[1440px] mx-auto px-2.5 sm:px-6 flex items-center justify-between gap-1.5 sm:gap-8">
          {/* Left Zone: RECO Pro Wordmark */}
          <button
            type="button"
            onClick={onLogoClick}
            className="flex items-center gap-1.5 min-h-[44px] whitespace-nowrap shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] rounded-lg px-1"
            aria-label="RECO Pro Home"
          >
            {customUi?.brandEmoji && (
              <span className="text-base leading-none" aria-hidden="true">
                {customUi.brandEmoji}
              </span>
            )}
            <span
              style={
                customUi?.accentColor && /^#[0-9a-fA-F]{6}$/.test(customUi.accentColor)
                  ? { color: customUi.accentColor }
                  : undefined
              }
              className="font-display text-lg font-bold tracking-tight text-[#111114] dark:text-[#F5F5F7] group-hover:text-[#FF3B5C] transition-colors"
            >
              RECO Pro
            </span>
            {customUi?.brandLabel && (
              <span className="hidden sm:inline text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                · {customUi.brandLabel}
              </span>
            )}
          </button>

          {/* Center Zone: Active YouTube Music Search Bar + Dual-Mode Mic Popover */}
          <div className="flex-1 max-w-xl flex items-center gap-2">
            <form onSubmit={handleSubmit} className="flex-1" role="search">
              <div className="relative flex items-center">
                <Search
                  className="w-4 h-4 text-zinc-500 dark:text-zinc-400 absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={inputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search songs, artists, moods..."
                  aria-label="Search YouTube music"
                  className="w-full h-10 pl-10 pr-10 rounded-xl text-sm bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-[#F5F5F7] placeholder:text-zinc-500 dark:placeholder:text-zinc-400 border border-transparent focus:border-[#FF3B5C]/60 focus:bg-white dark:focus:bg-[#141418] focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={onClearSearch}
                    aria-label="Clear search"
                    className="absolute right-1.5 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>

            {/* Dual-Mode Mic Button + Popover Menu (Speak vs. Listen to Song) */}
            <div ref={micMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={handleMicTriggerClick}
                aria-label="Voice and song listening search options"
                aria-expanded={micMenuOpen}
                aria-haspopup="menu"
                title="Voice & Song Recognition"
                className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                  isAnyAudioActive || micMenuOpen
                    ? 'bg-[#FF3B5C] text-white'
                    : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.13]'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {micMenuOpen && (
                <div
                  role="menu"
                  aria-label="Choose audio search mode"
                  className="fixed sm:absolute right-3 sm:right-0 top-[60px] sm:top-full sm:mt-2 w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.12] shadow-2xl p-2 z-[60]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => startVoiceSearch()}
                    className="w-full min-h-[56px] px-3.5 py-3 rounded-xl flex items-center gap-3.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                  >
                    <span className="w-10 h-10 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-[#111114] dark:text-white flex items-center justify-center shrink-0">
                      <Mic className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[#111114] dark:text-white">
                        Speak to Search
                      </span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Say a song title, artist, or mood
                      </span>
                    </span>
                  </button>

                  <div className="my-1 h-px bg-black/[0.06] dark:bg-white/[0.07]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void startSongListening()}
                    className="w-full min-h-[56px] px-3.5 py-3 rounded-xl flex items-center gap-3.5 text-left hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                  >
                    <span className="w-10 h-10 rounded-xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center shrink-0">
                      <AudioLines className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[#111114] dark:text-white">
                        Listen to Song
                      </span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Identify playing music — no speaking needed
                      </span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Photo Status Song Analyzer Button (right next to Mic & Profile Icon) */}
            <button
              type="button"
              onClick={() => {
                setMicMenuOpen(false);
                onOpenPhotoMatcher();
              }}
              aria-label="Upload photo to find matching status songs"
              title="Match Status Songs from Photo"
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 hover:bg-[#FF3B5C] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
          </div>

          {/* Right Zone: In-App Install Button + User Profile Icon with quick access to Settings */}
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact onNotify={onNotify} />
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="User profile and settings"
              className="flex items-center gap-2 min-w-[44px] min-h-[44px] pl-1 pr-1 sm:pr-2.5 rounded-full hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
            >
              <img
                src={profile.avatarUrl || authUser?.photoURL || USER_AVATAR_URL}
                alt={
                  profile.name && profile.name !== 'Guest Account'
                    ? profile.name
                    : authUser
                      ? authUser.displayName
                      : 'Guest Account'
                }
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
              />
              <SlidersHorizontal
                className="hidden sm:block w-4 h-4 text-zinc-500 dark:text-zinc-400"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </header>

      {/* Option 1 Modal: Speak to Search (Voice Speech Recognition) */}
      {voiceModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Voice song search"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141418] border border-black/10 dark:border-white/10 p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white">
                  {isListening ? 'Listening for your voice…' : 'Speak to Search'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Say a song name, singer, or language
                </p>
              </div>
              <button
                type="button"
                onClick={closeVoiceModal}
                aria-label="Close voice search"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center py-4">
              <button
                type="button"
                onClick={() => (isListening ? stopVoiceSearch() : startVoiceSearch())}
                aria-label={isListening ? 'Stop listening' : 'Start listening again'}
                className={`w-20 h-20 rounded-full flex items-center justify-center transition-transform active:scale-95 ${
                  isListening
                    ? 'bg-[#FF3B5C] text-white ring-8 ring-[#FF3B5C]/20'
                    : 'bg-black/[0.07] dark:bg-white/[0.1] text-[#111114] dark:text-white hover:bg-[#FF3B5C] hover:text-white'
                }`}
              >
                {isListening ? <Mic className="w-8 h-8" /> : <MicOff className="w-8 h-8" />}
              </button>

              <p className="mt-5 text-base font-medium text-[#111114] dark:text-white min-h-[28px]">
                {liveTranscript
                  ? `“${liveTranscript}”`
                  : isListening
                    ? 'Speak a song title, artist, or mood'
                    : 'Tap the microphone to try again'}
              </p>

              {voiceError && (
                <p role="alert" className="mt-2 text-xs text-[#FF3B5C] leading-relaxed">
                  {voiceError}
                </p>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-black/[0.08] dark:border-white/[0.08]">
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-2">Voice recognition language</p>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_LANGS.map((l) => {
                  const active = voiceLang === l.code;
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => {
                        setVoiceLang(l.code);
                        startVoiceSearch(l.code);
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#111114] text-white dark:bg-white dark:text-[#111114]'
                          : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                      }`}
                    >
                      {l.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  closeVoiceModal();
                  void startSongListening();
                }}
                className="min-h-[42px] px-3 rounded-xl text-xs font-medium text-[#FF3B5C] hover:bg-[#FF3B5C]/10 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <AudioLines className="w-3.5 h-3.5" />
                <span>Switch to Listen to Song</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeVoiceModal}
                  className="min-h-[42px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  Cancel
                </button>
                {liveTranscript.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      const q = liveTranscript.trim();
                      submittedRef.current = true;
                      closeVoiceModal();
                      onSearchChange(q);
                      onSearchSubmit(q);
                    }}
                    className="min-h-[42px] px-5 rounded-xl bg-[#FF3B5C] text-white text-xs font-medium hover:bg-[#e82d4d]"
                  >
                    Search Song
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Option 2 Modal: Listen to Song Directly (No Speaking Needed) */}
      {songListenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Listen to identify a playing song"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141418] border border-black/10 dark:border-white/10 p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white">
                  {songListenPhase === 'recording'
                    ? 'Listening to Music…'
                    : songListenPhase === 'analyzing'
                      ? 'Identifying Song…'
                      : songListenPhase === 'matched'
                        ? 'Song Found'
                        : 'Listen to Song'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Hold near the speaker or playing audio — no need to speak
                </p>
              </div>
              <button
                type="button"
                onClick={closeSongListenModal}
                aria-label="Close song listener"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Recording State with Live Audio Spectrum Visualizer */}
            {songListenPhase === 'recording' && (
              <div className="py-5 flex flex-col items-center text-center">
                <div className="w-full h-24 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] px-4 flex items-center justify-center gap-1.5">
                  {spectrumBars.map((heightPct, idx) => (
                    <span
                      key={idx}
                      style={{ transform: `scaleY(${Math.max(0.15, heightPct / 100)})` }}
                      className="w-2 h-16 rounded-full bg-[#FF3B5C] origin-center transition-transform duration-75"
                    />
                  ))}
                </div>

                <p className="mt-4 font-mono tabular-nums text-sm font-semibold text-[#111114] dark:text-white">
                  0:0{Math.floor(listenElapsed)} / 0:0{LISTEN_DURATION_SECONDS}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Capturing melody and vocals automatically…
                </p>

                <div className="mt-5 flex items-center gap-2.5">
                  {listenElapsed >= 1.5 && (
                    <button
                      type="button"
                      onClick={stopRecordingAndIdentify}
                      className="min-h-[44px] px-5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      Identify Now
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closeSongListenModal}
                    className="min-h-[44px] px-4 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.14]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Analyzing State */}
            {songListenPhase === 'analyzing' && (
              <div className="py-10 flex flex-col items-center text-center">
                <div className="w-16 h-16 rounded-full bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center">
                  <Loader2 className="w-8 h-8 animate-spin" />
                </div>
                <p className="mt-4 text-sm font-semibold text-[#111114] dark:text-white">
                  Matching melody &amp; finding tracks on YouTube…
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  This takes just a moment
                </p>
              </div>
            )}

            {/* Matched State */}
            {songListenPhase === 'matched' && recognitionResult && (
              <div className="py-2 space-y-4">
                <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.05] p-4 flex items-center gap-3.5">
                  {recognitionResult.tracks[0] ? (
                    <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0">
                      <TrackThumbnail
                        src={recognitionResult.tracks[0].thumbnail}
                        alt={recognitionResult.songTitle || 'Matched song'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
                      <AudioLines className="w-7 h-7" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-base font-bold text-[#111114] dark:text-white truncate">
                      {recognitionResult.songTitle}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 truncate mt-0.5">
                      {[recognitionResult.artist, recognitionResult.language]
                        .filter(Boolean)
                        .join(' · ') || 'Matched from playing audio'}
                    </p>
                    {recognitionResult.notes && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">
                        {recognitionResult.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Top Matched Playable Tracks (pick exact version immediately) */}
                {recognitionResult.tracks.length > 1 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 px-1">
                      Best Matches · Tap to Play
                    </p>
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] rounded-xl border border-black/[0.07] dark:border-white/[0.08] overflow-hidden">
                      {recognitionResult.tracks.slice(0, 3).map((matchedTrack, matchIdx) => (
                        <button
                          key={`${matchedTrack.videoId}-${matchIdx}`}
                          type="button"
                          onClick={() => {
                            const title =
                              recognitionResult.songTitle ||
                              recognitionResult.searchQuery ||
                              matchedTrack.title;
                            const tracks = recognitionResult.tracks;
                            closeSongListenModal();
                            onPlayTrackInFeed(tracks, matchIdx, title);
                          }}
                          className="w-full px-3 py-2.5 flex items-center gap-3 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                        >
                          <div className="relative w-11 h-9 rounded-lg overflow-hidden shrink-0">
                            <TrackThumbnail
                              src={matchedTrack.thumbnail}
                              alt={matchedTrack.title}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-black/35 flex items-center justify-center">
                              <Play className="w-3.5 h-3.5 text-white fill-white" />
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                              {matchedTrack.title}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                              {matchedTrack.artist}
                              {matchedTrack.duration ? ` · ${matchedTrack.duration}` : ''}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {recognitionResult.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const title = recognitionResult.songTitle || recognitionResult.searchQuery || 'Identified Song';
                        const tracks = recognitionResult.tracks;
                        closeSongListenModal();
                        onPlayTrackInFeed(tracks, 0, title);
                      }}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Play Now</span>
                    </button>
                  )}

                  {recognitionResult.searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        const q = recognitionResult.searchQuery || '';
                        const tracks = recognitionResult.tracks;
                        closeSongListenModal();
                        onSearchChange(q);
                        onSongRecognized(q, tracks);
                      }}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-90 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity whitespace-nowrap"
                    >
                      <Search className="w-4 h-4" />
                      <span>View Results</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => void startSongListening()}
                    className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Listen Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeSongListenModal}
                    className="min-h-[40px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* Not Found / Error State */}
            {(songListenPhase === 'not_found' || songListenPhase === 'error') && (
              <div className="py-5 flex flex-col items-center text-center">
                <div className="w-16 h-16 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[#FF3B5C] flex items-center justify-center">
                  <AudioLines className="w-7 h-7" />
                </div>
                <p role="alert" className="mt-4 text-sm font-medium text-[#111114] dark:text-white leading-relaxed max-w-xs">
                  {songListenError || 'Could not catch a clear song. Move closer to the music and try again.'}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void startSongListening()}
                    className="min-h-[44px] px-5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Listen Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeSongListenModal();
                      startVoiceSearch();
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium text-[#111114] dark:text-white hover:bg-black/[0.09] dark:hover:bg-white/[0.14] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Speak Instead</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
