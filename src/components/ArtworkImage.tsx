import { memo, useEffect, useRef, useState } from 'react';
import { Disc3, Film } from 'lucide-react';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  isVideo?: boolean;
  eager?: boolean;
  disableImage?: boolean;
}

/**
 * Lightweight, memoized artwork & thumbnail component.
 * Uses IntersectionObserver to defer decoding offscreen images until near viewport,
 * keeping RAM usage low on 2-3GB Android devices and Intel UHD laptops.
 */
export const ArtworkImage = memo(function ArtworkImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  isVideo = false,
  eager = false,
  disableImage = false,
}: ArtworkImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [inView, setInView] = useState(eager);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  useEffect(() => {
    if (eager || disableImage || !src || inView) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '140px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, disableImage, src, inView]);

  if (!src || failed || disableImage) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text-muted)] ${className}`}
        aria-label={alt}
      >
        {isVideo ? (
          <Film className="w-6 h-6 opacity-55" strokeWidth={1.6} />
        ) : (
          <Disc3 className="w-6 h-6 opacity-55" strokeWidth={1.6} />
        )}
        {fallbackTitle && (
          <span className="mt-1 px-1.5 text-[10px] font-medium truncate max-w-full opacity-65">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  if (!inView) {
    return (
      <div
        ref={containerRef}
        className={`flex items-center justify-center bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text-muted)] ${className}`}
        aria-label={alt}
      >
        {isVideo ? (
          <Film className="w-5 h-5 opacity-35" strokeWidth={1.5} />
        ) : (
          <Disc3 className="w-5 h-5 opacity-35" strokeWidth={1.5} />
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[var(--vybe-surface-elevated)] ${className}`}
    />
  );
});
