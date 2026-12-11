import React, { useState } from 'react';
import { Music2 } from 'lucide-react';

interface TrackThumbnailProps {
  src: string;
  alt: string;
  className?: string;
}

export const TrackThumbnail = React.memo(function TrackThumbnail({
  src,
  alt,
  className = 'w-full h-full object-cover',
}: TrackThumbnailProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#1C1C22] via-[#141418] to-[#0A0A0C] text-zinc-400 ${className}`}
        aria-label={alt}
      >
        <Music2 className="w-6 h-6 text-[#FF3B5C]/80" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
});
