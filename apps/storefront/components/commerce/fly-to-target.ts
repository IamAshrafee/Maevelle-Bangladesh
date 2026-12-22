import { useSyncExternalStore } from 'react';
import {
  showStorefrontToast,
  tryOpenBagDrawer,
} from '@/components/ui/storefront-toast';

export type FlyTargetKind = 'wishlist' | 'bag';

export type FlyOptions = {
  /** Number of items visually held back on the badge until the element lands. */
  delta?: number | undefined;
  /** Optional product thumbnail URL for the flying Add-to-Bag bubble. */
  imageUrl?: string | undefined;
};

const TARGET_SELECTORS: Record<FlyTargetKind, string> = {
  wishlist: '[data-wishlist-target]',
  bag: '[data-shopping-bag-trigger]',
};

const MAX_ACTIVE_PARTICLES = 6;
let activeParticles = 0;

// In-flight counts delay only the visual badge number so it pops on landing,
// while authoritative React state and aria-labels stay immediate.
const inFlightCounts: Record<FlyTargetKind, number> = { wishlist: 0, bag: 0 };
const flightListeners = new Set<() => void>();
let lastAnchoredBubbleAt = 0;
let activeAnchoredScopes = 0;
let activeBubble: {
  el: HTMLElement;
  cleanup: () => void;
  pause: () => void;
  resume: () => void;
} | null = null;

/**
 * Hold a synchronous guard around an async action whose caller renders a
 * button-anchored bubble on rejection, so CartFeedback never races to show
 * a duplicate bottom toast or drawer alert when store.publish runs before catch.
 */
export function beginAnchoredErrorScope(): () => void {
  activeAnchoredScopes += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeAnchoredScopes = Math.max(0, activeAnchoredScopes - 1);
  };
}

/** Let global CartFeedback skip duplicate toasts/pills when a button bubble handles the error. */
export function hasRecentAnchoredBubble(windowMs = 1200): boolean {
  return activeAnchoredScopes > 0 || Date.now() - lastAnchoredBubbleAt < windowMs;
}

function notifyFlightListeners() {
  for (const listener of flightListeners) listener();
}

function addInFlight(kind: FlyTargetKind, delta: number) {
  if (delta <= 0) return;
  inFlightCounts[kind] += delta;
  notifyFlightListeners();
}

function releaseInFlight(kind: FlyTargetKind, delta: number) {
  if (delta <= 0) return;
  inFlightCounts[kind] = Math.max(0, inFlightCounts[kind] - delta);
  notifyFlightListeners();
}

function subscribeFlights(listener: () => void) {
  flightListeners.add(listener);
  return () => {
    flightListeners.delete(listener);
  };
}

/**
 * Returns the number of newly added items currently flying to a navbar icon.
 * Subtract from the real count for visual badge display only (keep aria-label real).
 */
export function usePendingFlightCount(kind: FlyTargetKind): number {
  return useSyncExternalStore(
    subscribeFlights,
    () => inFlightCounts[kind],
    () => 0,
  );
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function canAnimate(element: Element | null | undefined): element is HTMLElement {
  return (
    typeof window !== 'undefined' &&
    element instanceof HTMLElement &&
    typeof element.animate === 'function'
  );
}

/** Snapshot a control's viewport rect before async work or dialog close. */
export function captureSourceRect(element: Element | null | undefined): DOMRect | null {
  if (typeof window === 'undefined' || !element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.closest('[inert], [aria-hidden="true"]')) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  return (
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function findVisibleTarget(kind: FlyTargetKind): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const candidates = document.querySelectorAll<HTMLElement>(TARGET_SELECTORS[kind]);
  for (const candidate of candidates) {
    if (isElementVisible(candidate)) return candidate;
  }
  return null;
}

function resolveCenter(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Notify shoppers on screens where the Wishlist icon is hidden (e.g. mobile PDP). */
export function notifyWishlistIfNoTarget(added: boolean): void {
  if (typeof document === 'undefined') return;
  if (findVisibleTarget('wishlist')) return;
  showStorefrontToast({
    message: added ? 'Saved to wishlist' : 'Removed from wishlist',
    icon: added ? 'heart' : 'heart-outline',
  });
}

/** Show the unified Add-to-Bag toast with an in-place Bag Drawer action. */
export function notifyBagAdded(quantity?: number): void {
  showStorefrontToast({
    message: quantity && quantity > 1 ? `Added ${quantity} to bag` : 'Added to bag',
    icon: 'bag',
    action: {
      label: 'View bag',
      onClick: () => {
        if (!tryOpenBagDrawer()) {
          window.location.assign('/cart');
        }
      },
    },
  });
}

/** Calm, subtle horizontal nudge signaling a blocked or rejected action directly on the button. */
export function shakeControl(element: Element | null | undefined): void {
  if (prefersReducedMotion() || !canAnimate(element)) return;
  element.animate(
    [
      { transform: 'translate3d(0, 0, 0)' },
      { transform: 'translate3d(-3.5px, 0, 0)', offset: 0.22 },
      { transform: 'translate3d(3px, 0, 0)', offset: 0.48 },
      { transform: 'translate3d(-1.5px, 0, 0)', offset: 0.74 },
      { transform: 'translate3d(0, 0, 0)' },
    ],
    {
      duration: 420,
      easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)',
    },
  );
}

/** Dismiss any open button-anchored bubble popover. */
export function dismissButtonBubble(): void {
  if (!activeBubble) return;
  const current = activeBubble;
  activeBubble = null;
  current.cleanup();
}

export type ButtonBubbleOptions = {
  tone?: 'danger' | 'info' | undefined;
  durationMs?: number | undefined;
  /** Also play a gentle horizontal shake on the anchor element (default: true). */
  shake?: boolean | undefined;
  /** Tell CartFeedback not to fire a duplicate bottom toast for this error. */
  suppressToast?: boolean | undefined;
};

/**
 * Show a smooth tooltip-style bubble popover anchored directly above (or flipped below)
 * the clicked button, with a caret pointing straight at it and zero layout shift.
 * Appends inside an open native <dialog> when needed so it stays above the top layer.
 */
export function showButtonBubble(
  anchor: Element | null | undefined,
  message: string,
  options?: ButtonBubbleOptions,
): boolean {
  if (typeof document === 'undefined' || !anchor || !message) return false;
  const rect = anchor.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;

  const tone = options?.tone ?? 'danger';
  const durationMs = options?.durationMs ?? 3800;
  if (options?.shake !== false) shakeControl(anchor);
  if (options?.suppressToast !== false && tone === 'danger') {
    lastAnchoredBubbleAt = Date.now();
  }

  dismissButtonBubble();

  const host = anchor.closest('dialog[open]') ?? document.body;
  const isDanger = tone === 'danger';
  const bgColor = 'var(--color-surface-container-lowest, #ffffff)';
  const fgColor = 'var(--color-on-surface, #1e1b19)';
  const borderColor = isDanger
    ? 'var(--color-border, #ddbfc3)'
    : 'var(--color-border-subtle, #eee7e3)';
  const iconBg = isDanger
    ? 'var(--color-error-container, #ffdad6)'
    : 'var(--color-primary-fixed, #ffd9de)';
  const iconColor = isDanger
    ? 'var(--color-on-error-container, #93000a)'
    : 'var(--color-primary, #7e0e35)';

  const bubble = document.createElement('div');
  bubble.setAttribute('role', isDanger ? 'alert' : 'status');
  bubble.setAttribute('aria-live', 'polite');
  bubble.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'z-index:9999',
    'max-width:min(290px, calc(100vw - 24px))',
    'display:inline-flex',
    'align-items:center',
    'gap:9px',
    'padding:10px 14px',
    'border-radius:14px',
    `background:${bgColor}`,
    `color:${fgColor}`,
    `border:1px solid ${borderColor}`,
    'box-shadow:0 10px 28px -6px rgb(126 14 53 / 18%), 0 3px 10px -2px rgb(30 27 25 / 8%)',
    'font-family:var(--font-plus-jakarta), var(--font-noto-bengali), sans-serif',
    'font-size:12.5px',
    'font-weight:500',
    'line-height:1.4',
    'visibility:hidden',
    'will-change:transform,opacity',
  ].join(';');

  const iconWrap = document.createElement('span');
  iconWrap.setAttribute('aria-hidden', 'true');
  iconWrap.style.cssText = [
    'flex-shrink:0',
    'display:inline-flex',
    'align-items:center',
    'justify-content:center',
    'width:22px',
    'height:22px',
    'border-radius:9999px',
    `background:${iconBg}`,
    `color:${iconColor}`,
  ].join(';');

  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('width', '13');
  icon.setAttribute('height', '13');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '2.2');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  if (isDanger) {
    const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line1.setAttribute('x1', '12');
    line1.setAttribute('y1', '7');
    line1.setAttribute('x2', '12');
    line1.setAttribute('y2', '13');
    const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line2.setAttribute('x1', '12');
    line2.setAttribute('y1', '17');
    line2.setAttribute('x2', '12.01');
    line2.setAttribute('y2', '17');
    icon.append(line1, line2);
  } else {
    const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line1.setAttribute('x1', '12');
    line1.setAttribute('y1', '16');
    line1.setAttribute('x2', '12');
    line1.setAttribute('y2', '11');
    const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line2.setAttribute('x1', '12');
    line2.setAttribute('y1', '7');
    line2.setAttribute('x2', '12.01');
    line2.setAttribute('y2', '7');
    icon.append(line1, line2);
  }
  iconWrap.appendChild(icon);

  const text = document.createElement('span');
  text.textContent = message;
  text.style.cssText = 'flex:1;min-width:0;';

  const arrow = document.createElement('span');
  arrow.setAttribute('aria-hidden', 'true');
  arrow.style.cssText = [
    'position:absolute',
    'width:10px',
    'height:10px',
    `background:${bgColor}`,
    'transform:rotate(45deg)',
    'pointer-events:none',
  ].join(';');

  bubble.append(iconWrap, text, arrow);
  host.appendChild(bubble);

  // Measure and position cleanly relative to the button, clamped inside viewport.
  const bRect = bubble.getBoundingClientRect();
  const anchorCenterX = rect.left + rect.width / 2;
  const margin = 12;
  const gap = 10;
  const placeBelow = rect.top < bRect.height + gap + margin;
  const left = Math.min(
    Math.max(margin, anchorCenterX - bRect.width / 2),
    window.innerWidth - bRect.width - margin,
  );
  const top = placeBelow
    ? Math.min(rect.bottom + gap, window.innerHeight - bRect.height - margin)
    : Math.max(margin, rect.top - bRect.height - gap);

  const arrowCenter = Math.min(Math.max(16, anchorCenterX - left), bRect.width - 16);
  arrow.style.left = `${arrowCenter - 5}px`;
  if (placeBelow) {
    arrow.style.top = '-5px';
    arrow.style.borderTop = `1px solid ${borderColor}`;
    arrow.style.borderLeft = `1px solid ${borderColor}`;
  } else {
    arrow.style.bottom = '-5px';
    arrow.style.borderBottom = `1px solid ${borderColor}`;
    arrow.style.borderRight = `1px solid ${borderColor}`;
  }

  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(top)}px`;
  bubble.style.transformOrigin = `${Math.round(arrowCenter)}px ${placeBelow ? '0%' : '100%'}`;
  bubble.style.visibility = 'visible';

  const reduced = prefersReducedMotion();
  let closing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let remaining = durationMs;
  let startedAt = 0;

  const startY = placeBelow ? -5 : 6;
  const enterAnim =
    typeof bubble.animate === 'function'
      ? bubble.animate(
          reduced
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [
                { transform: `translate3d(0, ${startY}px, 0) scale(0.93)`, opacity: 0 },
                {
                  transform: `translate3d(0, ${placeBelow ? 1 : -1}px, 0) scale(1.015)`,
                  opacity: 1,
                  offset: 0.7,
                },
                { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
              ],
          { duration: reduced ? 120 : 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
      : null;

  const startTop = rect.top;
  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const detachListeners = () => {
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', dismiss);
  };
  const removeNow = () => {
    clearTimer();
    detachListeners();
    enterAnim?.cancel();
    bubble.remove();
  };
  const dismiss = () => {
    if (closing) return;
    closing = true;
    clearTimer();
    detachListeners();
    if (activeBubble?.el === bubble) activeBubble = null;
    if (typeof bubble.animate === 'function') {
      const exitAnim = bubble.animate(
        reduced
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
              { transform: `translate3d(0, ${placeBelow ? -3 : 3}px, 0) scale(0.97)`, opacity: 0 },
            ],
        { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
      );
      exitAnim.onfinish = () => bubble.remove();
      exitAnim.oncancel = () => bubble.remove();
    } else {
      bubble.remove();
    }
  };

  const schedule = (ms: number) => {
    clearTimer();
    remaining = ms;
    startedAt = Date.now();
    timer = setTimeout(dismiss, ms);
  };
  const pause = () => {
    if (!timer) return;
    remaining = Math.max(800, remaining - (Date.now() - startedAt));
    clearTimer();
  };
  const resume = () => {
    if (closing || timer) return;
    schedule(remaining);
  };

  const onOutsidePointer = (e: PointerEvent) => {
    const target = e.target as Node | null;
    if (target && (bubble.contains(target) || anchor.contains(target))) return;
    dismiss();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') dismiss();
  };
  const onScroll = () => {
    const liveTop = anchor.getBoundingClientRect().top;
    if (Math.abs(liveTop - startTop) > 16) dismiss();
  };

  bubble.addEventListener('pointerenter', pause);
  bubble.addEventListener('pointerleave', resume);
  bubble.addEventListener('focusin', pause);
  bubble.addEventListener('focusout', resume);
  // Delay outside-pointer listener by one tick so the triggering click never immediately closes it.
  window.setTimeout(() => {
    if (!closing) {
      document.addEventListener('pointerdown', onOutsidePointer, true);
      document.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', dismiss);
    }
  }, 0);

  schedule(durationMs);
  activeBubble = { el: bubble, cleanup: removeNow, pause, resume };
  return true;
}

/** Tactile press-and-settle calibrated to control width (subtle for CTAs, slightly livelier for icons). */
export function bounceControl(element: Element | null | undefined): void {
  if (prefersReducedMotion() || !canAnimate(element)) return;
  const width = element.getBoundingClientRect().width;
  const isCompactIcon = width > 0 && width <= 64;
  element.animate(
    isCompactIcon
      ? [
          { transform: 'scale(1)' },
          { transform: 'scale(0.9)', offset: 0.25 },
          { transform: 'scale(1.1)', offset: 0.6 },
          { transform: 'scale(1)' },
        ]
      : [
          { transform: 'scale(1)' },
          { transform: 'scale(0.965)', offset: 0.28 },
          { transform: 'scale(1.025)', offset: 0.66 },
          { transform: 'scale(1)' },
        ],
    {
      duration: 360,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  );
}

function createDotFallback(size = 13): HTMLElement {
  const dot = document.createElement('span');
  dot.setAttribute('aria-hidden', 'true');
  dot.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${size}px`,
    `height:${size}px`,
    'border-radius:9999px',
    'background:var(--color-primary)',
    'border:1.5px solid var(--color-on-primary)',
    'box-shadow:0 4px 12px rgb(126 14 53 / 34%)',
    'pointer-events:none',
    'z-index:9999',
    'will-change:transform,opacity',
  ].join(';');
  return dot;
}

function createFlyingVisual(
  kind: FlyTargetKind,
  imageUrl?: string,
): { el: HTMLElement; size: number } {
  if (kind === 'wishlist') {
    const size = 24;
    const wrapper = document.createElement('span');
    wrapper.setAttribute('aria-hidden', 'true');
    wrapper.style.cssText = [
      'position:fixed',
      'left:0',
      'top:0',
      `width:${size}px`,
      `height:${size}px`,
      'display:grid',
      'place-items:center',
      'pointer-events:none',
      'z-index:9999',
      'will-change:transform,opacity',
      'filter:drop-shadow(0 4px 10px rgb(126 14 53 / 38%))',
    ].join(';');

    const heart = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    heart.setAttribute('viewBox', '0 0 24 24');
    heart.setAttribute('width', String(size));
    heart.setAttribute('height', String(size));
    heart.setAttribute('aria-hidden', 'true');
    heart.setAttribute('fill', 'var(--color-primary)');
    heart.setAttribute('stroke', 'var(--color-on-primary)');
    heart.setAttribute('stroke-width', '1.8');
    heart.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z',
    );
    heart.appendChild(path);
    wrapper.appendChild(heart);
    return { el: wrapper, size };
  }

  if (imageUrl) {
    const size = 34;
    const bubble = document.createElement('span');
    bubble.setAttribute('aria-hidden', 'true');
    bubble.style.cssText = [
      'position:fixed',
      'left:0',
      'top:0',
      `width:${size}px`,
      `height:${size}px`,
      'border-radius:9999px',
      'overflow:hidden',
      'background:var(--color-primary)',
      'border:2px solid var(--color-on-primary)',
      'box-shadow:0 0 0 1px rgb(126 14 53 / 30%), 0 6px 16px rgb(30 27 25 / 22%)',
      'pointer-events:none',
      'z-index:9999',
      'will-change:transform,opacity',
    ].join(';');

    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = '';
    img.decoding = 'async';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
    img.addEventListener('error', () => img.remove(), { once: true });
    bubble.appendChild(img);
    return { el: bubble, size };
  }

  return { el: createDotFallback(13), size: 13 };
}

/** Bubble ring burst + icon/badge pop when the flying element lands on a navbar icon. */
function playArrivalBubble(target: HTMLElement, anchorRect: DOMRect): void {
  const { x, y } = resolveCenter(anchorRect);
  const ring = document.createElement('span');
  const size = 28;
  ring.setAttribute('aria-hidden', 'true');
  ring.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${size}px`,
    `height:${size}px`,
    'border-radius:9999px',
    'border:2px solid var(--color-primary)',
    'pointer-events:none',
    'z-index:9999',
    'will-change:transform,opacity',
    `transform:translate3d(${x - size / 2}px,${y - size / 2}px,0) scale(0.45)`,
    'opacity:0.78',
  ].join(';');
  document.body.appendChild(ring);

  const ringAnimation = ring.animate(
    [
      {
        transform: `translate3d(${x - size / 2}px,${y - size / 2}px,0) scale(0.55)`,
        opacity: 0.55,
      },
      {
        transform: `translate3d(${x - size / 2}px,${y - size / 2}px,0) scale(1.72)`,
        opacity: 0,
      },
    ],
    {
      duration: 540,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    },
  );
  const cleanupRing = () => ring.remove();
  ringAnimation.onfinish = cleanupRing;
  ringAnimation.oncancel = cleanupRing;

  if (canAnimate(target)) {
    target.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.12)', offset: 0.38 },
        { transform: 'scale(0.98)', offset: 0.72 },
        { transform: 'scale(1)' },
      ],
      { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }

  const badge = target.querySelector<HTMLElement>('[data-count-badge]');
  if (canAnimate(badge)) {
    badge.animate(
      [
        { transform: 'scale(0.6)' },
        { transform: 'scale(1.22)', offset: 0.45 },
        { transform: 'scale(0.97)', offset: 0.78 },
        { transform: 'scale(1)' },
      ],
      { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }
}

/**
 * Launch a lightweight GPU-composited mini heart (Wishlist) or circular product
 * thumbnail (Bag) along a curved arc to the visible navbar icon. Holds the visual
 * badge increment until landing so the count pops right when the bubble bursts.
 *
 * Returns `true` when the visual flight actually launched so callers can skip
 * redundant floating toasts when the navbar icon already confirms the action.
 */
export function flyDotToTarget(
  kind: FlyTargetKind,
  source: Element | DOMRect | null | undefined,
  options?: FlyOptions,
): boolean {
  if (!source || typeof document === 'undefined') return false;

  const target = findVisibleTarget(kind);
  if (!target) {
    if (kind === 'wishlist') {
      showStorefrontToast({ message: 'Saved to wishlist', icon: 'heart' });
      return true;
    }
    return false;
  }

  if (prefersReducedMotion() || activeParticles >= MAX_ACTIVE_PARTICLES) return false;

  const startRect = source instanceof DOMRect ? source : captureSourceRect(source);
  const iconAnchor = target.querySelector<Element>('svg') ?? target;
  const endRect = iconAnchor.getBoundingClientRect();
  if (!startRect || endRect.width === 0 || endRect.height === 0) return false;

  const start = resolveCenter(startRect);
  const end = resolveCenter(endRect);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 12) return false;

  const delta = Math.max(0, Math.floor(options?.delta ?? 1));
  addInFlight(kind, delta);

  // Lift the arc gracefully upward so the visual clears nearby cards and headers.
  const midX = (start.x + end.x) / 2;
  const arcLift = Math.min(130, Math.max(48, distance * 0.2));
  const midY = Math.min(start.y, end.y) - arcLift;

  const { el: visual, size } = createFlyingVisual(kind, options?.imageUrl);
  const half = size / 2;
  document.body.appendChild(visual);

  const steps = 20;
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const x = inv * inv * start.x + 2 * inv * t * midX + t * t * end.x - half;
    const y = inv * inv * start.y + 2 * inv * t * midY + t * t * end.y - half;
    const scale = t < 0.35 ? 0.82 + (t / 0.35) * 0.24 : 1.06 - ((t - 0.35) / 0.65) * 0.48;
    const opacity = t > 0.86 ? 1 - (t - 0.86) / 0.14 : 1;
    keyframes.push({
      transform: `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${scale.toFixed(3)})`,
      opacity,
      offset: t,
    });
  }

  // Smooth ease-in-out timing lets the eye calmly follow lift-off, glide, and landing.
  const duration = Math.min(920, Math.max(680, Math.round(distance * 0.95)));
  activeParticles += 1;

  const animation = visual.animate(keyframes, {
    duration,
    easing: 'cubic-bezier(0.42, 0.0, 0.22, 1.0)',
    fill: 'forwards',
  });

  let settled = false;
  const finish = (arrived: boolean) => {
    if (settled) return;
    settled = true;
    activeParticles = Math.max(0, activeParticles - 1);
    visual.remove();
    // Release the held count first so React mounts/updates CountBadge before the pop.
    releaseInFlight(kind, delta);
    if (arrived) {
      window.requestAnimationFrame(() => {
        const liveTarget = findVisibleTarget(kind) ?? target;
        const liveAnchor = liveTarget.querySelector<Element>('svg') ?? liveTarget;
        const liveRect = liveAnchor.getBoundingClientRect();
        if (liveRect.width > 0 && liveRect.height > 0) {
          playArrivalBubble(liveTarget, liveRect);
        }
      });
    }
  };

  animation.onfinish = () => finish(true);
  animation.oncancel = () => finish(false);
  return true;
}

/** Combined tactile bounce on the source button + flying visual to the target navbar icon. */
export function animateAddToTarget(
  kind: FlyTargetKind,
  source: Element | null | undefined,
  options?: FlyOptions,
): boolean {
  bounceControl(source);
  return flyDotToTarget(kind, source, options);
}
