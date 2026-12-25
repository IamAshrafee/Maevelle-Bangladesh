'use client';

import type { PublicAnnouncementDto } from '@maevelle/contracts';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cx } from '@/components/ui/classnames';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, SparklesIcon } from '@/components/ui/icons';
import { useAvailableAnnouncements } from './use-available-announcements';

type AnnouncementBarProps = {
  messages: readonly PublicAnnouncementDto[];
  dismissible?: boolean;
  recheckOnReturn?: boolean;
};

const buttonClass =
  'inline-flex min-h-11 min-w-11 cursor-pointer select-none items-center justify-center rounded-full press-icon hover:bg-white/15 active:bg-white/20';
const rotationIntervalMs = 6500;

export function AnnouncementBar({
  messages,
  dismissible = true,
  recheckOnReturn = false,
}: AnnouncementBarProps) {
  const pathname = usePathname();
  const isCheckout = pathname === '/checkout' || pathname?.startsWith('/checkout/');
  const available = useAvailableAnnouncements(messages, recheckOnReturn);
  const [dismissed, setDismissed] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [paused, setPaused] = useState(false);
  const [manualAnnouncement, setManualAnnouncement] = useState('');
  const selectedIndex = Math.max(
    0,
    available.findIndex((message) => message.id === selectedId),
  );
  const active = available[selectedIndex];
  const canRotate = available.length > 1;

  useEffect(() => {
    if (!canRotate || paused || hovered || focused || dismissed) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const timer = setInterval(() => {
      if (reducedMotion.matches || document.visibilityState !== 'visible') return;
      setSelectedId((previous) => {
        const index = Math.max(
          0,
          available.findIndex((message) => message.id === previous),
        );
        return available[(index + 1) % available.length]?.id;
      });
    }, rotationIntervalMs);
    return () => clearInterval(timer);
  }, [available, canRotate, dismissed, focused, hovered, paused]);

  function selectAdjacent(direction: -1 | 1) {
    const next = available[(selectedIndex + direction + available.length) % available.length];
    if (!next) return;
    setSelectedId(next.id);
    setManualAnnouncement(next.text);
  }

  if (dismissed || !messages.length) return null;

  return (
    <aside
      aria-label="Store announcements"
      aria-hidden={!active || undefined}
      inert={!active}
      className={cx(
        'bg-announcement-strip px-2 text-center font-announcement-strip text-announcement-strip font-medium text-announcement-strip-foreground sm:px-4',
        isCheckout && 'hidden lg:block',
        !active && 'opacity-0',
      )}
      onPointerEnter={(event) => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div className="mx-auto grid min-h-11 max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        {/* Stacked messages share one cell, sized to the longest copy at the current width. */}
        <div className="col-start-1 row-start-1 grid min-w-0">
          {messages.map((message) => {
            const visible = active?.id === message.id;
            const link = message.link;
            return (
              <div
                key={message.id}
                aria-hidden={!visible || undefined}
                inert={!visible}
                className={cx(
                  'col-start-1 row-start-1 flex min-w-0 items-center justify-center gap-1.5 px-2 py-2',
                  !visible && 'opacity-0',
                )}
              >
                <SparklesIcon aria-hidden="true" className="shrink-0" size={13} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {message.text}
                  {link && (
                    <>
                      {' '}
                      <Link
                        href={link.href}
                        className="inline-flex min-h-6 items-center rounded-sm underline underline-offset-2 press-link focus-visible:outline-offset-2"
                      >
                        {link.label}
                      </Link>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
        {messages.length > 1 && (
          <div
            aria-hidden={!canRotate || undefined}
            inert={!canRotate}
            className={cx(
              'col-span-2 row-start-2 flex items-center justify-center sm:col-span-1 sm:col-start-2 sm:row-start-1',
              !canRotate && 'opacity-0',
            )}
          >
            <button
              type="button"
              aria-label="Previous announcement"
              className={buttonClass}
              onClick={() => selectAdjacent(-1)}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Pause automatic rotation"
              aria-pressed={paused}
              className={cx(buttonClass, 'px-2 underline underline-offset-2 motion-reduce:hidden')}
              onClick={() => setPaused((previous) => !previous)}
            >
              {paused ? 'Play' : 'Pause'}
            </button>
            <button
              type="button"
              aria-label="Next announcement"
              className={buttonClass}
              onClick={() => selectAdjacent(1)}
            >
              <ChevronRightIcon aria-hidden="true" />
            </button>
          </div>
        )}
        {dismissible && (
          <button
            type="button"
            aria-label="Dismiss announcements"
            className={cx(buttonClass, 'col-start-2 row-start-1 sm:col-start-3')}
            onClick={() => setDismissed(true)}
          >
            <CloseIcon aria-hidden="true" size={14} />
          </button>
        )}
        {canRotate && (
          <span role="status" className="sr-only">
            {manualAnnouncement}
          </span>
        )}
      </div>
    </aside>
  );
}
