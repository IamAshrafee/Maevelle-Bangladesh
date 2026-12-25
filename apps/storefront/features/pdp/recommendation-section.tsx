'use client';

import { useEffect, useRef } from 'react';
import type { CommerceItemDto, RecommendationSectionDto } from '@maevelle/contracts';
import { ProductCard } from '@/components/commerce/product-card';
import { WishlistMembershipHydrator } from '@/features/wishlist/wishlist-membership-hydrator';
import { publicMediaPath } from '@/lib/media/url';
import {
  createBrowserCommerceEvent,
  publishCommerceEvent,
  storefrontAnalyticsSessionId,
} from '@/lib/analytics/events';
import { currentCommerceConsent } from '@/lib/analytics/consent';
import { measurementReadyEvent } from '@/lib/analytics/provider-script';
import { productLinkCard } from '@/lib/analytics/listing-observer';

function commerceItem(item: RecommendationSectionDto['items'][number]): CommerceItemDto {
  return {
    productId: item.productId,
    skuId: item.presentationVariantId,
    sku: item.sku,
    itemName: item.title,
    price: item.price.amount,
    currency: item.price.currency,
  };
}

export function RecommendationSection({
  section,
  requestId,
}: {
  section: RecommendationSectionDto;
  requestId: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const impression = useRef<{ requestId: string; id: string; sent: boolean } | null>(null);
  const listName =
    section.placement === 'pdp_complementary' ? 'Complete Your Look' : 'You May Also Like';
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    if (impression.current?.requestId !== requestId) {
      impression.current = { requestId, id: crypto.randomUUID(), sent: false };
    }
    const active = impression.current;
    const pathname = window.location.pathname;
    let visible = false;
    const emit = () => {
      if (!visible || window.location.pathname !== pathname) return;
      const consent = currentCommerceConsent();
      if (consent.analytics !== 'GRANTED') return;
      const firstParty = !active.sent;
      active.sent = true;
      publishCommerceEvent(
        createBrowserCommerceEvent({
          name: 'PRODUCT_LIST_VIEWED',
          eventId: active.id,
          consent,
          sessionId: storefrontAnalyticsSessionId(),
          data: {
            listId: section.placement,
            listName,
            items: section.items.map(commerceItem),
            recommendationRequestId: requestId,
            placement: section.placement,
            strategyVersion: section.strategyVersion,
          },
        }),
        { firstParty },
      );
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.25);
        emit();
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    window.addEventListener('maevelle:consent-changed', emit);
    window.addEventListener(measurementReadyEvent, emit);
    return () => {
      observer.disconnect();
      window.removeEventListener('maevelle:consent-changed', emit);
      window.removeEventListener(measurementReadyEvent, emit);
    };
  }, [section, requestId, listName]);
  function selected(item: RecommendationSectionDto['items'][number]) {
    const consent = currentCommerceConsent();
    if (consent.analytics !== 'GRANTED') return;
    publishCommerceEvent(
      createBrowserCommerceEvent({
        name: 'PRODUCT_SELECTED',
        consent,
        sessionId: storefrontAnalyticsSessionId(),
        data: {
          item: commerceItem(item),
          listId: section.placement,
          position: item.position,
          recommendationRequestId: requestId,
          placement: section.placement,
          strategyVersion: section.strategyVersion,
        },
      }),
    );
  }
  function onProductLink(event: React.MouseEvent<HTMLElement>) {
    const card = productLinkCard(event.nativeEvent, event.currentTarget);
    const item = section.items.find(({ productId }) => productId === card?.dataset.productId);
    if (item) selected(item);
  }
  return (
    <section
      ref={ref}
      aria-labelledby={`recommendation-${section.placement}`}
      onClickCapture={onProductLink}
      onAuxClickCapture={onProductLink}
      className="space-y-5"
    >
      <WishlistMembershipHydrator productIds={section.items.map((item) => item.productId)} />
      <div className="space-y-1">
        <h2
          id={`recommendation-${section.placement}`}
          className="font-serif text-2xl font-semibold text-on-surface sm:text-3xl"
        >
          {listName}
        </h2>
        <p className="text-sm text-on-surface-variant">
          {section.placement === 'pdp_complementary'
            ? 'Pieces to style together'
            : 'Explore other pieces you might love'}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {section.items.map((item) => {
          const cardUrl = publicMediaPath(item.mediaAssetId, 'card');
          return (
            <ProductCard
              key={item.productId}
              id={item.productId}
              href={`/products/${encodeURIComponent(item.handle)}`}
              title={item.title}
              price={item.price.amount}
              imageUrl={cardUrl}
              imageSourceSet={`${publicMediaPath(item.mediaAssetId, 'thumbnail')} 320w, ${cardUrl} 640w`}
              imageSizes="(min-width: 80rem) 300px, (min-width: 48rem) 31vw, 46vw"
              imageAlt={item.imageAlt}
              variant="auto"
            />
          );
        })}
      </div>
    </section>
  );
}
