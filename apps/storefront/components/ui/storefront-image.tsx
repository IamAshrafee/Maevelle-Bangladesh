'use client';

import {
  type ImgHTMLAttributes,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { cx } from '@/components/ui/classnames';
import { stripMediaVersion, stripMediaVersionFromSrcSet } from '@/lib/media/url';

export interface StorefrontImageProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet' | 'onError' | 'onLoad'> {
  /** Primary image URL. */
  readonly src: string;
  /** Optional responsive `srcSet`. */
  readonly srcSet?: string | undefined;
  /** Optional external ref to the underlying `<img>`. */
  readonly imgRef?: RefObject<HTMLImageElement | null> | undefined;
  /**
   * Marks above-the-fold LCP / hero imagery.
   * Disables fade-in hiding, uses `loading="eager"`, `decoding="sync"`, and
   * `fetchPriority="high"` so the first frame paints immediately.
   */
  readonly priority?: boolean | undefined;
  /**
   * Optional calm porcelain fallback rendered when loading fails after one
   * unversioned `/api/media/public/` retry.
   */
  readonly fallback?: ReactNode | undefined;
  /** Label shown inside the default fallback if no custom `fallback` is passed. */
  readonly fallbackLabel?: string | undefined;
  /** Callback fired once the image is ready (including cached instant paint). */
  readonly onReady?: (() => void) | undefined;
  /** Callback fired if the image fails permanently after retry. */
  readonly onPermanentError?: (() => void) | undefined;
  /** Optional callback fired before fallback when a URL fails. */
  readonly onLoadEvent?: ((event: React.SyntheticEvent<HTMLImageElement>) => void) | undefined;
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Shared zero-jank storefront photography primitive.
 *
 * - **LCP & Cache Discipline:** Priority imagery and already-decoded/cached images
 *   (`img.complete && img.naturalWidth > 0`) render immediately at full opacity with
 *   zero fade transition so hero paint and Back-navigation feel instantaneous.
 * - **Warm Reveal:** Uncached lazy images settle softly over `200ms` once decoded
 *   while honoring `prefers-reduced-motion: reduce`.
 * - **Versioned Retry & Calm Fallback:** Retries once without `?v=<sha256>` on public
 *   media URLs before showing a warm porcelain brand fallback instead of a broken icon.
 */
export function StorefrontImage({
  src,
  srcSet,
  alt = '',
  className,
  imgRef: externalRef,
  priority = false,
  fallback,
  fallbackLabel = 'Image unavailable',
  onReady,
  onPermanentError,
  onLoadEvent,
  loading,
  decoding,
  fetchPriority,
  ...rest
}: StorefrontImageProps) {
  const internalRef = useRef<HTMLImageElement | null>(null);
  const [fallbackUrls, setFallbackUrls] = useState<Record<string, string>>({});
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // Start visible on SSR/priority so JS hydration never traps LCP images at opacity 0.
  const [mediaState, setMediaState] = useState<'loading' | 'ready'>('ready');
  const lastSrcRef = useRef(src);

  const resolvedSrc = fallbackUrls[src] ?? src;
  const resolvedSrcSet =
    srcSet && fallbackUrls[src] ? (stripMediaVersionFromSrcSet(srcSet) ?? undefined) : srcSet;

  const setRef = useCallback(
    (node: HTMLImageElement | null) => {
      internalRef.current = node;
      if (externalRef) {
        (externalRef as { current: HTMLImageElement | null }).current = node;
      }
    },
    [externalRef],
  );

  // Check cache synchronously before paint so cached images never flash opacity: 0.
  useIsomorphicLayoutEffect(() => {
    const srcChanged = lastSrcRef.current !== resolvedSrc;
    lastSrcRef.current = resolvedSrc;

    if (!resolvedSrc) {
      setMediaState('ready');
      return;
    }

    const node = internalRef.current;
    if (priority) {
      setMediaState('ready');
      if (node?.complete && node.naturalWidth > 0) {
        onReady?.();
      }
      return;
    }

    if (node && node.complete && node.naturalWidth > 0) {
      setMediaState('ready');
      onReady?.();
      return;
    }

    if (srcChanged || (node && !node.complete)) {
      setMediaState('loading');
    }
  }, [resolvedSrc, priority, onReady]);

  if (!resolvedSrc || failedSrc === resolvedSrc) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <div
        role="img"
        aria-label={alt || fallbackLabel}
        className={cx(
          'flex size-full flex-col items-center justify-center bg-gradient-to-br from-surface-container-low to-surface-container-high p-3 text-center select-none',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="font-serif text-xl font-semibold leading-none text-primary/35"
        >
          M
        </span>
        {fallbackLabel ? (
          <span className="mt-1 font-label-sm text-[10px] font-medium text-on-surface-variant/75">
            {fallbackLabel}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      {...rest}
      ref={setRef}
      src={resolvedSrc}
      srcSet={resolvedSrcSet}
      alt={alt}
      loading={loading ?? (priority ? 'eager' : 'lazy')}
      decoding={decoding ?? (priority ? 'sync' : 'async')}
      fetchPriority={fetchPriority ?? (priority ? 'high' : undefined)}
      data-media-state={mediaState}
      onLoad={(event) => {
        setMediaState('ready');
        onLoadEvent?.(event);
        onReady?.();
      }}
      onError={() => {
        const unversioned = !fallbackUrls[src] ? stripMediaVersion(src) : null;
        if (unversioned) {
          setFallbackUrls((previous) => ({ ...previous, [src]: unversioned }));
          return;
        }
        setFailedSrc(resolvedSrc);
        setMediaState('ready');
        onPermanentError?.();
      }}
      className={cx(
        'media-reveal',
        priority && 'media-reveal-instant',
        className,
      )}
    />
  );
}
