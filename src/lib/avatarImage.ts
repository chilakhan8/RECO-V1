export interface NameSuggestion {
  name: string;
  vibe: 'Melody' | 'Night' | 'Desi' | 'Indie' | 'Chill';
  tags: string[];
}

export const NAME_VIBES: Array<'All' | NameSuggestion['vibe']> = [
  'All',
  'Melody',
  'Night',
  'Desi',
  'Indie',
  'Chill',
];

export const CURATED_NAMES: NameSuggestion[] = [
  { name: 'Aarav Beats', vibe: 'Desi', tags: ['bollywood', 'hindi', 'rhythm', 'boy'] },
  { name: 'Meera Melody', vibe: 'Melody', tags: ['singer', 'soft', 'romantic', 'girl'] },
  { name: 'Rohan Reverb', vibe: 'Indie', tags: ['guitar', 'studio', 'acoustic', 'boy'] },
  { name: 'Ananya Acoustic', vibe: 'Melody', tags: ['unplugged', 'vocal', 'warm', 'girl'] },
  { name: 'Kabir Midnight', vibe: 'Night', tags: ['late', 'drive', 'moon', 'boy'] },
  { name: 'Zoya LoFi', vibe: 'Chill', tags: ['study', 'rain', 'calm', 'girl'] },
  { name: 'Dev Rhythm', vibe: 'Desi', tags: ['tabla', 'beat', 'desi', 'boy'] },
  { name: 'Ira Echo', vibe: 'Indie', tags: ['dreamy', 'synth', 'alt', 'girl'] },
  { name: 'Vihaan Vinyl', vibe: 'Chill', tags: ['retro', 'classic', 'warm', 'boy'] },
  { name: 'Tara Twilight', vibe: 'Night', tags: ['stars', 'evening', 'slow', 'girl'] },
  { name: 'Arjun Bassline', vibe: 'Desi', tags: ['bass', 'party', 'groove', 'boy'] },
  { name: 'Naina Notes', vibe: 'Melody', tags: ['piano', 'soul', 'lyrics', 'girl'] },
  { name: 'Reyansh Radio', vibe: 'Indie', tags: ['fm', 'discover', 'mix', 'boy'] },
  { name: 'Sana Serenity', vibe: 'Chill', tags: ['peace', 'ambient', 'monsoon', 'girl'] },
  { name: 'Neel Nocturne', vibe: 'Night', tags: ['night', 'owl', 'city', 'boy'] },
  { name: 'Diya Drift', vibe: 'Chill', tags: ['roadtrip', 'breeze', 'smooth', 'girl'] },
  { name: 'Kian Chord', vibe: 'Melody', tags: ['harmony', 'strings', 'pop', 'boy'] },
  { name: 'Riya Raag', vibe: 'Desi', tags: ['classical', 'sufi', 'soul', 'girl'] },
  { name: 'Samir Synth', vibe: 'Indie', tags: ['electronic', 'wave', 'modern', 'boy'] },
  { name: 'Aisha Aura', vibe: 'Night', tags: ['velvet', 'glow', 'dream', 'girl'] },
  { name: 'Ishaan Indie', vibe: 'Indie', tags: ['folk', 'coffee', 'fresh', 'boy'] },
  { name: 'Kavya Cadence', vibe: 'Melody', tags: ['poetry', 'voice', 'sweet', 'girl'] },
  { name: 'Zaid Tempo', vibe: 'Desi', tags: ['rap', 'hiphop', 'pulse', 'boy'] },
  { name: 'Maya Monsoon', vibe: 'Chill', tags: ['rain', 'chai', 'cozy', 'girl'] },
];

const ADJECTIVES = [
  'Velvet',
  'Midnight',
  'Acoustic',
  'Golden',
  'LoFi',
  'Moonlit',
  'Cosmic',
  'Soulful',
  'Electric',
  'Monsoon',
  'Neon',
  'Vinyl',
];

const NOUNS = [
  'Listener',
  'Melody',
  'Groove',
  'Echo',
  'Rhythm',
  'Pulse',
  'Drift',
  'Chord',
  'Wave',
  'Harmony',
  'Vibe',
  'Tune',
];

export function generateRandomDisplayName(exclude?: string): string {
  for (let attempt = 0; attempt < 6; attempt++) {
    const useCurated = Math.random() < 0.6;
    const candidate = useCurated
      ? CURATED_NAMES[Math.floor(Math.random() * CURATED_NAMES.length)].name
      : `${ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]} ${NOUNS[Math.floor(Math.random() * NOUNS.length)]}`;
    if (!exclude || candidate.toLowerCase() !== exclude.trim().toLowerCase()) {
      return candidate;
    }
  }
  return 'Velvet Melody';
}

export function deriveHandleFromName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 18);
  return `@${cleaned || 'listener'}`;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);

/**
 * Center-crops and compresses a user-selected image file into a compact square JPEG data URL
 * suitable for profile persistence and live sync across chats and live rooms.
 */
export async function processAvatarImageFile(file: File): Promise<string> {
  if (!file || (!ALLOWED_IMAGE_MIMES.has(file.type.toLowerCase()) && !file.type.startsWith('image/'))) {
    throw new Error('Please choose a valid JPG, PNG, or WebP photo.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Photo is too large. Please choose an image under 12 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image. Try another photo.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Selected image has invalid dimensions.');
    }

    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);

    const renderAt = (targetSize: number, quality: number): string => {
      const canvas = document.createElement('canvas');
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Image processing is not supported in this browser.');
      }
      ctx.fillStyle = '#141418';
      ctx.fillRect(0, 0, targetSize, targetSize);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
      return canvas.toDataURL('image/jpeg', quality);
    };

    let dataUrl = renderAt(256, 0.82);
    if (dataUrl.length > 130_000) {
      dataUrl = renderAt(224, 0.72);
    }
    if (dataUrl.length > 130_000) {
      dataUrl = renderAt(192, 0.65);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
