import React, { useState } from 'react';
import { Headphones, Podcast } from 'lucide-react';

interface PodcastCoverArtProps {
  src?: string;
  title?: string;
  categoryName?: string;
  className?: string;
  roundedClass?: string;
  iconClassName?: string;
  hideFallbackIcon?: boolean;
}

const COVER_GRADIENTS = [
  'from-rose-600 via-fuchsia-600 to-indigo-700',
  'from-indigo-600 via-violet-600 to-cyan-600',
  'from-amber-500 via-orange-600 to-rose-700',
  'from-emerald-600 via-teal-600 to-sky-700',
  'from-sky-600 via-blue-700 to-indigo-800',
  'from-pink-600 via-rose-600 to-amber-600',
];

function pickGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COVER_GRADIENTS[Math.abs(hash) % COVER_GRADIENTS.length];
}

export const PodcastCoverArt: React.FC<PodcastCoverArtProps> = ({
  src,
  title = '',
  categoryName = '',
  className = 'w-full h-full',
  roundedClass = 'rounded-2xl',
  iconClassName = 'w-8 h-8',
  hideFallbackIcon = false,
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const grad = pickGradient(`${categoryName}:${title}`);

  if (src && !failed) {
    return (
      <div className={`relative overflow-hidden bg-gradient-to-br ${grad} ${roundedClass} ${className}`}>
        <img
          src={src}
          alt={title || 'Podcast cover'}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br ${grad} ${roundedClass} ${className} flex items-center justify-center`}
      aria-label={title || 'Podcast cover'}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(255,255,255,0.26),transparent_55%)]" />
      <div className="absolute -bottom-6 -right-6 w-24 h-24 rounded-full border-[10px] border-white/15" />
      {!hideFallbackIcon && (
        <Headphones className={`${iconClassName} text-white/95 drop-shadow-md relative z-10`} />
      )}
    </div>
  );
};

interface PodcastChannelCoverStackProps {
  src?: string;
  title?: string;
  categoryName?: string;
  isLightMode: boolean;
  variant: 'sidebar' | 'banner';
  badgeLabel?: string;
  badgeTitle?: string;
}

export const PodcastChannelCoverStack: React.FC<PodcastChannelCoverStackProps> = ({
  src,
  title = '',
  categoryName = '',
  isLightMode,
  variant,
  badgeLabel,
  badgeTitle,
}) => {
  const coverKey = `${src || ''}:${categoryName}:${title}`;

  if (variant === 'sidebar') {
    return (
      <span className="w-6 h-6 shrink-0 flex flex-col items-stretch justify-end">
        <span aria-hidden="true" className="w-full block">
          <span
            className={`block mx-[4px] h-[2px] rounded-t-[2px] ${
              isLightMode ? 'bg-slate-400/85' : 'bg-white/30'
            }`}
          />
          <span
            className={`block mx-[2px] h-[2px] mt-[1px] rounded-t-[2px] ${
              isLightMode ? 'bg-slate-500/75' : 'bg-white/50'
            }`}
          />
        </span>
        <span
          className={`relative block flex-1 w-full mt-[1px] rounded-[4px] overflow-hidden ${
            isLightMode ? 'ring-1 ring-slate-900/15 shadow-xs' : 'ring-1 ring-white/20 shadow-sm'
          }`}
        >
          <PodcastCoverArt
            key={coverKey}
            src={src}
            title={title}
            categoryName={categoryName}
            className="w-full h-full"
            roundedClass="rounded-[4px]"
            iconClassName="w-2.5 h-2.5"
          />
        </span>
      </span>
    );
  }

  return (
    <div className="w-24 sm:w-28 shrink-0 flex flex-col">
      <div aria-hidden="true" className="w-full">
        <div
          className={`mx-3.5 h-[3px] rounded-t-[4px] ${
            isLightMode ? 'bg-slate-300/95' : 'bg-white/22'
          }`}
        />
        <div
          className={`mx-1.5 h-1 mt-[1px] rounded-t-md ${
            isLightMode ? 'bg-slate-400/75' : 'bg-white/38'
          }`}
        />
      </div>
      <div
        className={`relative aspect-square w-full mt-[1px] rounded-xl overflow-hidden ${
          isLightMode ? 'ring-1 ring-slate-900/10 shadow-md' : 'ring-1 ring-white/15 shadow-lg'
        }`}
      >
        <PodcastCoverArt
          key={coverKey}
          src={src}
          title={title}
          categoryName={categoryName}
          className="w-full h-full"
          roundedClass="rounded-xl"
          iconClassName="w-9 h-9 sm:w-10 sm:h-10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/55 via-black/15 to-transparent"
        />
        {badgeLabel && (
          <div
            title={badgeTitle || badgeLabel}
            aria-label={badgeTitle || badgeLabel}
            className="cinema-player-ui pointer-events-none absolute bottom-1.5 end-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-white text-[10px] font-semibold leading-4 shadow-sm max-w-[calc(100%-0.75rem)]"
          >
            <Podcast className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="tabular-nums whitespace-nowrap truncate">{badgeLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
};
