'use client';

import { useEffect, useRef } from 'react';

/** Restore the coupon destination after an asynchronous bag load or hash navigation. */
export function useCartCouponAnchor(cartContext: string | undefined) {
  const handled = useRef(false);
  const waiting = useRef(false);
  useEffect(() => {
    function focusDestination() {
      if (window.location.hash !== '#cart-coupons') {
        handled.current = false;
        waiting.current = false;
        return;
      }
      if (handled.current) return;
      const target = document.getElementById('cart-coupons');
      if (target) {
        handled.current = true;
        waiting.current = false;
        if (document.activeElement !== target) target.focus();
      } else waiting.current = true;
    }
    function onHashNavigation() {
      handled.current = false;
      focusDestination();
    }
    function onLinkClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest('a[href]');
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.hasAttribute('download') ||
        (link.target && link.target !== '_self')
      )
        return;
      if (
        link.origin !== window.location.origin ||
        link.pathname !== window.location.pathname ||
        link.search !== window.location.search ||
        link.hash !== '#cart-coupons'
      )
        return;
      const section = document.getElementById('cart-coupons');
      if (section) {
        handled.current = true;
        waiting.current = false;
        if (document.activeElement !== section) section.focus();
      } else {
        handled.current = false;
        waiting.current = true;
      }
    }
    function onUserInteraction() {
      if (waiting.current) {
        waiting.current = false;
        handled.current = true;
      }
    }
    focusDestination();
    window.addEventListener('hashchange', onHashNavigation);
    window.addEventListener('popstate', onHashNavigation);
    document.addEventListener('click', onLinkClick, true);
    document.addEventListener('pointerdown', onUserInteraction, true);
    document.addEventListener('keydown', onUserInteraction, true);
    return () => {
      window.removeEventListener('hashchange', onHashNavigation);
      window.removeEventListener('popstate', onHashNavigation);
      document.removeEventListener('click', onLinkClick, true);
      document.removeEventListener('pointerdown', onUserInteraction, true);
      document.removeEventListener('keydown', onUserInteraction, true);
    };
  }, [cartContext]);
}
