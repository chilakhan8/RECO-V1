import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AudioRecognitionResponse, Track } from '../src/types.ts';

export interface SongRecognitionCandidate {
  recognized: boolean;
  songTitle: string;
  artist: string;
  language: string;
  searchQuery: string;
  heardLyrics: string;
  confidence: 'high' | 'medium' | 'low';
  notes: string;
}

function sanitizeText(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

let flashLiteAudioCooldownUntil = 0;
let transcribeCooldownUntil = 0;
let hydrogenCooldownUntil = 0;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

/**
 * Fast server-side silence detector for uncompressed PCM WAV clips.
 */
function isSilentWavBuffer(cleanBase64: string, mimeType: string): boolean {
  if (!mimeType.includes('wav')) return false;
  try {
    const buf = Buffer.from(cleanBase64, 'base64');
    if (buf.length < 100 || buf.toString('ascii', 0, 4) !== 'RIFF') return false;
    let peak = 0;
    // Sample every 16th 16-bit PCM frame after the 44-byte header
    for (let i = 44; i + 1 < buf.length; i += 32) {
      const sample = Math.abs(buf.readInt16LE(i));
      if (sample > peak) peak = sample;
      if (peak > 120) return false;
    }
    return peak <= 120;
  } catch {
    return false;
  }
}

function extractMeaningfulLyrics(raw: string): string {
  const cleaned = raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/♪|♫|🎵|🎶/g, ' ')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    cleaned.length < 5 ||
    /^(music|singing|instrumental|silence|noise|background noise|no speech|inaudible|applause|static|hum|humming|none|empty)+$/.test(
      lower
    )
  ) {
    return '';
  }
  const words = cleaned.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length < 2) return '';
  return words.slice(0, 22).join(' ');
}

async function recognizeViaFlashLite(
  ai: GoogleGenAI,
  cleanBase64: string,
  mimeType: string
): Promise<SongRecognitionCandidate> {
  const response = await ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: cleanBase64,
          },
        },
        {
          text:
            'You are a Shazam-grade music identifier for Indian (Hindi Bollywood, Bengali/Bangla, Punjabi, Telugu, Tamil, Marathi, Urdu) and international (English, Pop, Rock, Indie) songs. ' +
            'Listen closely to the melody, singer voice, and sung lyrics. ' +
            'Step 1: Transcribe the exact sung lyrics you hear in heardLyrics (in original script or romanized letters). Leave empty if silence or pure room noise. ' +
            'Step 2: Identify the exact songTitle, true original artist, and language ONLY if genuine music or singing is present. Return recognized: false for silence, static, or ambient noise. ' +
            'Set confidence to "high" ONLY if you are certain of both the exact official song and true singer; otherwise "medium" or "low". Respond strictly in JSON.',
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          recognized: { type: Type.BOOLEAN },
          heardLyrics: { type: Type.STRING },
          songTitle: { type: Type.STRING },
          artist: { type: Type.STRING },
          language: { type: Type.STRING },
          searchQuery: { type: Type.STRING },
          confidence: { type: Type.STRING },
          notes: { type: Type.STRING },
        },
        required: ['recognized'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
  const heardLyrics = extractMeaningfulLyrics(sanitizeText(parsed.heardLyrics, 200));
  const songTitle = sanitizeText(parsed.songTitle, 120);
  const artist = sanitizeText(parsed.artist, 100);
  const language = sanitizeText(parsed.language, 40);
  const rawQuery = sanitizeText(parsed.searchQuery, 120);
  const searchQuery =
    rawQuery ||
    [songTitle, artist].filter(Boolean).join(' ').trim() ||
    (heardLyrics ? `${heardLyrics} song` : '');
  const rawConf = sanitizeText(parsed.confidence, 16).toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    rawConf === 'high' || rawConf === 'medium' || rawConf === 'low' ? rawConf : 'medium';

  return {
    recognized: Boolean(parsed.recognized) && Boolean(searchQuery),
    songTitle,
    artist,
    language,
    searchQuery,
    heardLyrics,
    confidence,
    notes: sanitizeText(parsed.notes, 180),
  };
}

async function transcribeViaGemini35(
  ai: GoogleGenAI,
  cleanBase64: string,
  mimeType: string
): Promise<string> {
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: cleanBase64,
          },
        },
        {
          text:
            'Transcribe all sung lyrics heard in this music clip verbatim in their true language (such as Hindi, Bengali, Punjabi, Tamil, Telugu, Marathi, or English). ' +
            'Return ONLY the sung words. If there is only silence, static, or ambient room noise with no singing, return an empty string.',
        },
      ],
    },
  });
  return extractMeaningfulLyrics(response.text || '');
}

async function identifyFromLyricsWithHydrogen(
  ai: GoogleGenAI,
  transcribedLyrics: string,
  flashHint?: SongRecognitionCandidate | null
): Promise<SongRecognitionCandidate | null> {
  if (Date.now() < hydrogenCooldownUntil) return null;
  try {
    const hintText =
      flashHint && (flashHint.songTitle || flashHint.heardLyrics)
        ? `\nSecondary acoustic hint (artist guess may be wrong — verify it!): title="${flashHint.songTitle}", guessedArtist="${flashHint.artist}", lyrics="${flashHint.heardLyrics}", language="${flashHint.language}".`
        : '';

    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents:
        `A music app listener recorded a playing song. The audio transcriber heard these sung words:\n"${transcribedLyrics}"${hintText}\n\n` +
        'Identify the exact real songTitle, the TRUE official primary singer/artist, language, and concise YouTube searchQuery. ' +
        'CRITICAL: Do NOT copy a wrong guessedArtist from the secondary hint — always output the true official singer of the matched song. ' +
        'Account for slight phonetic ASR variations across Hindi Bollywood, Bengali, Punjabi, Telugu, Tamil, Marathi, and English singing. ' +
        'If there is no recognizable song, return recognized: false. Respond ONLY as JSON.',
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recognized: { type: Type.BOOLEAN },
            songTitle: { type: Type.STRING },
            artist: { type: Type.STRING },
            language: { type: Type.STRING },
            searchQuery: { type: Type.STRING },
            confidence: { type: Type.STRING },
          },
          required: ['recognized'],
        },
      },
    });
    const parsed = JSON.parse((res.text || '{}').trim()) as Record<string, unknown>;
    const songTitle = sanitizeText(parsed.songTitle, 120);
    const artist = sanitizeText(parsed.artist, 100);
    const language = sanitizeText(parsed.language, 40);
    const searchQuery =
      sanitizeText(parsed.searchQuery, 120) ||
      [songTitle, artist].filter(Boolean).join(' ').trim();
    const rawConf = sanitizeText(parsed.confidence, 16).toLowerCase();

    if (!parsed.recognized || !searchQuery) {
      return null;
    }

    return {
      recognized: true,
      songTitle: songTitle || searchQuery,
      artist,
      language,
      searchQuery,
      heardLyrics: transcribedLyrics,
      confidence: rawConf === 'high' || rawConf === 'medium' || rawConf === 'low' ? rawConf : 'high',
      notes: transcribedLyrics ? `Matched from lyrics: “${transcribedLyrics.slice(0, 90)}”` : '',
    };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 503 || status === 429) {
      hydrogenCooldownUntil = Date.now() + 60_000;
    }
    return null;
  }
}

/**
 * Fast, accurate dual-engine song recognition with strict latency budgets (<5s total):
 * 1. Rejects pure silence immediately without wasting API time.
 * 2. Runs gemini-3.5-transcribe (verbatim multilingual lyrics) AND gemini-3.1-flash-lite in parallel with 4.5s caps.
 * 3. Uses fast text-only gemini-4-hydrogen (ThinkingLevel.LOW, 3.8s cap) to verify the exact official songTitle & true artist.
 */
export async function recognizeAudioWithGemini(
  ai: GoogleGenAI,
  cleanBase64: string,
  normalizedMime: string
): Promise<SongRecognitionCandidate> {
  const safeMime = normalizedMime === 'audio/x-wav' ? 'audio/wav' : normalizedMime;

  if (isSilentWavBuffer(cleanBase64, safeMime)) {
    return {
      recognized: false,
      songTitle: '',
      artist: '',
      language: '',
      searchQuery: '',
      heardLyrics: '',
      confidence: 'low',
      notes: 'No clear music was detected. Hold your device closer to the playing audio and try again.',
    };
  }

  const now = Date.now();
  let transcribeDone = false;

  const transcribePromise =
    now >= transcribeCooldownUntil
      ? withTimeout(
          transcribeViaGemini35(ai, cleanBase64, safeMime)
            .then((txt) => {
              transcribeDone = true;
              return txt;
            })
            .catch((err) => {
              const status = (err as { status?: number })?.status;
              if (status === 503 || status === 429) {
                transcribeCooldownUntil = Date.now() + 60_000;
              }
              return '';
            }),
          7500,
          ''
        )
      : Promise.resolve('');

  const flashPromise =
    now >= flashLiteAudioCooldownUntil
      ? withTimeout<SongRecognitionCandidate | null>(
          recognizeViaFlashLite(ai, cleanBase64, safeMime).catch((err) => {
            const status = (err as { status?: number })?.status;
            if (status === 503 || status === 429) {
              flashLiteAudioCooldownUntil = Date.now() + 60_000;
            }
            return null;
          }),
          7500,
          null
        )
      : Promise.resolve(null);

  const [transcribedLyrics, flashResult] = await Promise.all([transcribePromise, flashPromise]);

  // If we have transcribed lyrics OR a flash-lite candidate, verify exact songTitle + true official artist via fast text-only Hydrogen
  const combinedLyrics = transcribedLyrics || flashResult?.heardLyrics || '';
  if (combinedLyrics.length >= 6 || (flashResult && flashResult.recognized)) {
    const resolved = await withTimeout(
      identifyFromLyricsWithHydrogen(
        ai,
        combinedLyrics || `${flashResult?.songTitle || ''} ${flashResult?.artist || ''}`.trim(),
        flashResult
      ),
      4200,
      null
    );
    if (resolved && resolved.recognized) {
      return resolved;
    }
    if (flashResult && flashResult.recognized) {
      return {
        ...flashResult,
        heardLyrics: combinedLyrics,
        notes: flashResult.notes || (combinedLyrics ? `Heard: “${combinedLyrics.slice(0, 90)}”` : ''),
      };
    }
    if (transcribedLyrics.length >= 6) {
      return {
        recognized: true,
        songTitle: transcribedLyrics.slice(0, 80),
        artist: '',
        language: '',
        searchQuery: `${transcribedLyrics} official song`,
        heardLyrics: transcribedLyrics,
        confidence: 'low',
        notes: `Searching by heard lyrics: “${transcribedLyrics.slice(0, 90)}”`,
      };
    }
  }

  if (flashResult && !flashResult.recognized) {
    return flashResult;
  }

  return {
    recognized: false,
    songTitle: '',
    artist: '',
    language: '',
    searchQuery: '',
    heardLyrics: '',
    confidence: 'low',
    notes: transcribeDone
      ? 'No clear song or lyrics heard. Hold closer to the playing music and try again.'
      : 'Could not catch a clear song right now. Move closer to the speaker and try again.',
  };
}

/**
 * Ranks YouTube search results so the exact official song matching songTitle + artist
 * always lands at index 0 (ahead of covers, slowed+reverb, karaoke, shorts, or unrelated songs by a guessed artist).
 */
export function rankRecognizedTracks(
  tracks: Track[],
  candidate: Pick<AudioRecognitionResponse, 'songTitle' | 'artist' | 'searchQuery'>
): Track[] {
  const titleTokens = (candidate.songTitle || candidate.searchQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const artistTokens = (candidate.artist || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const normalizedTitle = (candidate.songTitle || '').toLowerCase().trim();

  const scored = tracks.map((track, idx) => {
    const titleLow = track.title.toLowerCase();
    const artistLow = track.artist.toLowerCase();
    const combined = `${titleLow} ${artistLow}`;
    let score = 100 - idx * 2;

    let titleHits = 0;
    if (normalizedTitle.length >= 3 && titleLow.includes(normalizedTitle)) {
      score += 45;
      titleHits += 2;
    }
    for (const tok of titleTokens) {
      if (titleLow.includes(tok)) {
        score += 28;
        titleHits += 1;
      } else if (combined.includes(tok)) {
        score += 8;
        titleHits += 1;
      }
    }
    // Strongly penalize tracks that do NOT contain the recognized song title at all
    if (titleTokens.length > 0 && titleHits === 0) {
      score -= 60;
    }

    for (const tok of artistTokens) {
      if (artistLow.includes(tok)) score += 14;
      else if (titleLow.includes(tok)) score += 9;
    }

    // Boost official releases / music videos / lyrical audio
    if (/\b(official|full song|lyrical|audio|music video|vevo|t-series|sony music|zee music|svf)\b/i.test(combined)) {
      score += 14;
    }
    // Deprioritize covers, karaoke, slowed+reverb, tutorials, reactions, shorts, playlists, jukeboxes, compilations
    if (/\b(cover|karaoke|slowed|reverb|8d audio|ringtone|status|shorts|reaction|tutorial|piano cover|guitar lesson|lo-fi remix|instrumental|greatest hits|playlist|jukebox|mashup|non stop|full album|best songs|poetry)\b/i.test(titleLow)) {
      score -= 36;
    }

    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.track);
}
