import { useEffect, useMemo, useState } from 'react';

interface ArtistAvatarProps {
  name: string;
  avatarUrl?: string;
  sampleVideoId?: string;
  accentHex?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

function getInitials(name: string): string {
  const cleaned = name.replace(/\([^)]*\)/g, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'AR';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

export function ArtistAvatar({
  name,
  avatarUrl,
  sampleVideoId,
  accentHex = '#FF3B5C',
  className = '',
  size = 'md',
}: ArtistAvatarProps) {
  const candidates = useMemo(() => {
    const list: Array<{ url: string; isPortrait: boolean; isFourByThree?: boolean }> = [];
    if (avatarUrl && avatarUrl.startsWith('https://')) {
      list.push({ url: avatarUrl, isPortrait: true });
    }
    if (sampleVideoId && /^[A-Za-z0-9_-]{11}$/.test(sampleVideoId)) {
      list.push({
        url: `https://i.ytimg.com/vi/${sampleVideoId}/maxresdefault.jpg`,
        isPortrait: false,
      });
      list.push({
        url: `https://i.ytimg.com/vi/${sampleVideoId}/sddefault.jpg`,
        isPortrait: false,
        isFourByThree: true,
      });
    }
    return list;
  }, [avatarUrl, sampleVideoId]);

  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep(0);
  }, [avatarUrl, sampleVideoId, name]);

  const current = candidates[step];
  const initials = getInitials(name);
  const textClass =
    size === 'lg' ? 'text-2xl sm:text-3xl' : size === 'sm' ? 'text-base' : 'text-xl sm:text-2xl';

  if (!current) {
    return (
      <div
        role="img"
        aria-label={name}
        style={{
          background: `radial-gradient(circle at 30% 25%, ${accentHex}EE, ${accentHex}88 55%, #121216 100%)`,
        }}
        className={`w-full h-full flex items-center justify-center select-none ${className}`}
      >
        <span className={`font-display font-bold tracking-tight text-white ${textClass}`}>
          {initials}
        </span>
      </div>
    );
  }

  return (
    <img
      src={current.url}
      alt={name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setStep((s) => s + 1)}
      onLoad={(e) => {
        // Reject YouTube's blurry 120x90 grey missing-video placeholder immediately
        if (e.currentTarget.naturalWidth <= 120 || e.currentTarget.naturalHeight <= 90) {
          setStep((s) => s + 1);
        }
      }}
      className={`w-full h-full object-cover ${
        current.isPortrait ? 'object-top' : 'object-center'
      } ${current.isFourByThree ? 'scale-[1.35]' : ''} ${className}`}
    />
  );
}
