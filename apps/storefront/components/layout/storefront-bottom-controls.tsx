'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { AnalyticsConsent } from '@/components/layout/analytics-consent';
import { BottomNav } from '@/components/layout/bottom-nav';
import { cx } from '@/components/ui/classnames';
import { useKeyboardOpen } from '@/components/ui/keyboard-viewport-observer';
import { StorefrontChat } from '@/features/chat/chat-root';

export function StorefrontBottomControls() {
  const pathname = usePathname();
  const keyboardOpen = useKeyboardOpen();
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const updateClearance = useRef<(() => void) | null>(null);
  const hasStickyMobileBar = pathname?.startsWith('/products/') || pathname === '/cart';
  const yieldForKeyboard = keyboardOpen && isMobileViewport;

  useEffect(() => {
    const query = window.matchMedia('(max-width: 63.999rem)');
    const sync = () => setIsMobileViewport(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const dock = controls.current;
    if (!dock) return;

    const root = document.documentElement;
    const clearanceProperty = '--storefront-bottom-clearance';
    let frame = 0;

    const update = () => {
      const keyboardActive =
        root.dataset.keyboardOpen === 'true' && !window.matchMedia('(min-width: 64rem)').matches;
      const bounds = dock.getBoundingClientRect();
      const clearance =
        keyboardActive || !bounds.height ? 0 : Math.max(0, window.innerHeight - bounds.top) + 8;
      const value = `${Math.ceil(clearance)}px`;
      if (root.style.getPropertyValue(clearanceProperty) !== value) {
        root.style.setProperty(clearanceProperty, value);
      }

      const focused = document.activeElement;
      if (
        keyboardActive ||
        !(focused instanceof HTMLElement) ||
        !focused.matches(':focus-visible') ||
        dock.contains(focused) ||
        focused.closest('dialog, [role="dialog"], [data-storefront-bottom-controls]') ||
        !clearance
      )
        return;

      const target = focused.getBoundingClientRect();
      if (target.height && target.bottom > bounds.top - 8 && target.top < window.innerHeight) {
        // Keep the actual focus target above the controls, including when the notice appears later.
        focused.scrollIntoView({ block: 'end', inline: 'nearest', behavior: 'instant' });
      }
    };

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    updateClearance.current = schedule;

    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    observer?.observe(dock);
    document.addEventListener('focusin', schedule);
    window.addEventListener('resize', schedule);
    update();
    return () => {
      observer?.disconnect();
      document.removeEventListener('focusin', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
      updateClearance.current = null;
      root.style.removeProperty(clearanceProperty);
    };
  }, []);

  useEffect(() => {
    updateClearance.current?.();
  }, [pathname, keyboardOpen]);

  return (
    <>
      <div
        aria-hidden={yieldForKeyboard || undefined}
        className={cx(
          'pointer-events-none fixed inset-x-0 z-40 flex flex-col gap-2 lg:bottom-6',
          hasStickyMobileBar
            ? 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'
            : 'bottom-[max(0.75rem,env(safe-area-inset-bottom))]',
        )}
        data-storefront-bottom-controls
        inert={yieldForKeyboard || undefined}
      >
        <AnalyticsConsent />
        <div className="pointer-events-none" ref={controls}>
          <BottomNav />
        </div>
      </div>
      <StorefrontChat />
    </>
  );
}
