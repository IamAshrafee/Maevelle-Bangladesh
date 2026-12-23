'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { AnalyticsConsent } from '@/components/layout/analytics-consent';
import { BottomNav } from '@/components/layout/bottom-nav';
import { cx } from '@/components/ui/classnames';
import { StorefrontChat } from '@/features/chat/chat-root';

export function StorefrontBottomControls() {
  const pathname = usePathname();
  const controls = useRef<HTMLDivElement>(null);
  const updateClearance = useRef<(() => void) | null>(null);
  const hasStickyMobileBar = pathname?.startsWith('/products/') || pathname === '/cart';

  useEffect(() => {
    const dock = controls.current;
    if (!dock) return;

    const root = document.documentElement;
    const clearanceProperty = '--storefront-bottom-clearance';
    let frame = 0;

    const update = () => {
      const bounds = dock.getBoundingClientRect();
      const clearance = bounds.height ? Math.max(0, window.innerHeight - bounds.top) + 8 : 0;
      const value = `${Math.ceil(clearance)}px`;
      if (root.style.getPropertyValue(clearanceProperty) !== value) {
        root.style.setProperty(clearanceProperty, value);
      }

      const focused = document.activeElement;
      if (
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
  }, [pathname]);

  return (
    <>
      <div
        className={cx(
          'pointer-events-none fixed inset-x-0 z-40 flex flex-col gap-2 lg:bottom-6',
          hasStickyMobileBar
            ? 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'
            : 'bottom-[max(0.75rem,env(safe-area-inset-bottom))]',
        )}
        data-storefront-bottom-controls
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
