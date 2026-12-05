import type { MoodId } from '../types';

export const USER_AVATAR_URL = '/src/assets/images/user_profile_avatar_1796458730528.jpg';

export interface MoodDefinition {
  id: MoodId;
  label: string;
  subtitle: string;
  query: string;
  imageUrl?: string;
  gradientClass: string;
}

export const MOOD_DEFINITIONS: MoodDefinition[] = [
  {
    id: 'chill',
    label: 'Chill',
    subtitle: 'Warm vinyl, sunset R&B & easy grooves',
    query: 'chill indie r&b music video',
    imageUrl: '/src/assets/images/mood_chill_lounge_1796458732901.jpg',
    gradientClass: 'from-amber-950/90 via-stone-900/70 to-black/90',
  },
  {
    id: 'workout',
    label: 'Workout',
    subtitle: 'High-BPM hip-hop, bass & kinetic momentum',
    query: 'workout high energy hip hop edm music',
    imageUrl: '/src/assets/images/mood_workout_energy_1796458730597.jpg',
    gradientClass: 'from-rose-950/90 via-neutral-900/75 to-black/90',
  },
  {
    id: 'lofi',
    label: 'Lo-Fi',
    subtitle: 'Dusty tape beats, jazz chords & midnight calm',
    query: 'lofi hip hop study beats chillhop',
    imageUrl: '/src/assets/images/mood_lofi_study_1796458732109.jpg',
    gradientClass: 'from-slate-900/90 via-amber-950/60 to-black/90',
  },
  {
    id: 'party',
    label: 'Party',
    subtitle: 'Club rhythms, dance-pop & late-night hooks',
    query: 'party dance pop reggaeton club hits',
    imageUrl: '/src/assets/images/mood_party_night_1796458731494.jpg',
    gradientClass: 'from-orange-950/90 via-zinc-900/70 to-black/90',
  },
  {
    id: 'sad',
    label: 'Sad',
    subtitle: 'Acoustic ballads, quiet piano & rainy vocals',
    query: 'emotional acoustic ballad sad song official video',
    gradientClass: 'from-[#1E222D] via-[#13151C] to-[#0B0C10]',
  },
  {
    id: 'focus',
    label: 'Focus',
    subtitle: 'Deep ambient, synth textures & instrumental flow',
    query: 'deep focus ambient electronic instrumental music',
    gradientClass: 'from-[#1A2421] via-[#121716] to-[#0B0D0C]',
  },
];

export interface GenreDefinition {
  id: string;
  label: string;
  descriptor: string;
  query: string;
}

export const GENRE_DIRECTORY: GenreDefinition[] = [
  { id: 'Pop', label: 'Pop', descriptor: 'Chart anthems & hook-driven vocals', query: 'pop official music video' },
  { id: 'Hip-Hop', label: 'Hip-Hop', descriptor: 'Boom-bap, trap & lyricism', query: 'hip hop rap official music video' },
  { id: 'Indie Rock', label: 'Indie Rock', descriptor: 'Guitars, psych-pop & alt cuts', query: 'indie rock alternative music video' },
  { id: 'Electronic', label: 'Electronic', descriptor: 'House, garage & modular synth', query: 'electronic house dance music video' },
  { id: 'R&B & Soul', label: 'R&B & Soul', descriptor: 'Velvet vocals & neo-soul grooves', query: 'r&b soul official music video' },
  { id: 'Afrobeats', label: 'Afrobeats', descriptor: 'Lagos to London percussion', query: 'afrobeats official music video' },
  { id: 'Jazz & Neo-Soul', label: 'Jazz & Neo-Soul', descriptor: 'Brass, Rhodes & midnight quartets', query: 'modern jazz neo soul live session' },
  { id: 'Synthwave', label: 'Synthwave', descriptor: 'Analog arpeggios & cinematic drive', query: 'synthwave retrowave music video' },
];

export const LANGUAGE_SECTIONS: Array<{ id: string; nativeLabel: string; region: string }> = [
  { id: 'English', nativeLabel: 'English', region: 'Global' },
  { id: 'Hindi', nativeLabel: 'हिन्दी', region: 'India' },
  { id: 'Spanish', nativeLabel: 'Español', region: 'Latin & Spain' },
  { id: 'Korean', nativeLabel: '한국어', region: 'South Korea' },
  { id: 'Japanese', nativeLabel: '日本語', region: 'Japan' },
  { id: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', region: 'Punjab & Diaspora' },
  { id: 'French', nativeLabel: 'Français', region: 'France & Francophone' },
  { id: 'Arabic', nativeLabel: 'العربية', region: 'MENA' },
];
