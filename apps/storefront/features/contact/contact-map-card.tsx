'use client';

import { useState } from 'react';
import {
  isValidGoogleMapsEmbedUrl,
  isValidSafeHttpsUrl,
  type PublicContactPageDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { ArrowRightIcon, MapPinIcon } from '@/components/ui/icons';

export function ContactMapCard({ page }: { readonly page: PublicContactPageDto }) {
  const [embedLoaded, setEmbedLoaded] = useState(false);

  const hasAddress = Boolean(page.pickupAddressLine.trim());
  const mapsUrl = page.googleMapsUrl.trim() && isValidSafeHttpsUrl(page.googleMapsUrl)
    ? page.googleMapsUrl.trim()
    : '';
  const imageUrl =
    page.mapMode === 'static_image' &&
    page.mapImageUrl.trim() &&
    isValidSafeHttpsUrl(page.mapImageUrl)
      ? page.mapImageUrl.trim()
      : '';
  const embedUrl =
    page.mapMode === 'facade_embed' &&
    page.mapEmbedUrl.trim() &&
    isValidGoogleMapsEmbedUrl(page.mapEmbedUrl)
      ? page.mapEmbedUrl.trim()
      : '';

  if (!hasAddress && !page.pickupNote.trim() && !mapsUrl) {
    return null;
  }

  return (
    <section
      aria-labelledby="contact-location-heading"
      className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-low/50 p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-fixed/40 text-primary">
          <MapPinIcon aria-hidden="true" size={18} />
        </span>
        <div className="min-w-0 space-y-1">
          <h2
            id="contact-location-heading"
            className="text-body-md font-semibold text-on-surface"
          >
            {page.pickupHeading || 'Business & Pickup Location'}
          </h2>
          {hasAddress && (
            <p className="text-body-sm font-medium text-on-surface">
              {page.pickupAddressLine}
            </p>
          )}
          {page.pickupNote.trim() && (
            <p className="text-body-sm leading-relaxed text-on-surface-variant">
              {page.pickupNote}
            </p>
          )}
        </div>
      </div>

      {page.mapMode === 'static_image' && imageUrl && (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt={`Map showing ${page.pickupAddressLine || 'our pickup location'}`}
            className="aspect-[16/10] w-full object-cover"
            loading="lazy"
            src={imageUrl}
          />
        </div>
      )}

      {page.mapMode === 'facade_embed' && embedUrl && (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface">
          {embedLoaded ? (
            <iframe
              className="aspect-[16/10] w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              src={embedUrl}
              title={`Google Maps location for ${page.pickupAddressLine || 'Maevelle'}`}
            />
          ) : (
            <div className="flex aspect-[16/10] flex-col items-center justify-center gap-3 p-5 text-center">
              <p className="max-w-xs text-body-sm text-on-surface-variant">
                Click below to load the interactive Google Map. Loading the map connects directly to
                Google.
              </p>
              <Button onClick={() => setEmbedLoaded(true)} size="sm" variant="secondary" type="button">
                Load interactive map
              </Button>
            </div>
          )}
        </div>
      )}

      {page.mapMode !== 'none' && mapsUrl && (
        <a
          className="inline-flex min-h-10 items-center gap-1.5 text-body-sm font-semibold text-primary underline-offset-4 transition-colors duration-150 hover:text-primary-hover hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={mapsUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          <span>Open in Google Maps</span>
          <ArrowRightIcon aria-hidden="true" size={14} />
        </a>
      )}
    </section>
  );
}
