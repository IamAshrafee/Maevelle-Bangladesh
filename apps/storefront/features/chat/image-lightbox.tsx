'use client';

import { DownloadIcon } from '@/components/ui/icons';
import { MediaLightbox } from '@/components/ui/media-lightbox';

export interface ImageLightboxProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly imageSrc: string;
  readonly altText: string;
  readonly fileName?: string | null | undefined;
  readonly downloadPath?: string | null | undefined;
}

/**
 * Thin chat-domain wrapper over the unified iOS Photos-style `MediaLightbox`.
 * Inherits scroll-locking, focus trapping, `popstate` auto-close, pinch/double-tap
 * zoom, desktop click/wheel zoom, and vertical drag-to-dismiss.
 */
export function ImageLightbox({
  isOpen,
  onClose,
  imageSrc,
  altText,
  fileName,
  downloadPath,
}: ImageLightboxProps) {
  return (
    <MediaLightbox
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Image preview"
      title={fileName ?? altText}
      showThumbnails={false}
      items={[
        {
          id: imageSrc,
          type: 'IMAGE',
          src: imageSrc,
          alt: altText,
          caption: fileName ?? altText,
        },
      ]}
      activeIndex={0}
      footerActions={
        downloadPath ? (
          <a
            aria-label="Download original image"
            className="flex min-h-10 select-none items-center gap-2 rounded-full bg-white/15 px-4 text-label-md font-semibold text-white backdrop-blur-md press-cta hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            download={fileName ?? 'chat-image'}
            href={downloadPath}
            rel="noopener noreferrer"
            target="_blank"
          >
            <DownloadIcon size={17} />
            <span>Download</span>
          </a>
        ) : null
      }
    />
  );
}
