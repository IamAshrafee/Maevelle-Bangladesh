'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublicOrderTrackingDto } from '@maevelle/contracts';
import { Container } from '@/components/layout/container';
import { TruckIcon } from '@/components/ui/icons';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import {
  normalizeDigitsToAscii,
  prefersReducedMotion,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';
import { type ConsignmentData, transformPublicTrackingToConsignment } from '../types';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { AccountRecentOrdersCard } from './account-recent-orders-card';
import { OrderTrackActiveConsignment } from './order-track-active-consignment';
import { OrderTrackLookupCard } from './order-track-lookup-card';
import { OrderTrackParcelContents } from './order-track-parcel-contents';
import { OrderTrackReassurance } from './order-track-reassurance';

function cleanOrderNumber(value: string): string {
  return value.trim().replace(/^#/, '');
}

function cleanPhoneNumber(value: string): string {
  return normalizeDigitsToAscii(value).trim().replace(/[^0-9+]/g, '');
}

export function OrderTrackView() {
  const searchParams = useSearchParams();
  const { scope } = useShopperAuthority();
  const isSignedIn = scope.status === 'account';
  const initialOrder =
    searchParams.get('orderNumber') ||
    searchParams.get('order') ||
    searchParams.get('orderId') ||
    '';

  const [orderId, setOrderId] = useState(initialOrder);
  const [phone, setPhone] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [hasRecentOrders, setHasRecentOrders] = useState(false);
  const [consignment, setConsignment] = useState<ConsignmentData | null>(null);
  const [lastLookup, setLastLookup] = useState<{ orderNumber: string; phone: string } | null>(null);

  const generation = useRef(0);
  const activeAbort = useRef<AbortController | null>(null);
  const handledQuery = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      generation.current += 1;
      activeAbort.current?.abort();
    };
  }, []);

  const performLookup = useCallback(
    async (rawNum: string, rawPhone: string, mode: 'lookup' | 'refresh' = 'lookup') => {
      const cleanNum = cleanOrderNumber(rawNum);
      const cleanPh = cleanPhoneNumber(rawPhone);

      if (!cleanNum) {
        setErrorMessage('Please enter your order number.');
        scrollToFirstInvalidField(['order-track-id']);
        return;
      }
      if (!cleanPh || cleanPh.replace(/\+/g, '').length < 6) {
        setErrorMessage('Please enter a valid phone number.');
        scrollToFirstInvalidField(['order-track-phone']);
        return;
      }

      const currentGeneration = ++generation.current;
      activeAbort.current?.abort();
      const controller = new AbortController();
      activeAbort.current = controller;

      setErrorMessage('');
      if (mode === 'refresh') {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const data = await requestWithDeadline<PublicOrderTrackingDto>(
          '/api/storefront/v1/orders/track',
          {
            method: 'POST',
            cache: 'no-store',
            signal: controller.signal,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              orderNumber: cleanNum,
              phone: cleanPh,
            }),
          },
        );
        if (currentGeneration !== generation.current) return;
        setConsignment(transformPublicTrackingToConsignment(data));
        setLastLookup({ orderNumber: cleanNum, phone: cleanPh });
        if (mode === 'lookup') {
          window.requestAnimationFrame(() => {
            const card = document.getElementById('status-card');
            if (!card) return;
            card.scrollIntoView({
              behavior: prefersReducedMotion() ? 'instant' : 'smooth',
              block: 'start',
            });
            card.focus({ preventScroll: true });
          });
        }
      } catch (err) {
        if (currentGeneration !== generation.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (mode === 'lookup') {
          setConsignment(null);
          setLastLookup(null);
        }
        if (err instanceof StorefrontClientApiError) {
          if (err.status === 429) {
            setErrorMessage(
              err.retryAfterSeconds
                ? `Too many tracking attempts. Please try again in ${err.retryAfterSeconds} seconds.`
                : 'Too many tracking attempts. Please wait a minute and try again.',
            );
          } else {
            setErrorMessage(err.message);
          }
        } else {
          setErrorMessage(
            'Unable to check this order right now. Please verify your details and try again.',
          );
        }
      } finally {
        if (currentGeneration === generation.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [],
  );

  // Prefill from URL query params; immediately strip any phone query param so it does not linger in history.
  useEffect(() => {
    const qOrder =
      searchParams.get('orderNumber') ||
      searchParams.get('order') ||
      searchParams.get('orderId') ||
      '';
    const qPhone = searchParams.get('phone') || '';
    const signature = `${qOrder}|${qPhone}`;
    if (handledQuery.current === signature) return;
    handledQuery.current = signature;

    if (qOrder) setOrderId(qOrder);
    if (qPhone) {
      setPhone(qPhone);
      if (typeof window !== 'undefined') {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('phone');
        window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      }
    }
    if (qOrder && qPhone) {
      void performLookup(qOrder, qPhone, 'lookup');
    }
  }, [searchParams, performLookup]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLookup(orderId, phone, 'lookup');
  };

  const handleRefresh = () => {
    if (!lastLookup) return;
    void performLookup(lastLookup.orderNumber, lastLookup.phone, 'refresh');
  };

  const handleTrackAnother = () => {
    generation.current += 1;
    activeAbort.current?.abort();
    setConsignment(null);
    setLastLookup(null);
    setErrorMessage('');
    setOrderId('');
    setPhone('');
    window.requestAnimationFrame(() => {
      document.getElementById('order-track-id')?.focus();
    });
  };

  return (
    <main className="min-h-[68vh] w-full bg-surface pb-24 pt-6 sm:pt-10 lg:pb-16">
      <Container>
        {/* Editorial Intro */}
        <section
          className={
            consignment
              ? 'mb-6 flex flex-col gap-2 sm:mb-8'
              : 'mx-auto mb-6 flex max-w-xl flex-col gap-2 sm:mb-8 sm:items-center sm:text-center'
          }
        >
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/20 bg-primary-subtle px-3 py-1 text-[11px] font-semibold tracking-wider text-primary uppercase">
            <TruckIcon aria-hidden="true" size={14} />
            Order tracking
          </span>
          <h1 className="font-serif text-[1.875rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.375rem]">
            Track your order
          </h1>
          <p className="max-w-2xl text-body-sm leading-relaxed text-on-surface-variant sm:text-body-md">
            Enter your order number and phone number to check live fulfillment, courier tracking,
            and order details.
          </p>
        </section>

        {!consignment ? (
          /* Centered, focused lookup flow before an order is loaded */
          <div className="mx-auto flex max-w-xl flex-col gap-4">
            <AccountRecentOrdersCard onHasOrdersChange={setHasRecentOrders} />
            <OrderTrackLookupCard
              errorMessage={errorMessage}
              hasRecentOrders={hasRecentOrders}
              isLoading={isLoading}
              isSignedIn={isSignedIn}
              onOrderIdChange={setOrderId}
              onPhoneChange={setPhone}
              onSubmit={handleSubmit}
              orderId={orderId}
              phone={phone}
            />
            <OrderTrackReassurance />
            <div className="pt-1 text-center">
              <Link
                className="inline-flex min-h-10 items-center text-body-sm font-medium text-on-surface-variant underline underline-offset-4 transition-colors hover:text-primary"
                href="/shop"
              >
                Continue shopping
              </Link>
            </div>
          </div>
        ) : (
          /* Rich responsive result view after lookup succeeds */
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-8">
            <div className="flex flex-col gap-5 lg:col-span-7">
              <OrderTrackActiveConsignment
                consignment={consignment}
                isRefreshing={isRefreshing}
                onRefresh={handleRefresh}
                onTrackAnother={handleTrackAnother}
              />
            </div>

            <div className="flex flex-col gap-5 lg:sticky lg:top-24 lg:col-span-5">
              <OrderTrackParcelContents consignment={consignment} />
              <OrderTrackLookupCard
                compact
                errorMessage={errorMessage}
                isLoading={isLoading}
                onClear={handleTrackAnother}
                onOrderIdChange={setOrderId}
                onPhoneChange={setPhone}
                onSubmit={handleSubmit}
                orderId={orderId}
                phone={phone}
              />
              <OrderTrackReassurance />
            </div>
          </div>
        )}
      </Container>
    </main>
  );
}
