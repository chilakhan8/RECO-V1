export type NavTab = 'home' | 'explore' | 'artists' | 'library' | 'profile';

export type MoodId = 'chill' | 'workout' | 'lofi' | 'party' | 'sad' | 'focus';

export type AudioPreset = 'studio' | 'vinyl' | 'bass' | 'vocal';

export interface Track {
  videoId: string;
  title: string;
  artist: string;
  channelId?: string;
  thumbnail: string;
  duration?: string;
  viewCount?: string;
  likeCount?: number;
  publishedAt?: string;
  mood?: string;
  genre?: string;
  language?: string;
  /** Present when track is a user-uploaded local audio file served by RECO V2 */
  audioUrl?: string;
  isUploaded?: boolean;
  fileSizeBytes?: number;
}

export interface CommentItem {
  id: string;
  videoId: string;
  author: string;
  handle: string;
  text: string;
  createdAt: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  tracks: Track[];
  createdAt: string;
}

export interface ArtistSummary {
  id: string;
  name: string;
  genre: string;
  country: string;
  language: string;
  monthlyLabel: string;
  query: string;
  sampleVideoId: string;
  accentHex: string;
}

export interface UserSettings {
  autoPlay: boolean;
  autoAdvance: boolean;
  defaultVolume: number;
  startMuted: boolean;
  theme: 'dark' | 'light';
  studioPro: boolean;
  dataSaver: boolean;
  audioPreset: AudioPreset;
}

export interface UserProfile {
  name: string;
  handle: string;
  bio: string;
  preferredMoods: MoodId[];
  preferredLanguages: string[];
}

export interface AppStateData {
  likedTracks: Track[];
  savedTracks: Track[];
  uploadedTracks: Track[];
  history: Track[];
  playlists: Playlist[];
  followedArtists: ArtistSummary[];
  comments: Record<string, CommentItem[]>;
  profile: UserProfile;
  settings: UserSettings;
}

export interface FeedResponse {
  tracks: Track[];
  source: 'youtube_api' | 'youtube_live' | 'catalog';
  queryLabel: string;
  nextPageToken?: string;
}
