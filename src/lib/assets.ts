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
    id: 'romantic',
    label: 'Romantic',
    subtitle: 'Heartfelt Hindi, Bangla & soulful love melodies',
    query: 'romantic hindi bengali english love songs official video',
    gradientClass: 'from-[#3B1220] via-[#220E18] to-[#0D0A0E]',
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
    id: 'roadtrip',
    label: 'Road Trip',
    subtitle: 'Open-highway anthems, sing-alongs & breeze',
    query: 'road trip travel hindi punjabi english songs official video',
    gradientClass: 'from-[#162C34] via-[#101E24] to-[#0A0E12]',
  },
  {
    id: 'monsoon',
    label: 'Monsoon',
    subtitle: 'Rainy window acoustics, chai & soulful strings',
    query: 'monsoon rain hindi bengali romantic songs official video',
    gradientClass: 'from-[#14242F] via-[#121B24] to-[#090D12]',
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
  {
    id: 'latenight',
    label: 'Late Night',
    subtitle: 'Midnight city drives, slow R&B & quiet reverb',
    query: 'late night drive slow romantic hindi english songs',
    gradientClass: 'from-[#1A162B] via-[#12101D] to-[#09080F]',
  },
  {
    id: 'feelgood',
    label: 'Feel Good',
    subtitle: 'Bright acoustic pop, sunlit hooks & good vibes',
    query: 'feel good happy upbeat hindi english pop songs official video',
    gradientClass: 'from-[#332411] via-[#21180E] to-[#0E0B09]',
  },
  {
    id: 'retro',
    label: 'Retro Classics',
    subtitle: '90s Bollywood, Bangla gold & timeless evergreen hits',
    query: '90s evergreen hindi bengali classic hit songs official video',
    gradientClass: 'from-[#2D1F18] via-[#1B1411] to-[#0C0A09]',
  },
  {
    id: 'acoustic',
    label: 'Unplugged',
    subtitle: 'Stripped-back guitars, Coke Studio & live sessions',
    query: 'unplugged acoustic live session coke studio hindi bengali english',
    gradientClass: 'from-[#24201A] via-[#181612] to-[#0C0B0A]',
  },
  {
    id: 'devotional',
    label: 'Peace & Sufi',
    subtitle: 'Soulful Sufi qawwali, morning ragas & serene vocals',
    query: 'peaceful sufi devotional soulful indian music official video',
    gradientClass: 'from-[#282115] via-[#1A160F] to-[#0B0A08]',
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

export interface LanguageSectionItem {
  id: string;
  displayLabel: string;
  nativeLabel: string;
  region: string;
}

export const LANGUAGE_SECTIONS: LanguageSectionItem[] = [
  { id: 'Hindi', displayLabel: 'Hindi', nativeLabel: 'हिन्दी', region: 'India' },
  { id: 'Bengali', displayLabel: 'Bangla (Bengali)', nativeLabel: 'বাংলা', region: 'West Bengal & Bangladesh' },
  { id: 'English', displayLabel: 'English', nativeLabel: 'English', region: 'Global' },
  { id: 'Punjabi', displayLabel: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', region: 'Punjab & Diaspora' },
  { id: 'Telugu', displayLabel: 'Telugu', nativeLabel: 'తెలుగు', region: 'Andhra & Telangana' },
  { id: 'Marathi', displayLabel: 'Marathi', nativeLabel: 'मराठी', region: 'Maharashtra' },
  { id: 'Tamil', displayLabel: 'Tamil', nativeLabel: 'தமிழ்', region: 'Tamil Nadu & Global' },
  { id: 'Malayalam', displayLabel: 'Malayalam', nativeLabel: 'മലയാളം', region: 'Kerala' },
  { id: 'Kannada', displayLabel: 'Kannada', nativeLabel: 'ಕನ್ನಡ', region: 'Karnataka' },
  { id: 'Gujarati', displayLabel: 'Gujarati', nativeLabel: 'ગુજરાતી', region: 'Gujarat' },
  { id: 'Bhojpuri', displayLabel: 'Bhojpuri', nativeLabel: 'भोजपुरी', region: 'Bihar & UP' },
  { id: 'Assamese', displayLabel: 'Assamese', nativeLabel: 'অসমীয়া', region: 'Assam' },
  { id: 'Odia', displayLabel: 'Odia', nativeLabel: 'ଓଡ଼ିଆ', region: 'Odisha' },
  { id: 'Urdu', displayLabel: 'Urdu', nativeLabel: 'اردو', region: 'South Asia' },
  { id: 'Rajasthani', displayLabel: 'Rajasthani', nativeLabel: 'राजस्थानी', region: 'Rajasthan' },
  { id: 'Haryanvi', displayLabel: 'Haryanvi', nativeLabel: 'हरियाणवी', region: 'Haryana & NCR' },
  { id: 'Kashmiri', displayLabel: 'Kashmiri', nativeLabel: 'कश्मीरी', region: 'Jammu & Kashmir' },
  { id: 'Maithili', displayLabel: 'Maithili', nativeLabel: 'मैथिली', region: 'Mithila & Bihar' },
  { id: 'Nepali', displayLabel: 'Nepali', nativeLabel: 'नेपाली', region: 'Nepal & Northeast' },
  { id: 'Spanish', displayLabel: 'Spanish', nativeLabel: 'Español', region: 'Latin & Spain' },
  { id: 'Korean', displayLabel: 'Korean', nativeLabel: '한국어', region: 'South Korea' },
  { id: 'Japanese', displayLabel: 'Japanese', nativeLabel: '日本語', region: 'Japan' },
  { id: 'French', displayLabel: 'French', nativeLabel: 'Français', region: 'France & Francophone' },
  { id: 'Arabic', displayLabel: 'Arabic', nativeLabel: 'العربية', region: 'MENA' },
  { id: 'Portuguese', displayLabel: 'Portuguese', nativeLabel: 'Português', region: 'Brazil & Portugal' },
  { id: 'Russian', displayLabel: 'Russian', nativeLabel: 'Русский', region: 'Eastern Europe' },
  { id: 'Turkish', displayLabel: 'Turkish', nativeLabel: 'Türkçe', region: 'Turkey' },
  { id: 'Indonesian', displayLabel: 'Indonesian', nativeLabel: 'Bahasa', region: 'Indonesia & SEA' },
];
