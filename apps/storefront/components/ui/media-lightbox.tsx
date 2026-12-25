'use client';

import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  animate,
  AnimatePresence,
  type AnimationPlaybackControls,
  LayoutGroup,
  MAEVELLE_EASE,
  MAEVELLE_LIGHTBOX_SPRING,
  MotionCount,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  RotateCcwIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '@/components/ui/icons';
import {
  applyAxisRubberBand,
  applyScaleRubberBand,
  applySlideEdgeResistance,
  type AxisSample,
  clampPanOffset,
  clampScale,
  computeAxisVelocity,
  computeDoubleTapTarget,
  computeFocalZoomTransform,
  computeLightboxBackdropOpacity,
  computeLightboxDismissScale,
  computeMaxPanOffset,
  computePinchDistance,
  computePinchMidpoint,
  isPointInsideContainedMedia,
  LIGHTBOX_DESKTOP_ZOOM_SCALE,
  LIGHTBOX_DISMISS_DURATION_MS,
  LIGHTBOX_DOUBLE_TAP_SCALE,
  LIGHTBOX_EASE_OUT,
  LIGHTBOX_MAX_SCALE,
  LIGHTBOX_MIN_SCALE,
  LIGHTBOX_REDUCED_MOTION_MS,
  type Point2D,
  recordAxisSample,
  shouldAdvanceSlide,
  shouldDismissLightbox,
  type TransformState,
} from '@/components/ui/lightbox-physics';
import { acquireScrollLock } from '@/components/ui/scroll-lock';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { getAdjacentIndices, preloadImageUrls } from '@/lib/media/preload';

export interface MediaLightboxItem {
  readonly id: string;
  readonly type?: 'IMAGE' | 'VIDEO';
  readonly src: string;
  readonly thumbnailSrc?: string | undefined;
  readonly posterSrc?: string | undefined;
  readonly alt: string;
  readonly caption?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface MediaLightboxProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly items: readonly MediaLightboxItem[];
  readonly activeIndex: number;
  readonly onIndexChange?: ((index: number) => void) | undefined;
  readonly ariaLabel?: string | undefined;
  readonly title?: string | undefined;
  readonly footerActions?: ReactNode | undefined;
  readonly aside?: ReactNode | undefined;
  readonly showThumbnails?: boolean | undefined;
  readonly showZoomControls?: boolean | undefined;
  readonly closeOnPopState?: boolean | undefined;
}

const openLightboxStack: string[] = [];

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const DRAG_ACTIVATION_PX = 7;
const DOUBLE_TAP_WINDOW_MS = 270;
const DOUBLE_TAP_MAX_DIST_PX = 28;
const ZOOM_STEP_FACTOR = 1.45;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clearActivePressedState(): void {
  if (typeof document === 'undefined') return;
  for (const el of document.querySelectorAll<HTMLElement>('[data-pressed="true"]')) {
    delete el.dataset.pressed;
  }
}

/**
 * Unified iOS Photos-style fullscreen media lightbox with zero-rerender
 * direct-DOM pinch-to-zoom, focal double-tap/click zoom, bounded panning,
 * horizontal swipe navigation, vertical drag-to-dismiss, desktop wheel zoom,
 * keyboard shortcuts, ScrollMemory-safe scroll locking, and focus trapping.
 */
export function MediaLightbox({
  isOpen,
  onClose,
  items,
  activeIndex,
  onIndexChange,
  ariaLabel = 'Media viewer',
  title,
  footerActions,
  aside,
  showThumbnails = true,
  showZoomControls = true,
  closeOnPopState = true,
}: MediaLightboxProps) {
  const lightboxId = useId();
  const [mounted, setMounted] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [dataState, setDataState] = useState<'open' | 'closed'>('closed');
  const [chromeVisible, setChromeVisible] = useState(true);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const transformLayerRef = useRef<HTMLDivElement>(null);
  const mediaElRef = useRef<HTMLImageElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const onCloseRef = useRef(onClose);
  const onIndexChangeRef = useRef(onIndexChange);
  const activeIndexRef = useRef(activeIndex);
  const itemsRef = useRef(items);
  const isDismissingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const chromeTapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const activeSpringsRef = useRef<AnimationPlaybackControls[]>([]);
  const [slideDirection, setSlideDirection] = useState<-1 | 0 | 1>(0);

  // Authoritative gesture transform (never stored in React state during drags).
  const transformRef = useRef<TransformState>({ scale: 1, x: 0, y: 0 });
  const activePointersRef = useRef<Map<number, Point2D>>(new Map());

  type DragState =
    | {
        mode: 'idle' | 'pan' | 'swipe' | 'dismiss';
        pointerId: number;
        pointerType: string;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
        startTransform: TransformState;
        samplesX: AxisSample[];
        samplesY: AxisSample[];
        moved: boolean;
      }
    | {
        mode: 'pinch';
        startDist: number;
        startMid: Point2D;
        startTransform: TransformState;
      };

  const gestureRef = useRef<DragState | null>(null);

  const total = items.length;
  const safeIndex = total > 0 ? Math.max(0, Math.min(total - 1, activeIndex)) : 0;
  const current = items[safeIndex];
  const isVideo = current?.type === 'VIDEO';
  const hasMultiple = total > 1;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    onCloseRef.current = onClose;
    onIndexChangeRef.current = onIndexChange;
    activeIndexRef.current = safeIndex;
    itemsRef.current = items;
  }, [onClose, onIndexChange, safeIndex, items]);

  const measureContentBox = useCallback(() => {
    const stage = stageRef.current;
    const vw = stage?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1);
    const vh = stage?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 1);
    const img = mediaElRef.current;
    const natW = img?.naturalWidth || current?.width || 0;
    const natH = img?.naturalHeight || current?.height || 0;

    if (natW > 0 && natH > 0) {
      const fit = Math.min(vw / natW, vh / natH, 1);
      // Fit image within stage preserving aspect ratio (mirrors object-contain).
      const fitted = Math.min(vw / natW, vh / natH);
      const ratio = fit > 0 ? fitted : 1;
      return {
        viewportWidth: vw,
        viewportHeight: vh,
        contentWidth: Math.min(vw, natW * ratio),
        contentHeight: Math.min(vh, natH * ratio),
      };
    }

    const renderedRect = img?.getBoundingClientRect();
    return {
      viewportWidth: vw,
      viewportHeight: vh,
      contentWidth: renderedRect?.width || vw,
      contentHeight: renderedRect?.height || vh,
    };
  }, [current?.width, current?.height]);

  const stopActiveSprings = useCallback(() => {
    const controls = activeSpringsRef.current;
    if (controls.length === 0) return;
    activeSpringsRef.current = [];
    for (const control of controls) control.stop();
  }, []);

  const applyLayerTransform = useCallback(
    (next: TransformState, options?: { transition?: string; backdropOpacity?: number }) => {
      const layer = transformLayerRef.current;
      const backdrop = backdropRef.current;
      transformRef.current = next;

      if (layer) {
        layer.style.transition = options?.transition ?? 'none';
        layer.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.scale})`;
      }
      if (backdrop && options?.backdropOpacity !== undefined) {
        backdrop.style.transition = options.transition === 'none' ? 'none' : '';
        backdrop.style.opacity = String(options.backdropOpacity);
      }
    },
    [],
  );

  const syncZoomUi = useCallback((scale: number) => {
    const pct = Math.round(scale * 100);
    setZoomPercent((prev) => (prev === pct ? prev : pct));
    const layer = transformLayerRef.current;
    if (layer) {
      layer.dataset.zoomed = scale > 1.02 ? 'true' : 'false';
    }
  }, []);

  const springToTransform = useCallback(
    (
      target: TransformState,
      options?: {
        velocityX?: number | undefined;
        velocityY?: number | undefined;
        backdropTarget?: number | undefined;
        announce?: boolean | undefined;
      },
    ) => {
      stopActiveSprings();
      const reduced = prefersReducedMotion();
      if (reduced) {
        applyLayerTransform(target, {
          transition: 'none',
          backdropOpacity: options?.backdropTarget ?? 1,
        });
        syncZoomUi(target.scale);
        if (options?.announce) {
          setLiveAnnouncement(`Zoom ${Math.round(target.scale * 100)}%`);
        }
        return;
      }

      const start = { ...transformRef.current };
      const currentBackdrop = Number.parseFloat(backdropRef.current?.style.opacity || '1');
      const startBackdrop = Number.isFinite(currentBackdrop) ? currentBackdrop : 1;
      const targetBackdrop = options?.backdropTarget ?? 1;

      const live = { ...start };
      let liveBackdrop = startBackdrop;

      const paint = () => {
        applyLayerTransform(
          { scale: live.scale, x: live.x, y: live.y },
          { transition: 'none', backdropOpacity: liveBackdrop },
        );
      };

      const controls: AnimationPlaybackControls[] = [];

      if (Math.abs(target.x - start.x) > 0.25 || Math.abs(options?.velocityX ?? 0) > 10) {
        controls.push(
          animate(start.x, target.x, {
            ...MAEVELLE_LIGHTBOX_SPRING,
            velocity: options?.velocityX ?? 0,
            onUpdate: (value) => {
              live.x = value;
              paint();
            },
          }),
        );
      } else {
        live.x = target.x;
      }

      if (Math.abs(target.y - start.y) > 0.25 || Math.abs(options?.velocityY ?? 0) > 10) {
        controls.push(
          animate(start.y, target.y, {
            ...MAEVELLE_LIGHTBOX_SPRING,
            velocity: options?.velocityY ?? 0,
            onUpdate: (value) => {
              live.y = value;
              paint();
            },
          }),
        );
      } else {
        live.y = target.y;
      }

      if (Math.abs(target.scale - start.scale) > 0.002) {
        controls.push(
          animate(start.scale, target.scale, {
            ...MAEVELLE_LIGHTBOX_SPRING,
            onUpdate: (value) => {
              live.scale = value;
              paint();
            },
          }),
        );
      } else {
        live.scale = target.scale;
      }

      if (Math.abs(targetBackdrop - startBackdrop) > 0.005) {
        controls.push(
          animate(startBackdrop, targetBackdrop, {
            duration: 0.24,
            ease: MAEVELLE_EASE,
            onUpdate: (value) => {
              liveBackdrop = value;
              paint();
            },
          }),
        );
      } else {
        liveBackdrop = targetBackdrop;
      }

      if (controls.length === 0) {
        paint();
      } else {
        activeSpringsRef.current = controls;
      }

      syncZoomUi(target.scale);
      if (options?.announce) {
        setLiveAnnouncement(`Zoom ${Math.round(target.scale * 100)}%`);
      }
    },
    [applyLayerTransform, stopActiveSprings, syncZoomUi],
  );

  const resetZoom = useCallback(
    (animateSpring = true, velocity?: { x?: number; y?: number }) => {
      if (animateSpring) {
        springToTransform(
          { scale: 1, x: 0, y: 0 },
          {
            velocityX: velocity?.x,
            velocityY: velocity?.y,
            backdropTarget: 1,
          },
        );
      } else {
        stopActiveSprings();
        applyLayerTransform({ scale: 1, x: 0, y: 0 }, { transition: 'none', backdropOpacity: 1 });
        syncZoomUi(1);
      }
    },
    [applyLayerTransform, springToTransform, stopActiveSprings, syncZoomUi],
  );

  const animateToTransform = useCallback(
    (target: TransformState, announce?: boolean, velocity?: { x?: number; y?: number }) => {
      springToTransform(target, {
        announce,
        velocityX: velocity?.x,
        velocityY: velocity?.y,
        backdropTarget: 1,
      });
    },
    [springToTransform],
  );

  const stepZoom = useCallback(
    (direction: 'in' | 'out' | 'reset') => {
      if (isVideo) return;
      if (direction === 'reset') {
        animateToTransform({ scale: 1, x: 0, y: 0 }, true);
        return;
      }
      const cur = transformRef.current;
      const nextScale = clampScale(
        direction === 'in' ? cur.scale * ZOOM_STEP_FACTOR : cur.scale / ZOOM_STEP_FACTOR,
      );
      if (nextScale <= 1.02) {
        animateToTransform({ scale: 1, x: 0, y: 0 }, true);
        return;
      }
      const box = measureContentBox();
      const { maxX, maxY } = computeMaxPanOffset({
        ...box,
        scale: nextScale,
      });
      const ratio = nextScale / Math.max(0.01, cur.scale);
      const clamped = clampPanOffset(cur.x * ratio, cur.y * ratio, maxX, maxY);
      animateToTransform({ scale: nextScale, x: clamped.x, y: clamped.y }, true);
    },
    [animateToTransform, isVideo, measureContentBox],
  );

  const navigateBy = useCallback(
    (delta: -1 | 1) => {
      if (!onIndexChangeRef.current || itemsRef.current.length <= 1) return;
      const count = itemsRef.current.length;
      const next = (activeIndexRef.current + delta + count) % count;
      if (next === activeIndexRef.current) return;
      setSlideDirection(delta);
      resetZoom(false);
      onIndexChangeRef.current(next);
    },
    [resetZoom],
  );

  const performDismissClose = useCallback(
    (directionY = 1) => {
      if (isDismissingRef.current) return;
      isDismissingRef.current = true;
      stopActiveSprings();
      const reduced = prefersReducedMotion();
      const layer = transformLayerRef.current;
      const backdrop = backdropRef.current;
      const vh = stageRef.current?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);

      if (backdrop) {
        backdrop.style.transition = `opacity ${reduced ? LIGHTBOX_REDUCED_MOTION_MS : LIGHTBOX_DISMISS_DURATION_MS}ms ${LIGHTBOX_EASE_OUT}`;
        backdrop.style.opacity = '0';
      }
      if (layer) {
        if (reduced) {
          layer.style.transition = `opacity ${LIGHTBOX_REDUCED_MOTION_MS}ms ease-out`;
          layer.style.opacity = '0';
        } else {
          layer.style.transition = `transform ${LIGHTBOX_DISMISS_DURATION_MS}ms ${LIGHTBOX_EASE_OUT}, opacity ${LIGHTBOX_DISMISS_DURATION_MS}ms ${LIGHTBOX_EASE_OUT}`;
          layer.style.transform = `translate3d(0, ${Math.sign(directionY || 1) * vh * 0.42}px, 0) scale(0.82)`;
          layer.style.opacity = '0';
        }
      }

      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        isDismissingRef.current = false;
        onCloseRef.current();
      }, reduced ? LIGHTBOX_REDUCED_MOTION_MS : LIGHTBOX_DISMISS_DURATION_MS);
    },
    [],
  );

  // Open / close lifecycle with entrance & exit transition coordination.
  useEffect(() => {
    if (isOpen && current) {
      isDismissingRef.current = false;
      setRendered(true);
      setChromeVisible(true);
      transformRef.current = { scale: 1, x: 0, y: 0 };
      setZoomPercent(100);
      const raf = window.requestAnimationFrame(() => {
        setDataState('open');
        const layer = transformLayerRef.current;
        const backdrop = backdropRef.current;
        if (layer) {
          layer.style.opacity = '';
          layer.style.transform = 'translate3d(0, 0, 0) scale(1)';
          layer.style.transition = '';
          layer.dataset.zoomed = 'false';
        }
        if (backdrop) {
          backdrop.style.opacity = '';
          backdrop.style.transition = '';
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }

    setDataState('closed');
    if (rendered) {
      const delay = prefersReducedMotion() ? LIGHTBOX_REDUCED_MOTION_MS : 200;
      const timer = window.setTimeout(() => {
        setRendered(false);
        transformRef.current = { scale: 1, x: 0, y: 0 };
        setZoomPercent(100);
      }, delay);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isOpen, rendered, current]);

  // Acquire scroll lock, maintain dialog stack, focus trap & restoration, and popstate close.
  useEffect(() => {
    if (!isOpen) return;

    const releaseLock = acquireScrollLock(`media-lightbox-${lightboxId}`);
    openLightboxStack.push(lightboxId);
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      if (closeBtnRef.current) {
        closeBtnRef.current.focus({ preventScroll: true });
      } else {
        rootRef.current?.focus({ preventScroll: true });
      }
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (openLightboxStack[openLightboxStack.length - 1] !== lightboxId) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === 'ArrowLeft' && itemsRef.current.length > 1) {
        event.preventDefault();
        navigateBy(-1);
        return;
      }

      if (event.key === 'ArrowRight' && itemsRef.current.length > 1) {
        event.preventDefault();
        navigateBy(1);
        return;
      }

      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        stepZoom('in');
        return;
      }

      if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        stepZoom('out');
        return;
      }

      if (event.key === '0') {
        event.preventDefault();
        stepZoom('reset');
        return;
      }

      if (event.key === 'Tab' && rootRef.current) {
        const focusables = Array.from(
          rootRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || !rootRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !rootRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    const onPopState = () => {
      if (closeOnPopState) {
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    if (closeOnPopState) {
      window.addEventListener('popstate', onPopState);
    }

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      if (closeOnPopState) {
        window.removeEventListener('popstate', onPopState);
      }
      const idx = openLightboxStack.lastIndexOf(lightboxId);
      if (idx !== -1) openLightboxStack.splice(idx, 1);
      releaseLock();

      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        const active = document.activeElement;
        if (!active || active === document.body || rootRef.current?.contains(active)) {
          prev.focus({ preventScroll: true });
        }
      }
    };
  }, [isOpen, lightboxId, closeOnPopState, navigateBy, stepZoom]);

  // Reset zoom and announce frame changes cleanly.
  useEffect(() => {
    if (!isOpen || !current) return;
    resetZoom(false);
    if (hasMultiple) {
      setLiveAnnouncement(`Image ${safeIndex + 1} of ${total}${current.alt ? `: ${current.alt}` : ''}`);
    }
    const adjacent = getAdjacentIndices(safeIndex, total)
      .map((idx) => items[idx])
      .filter((item): item is MediaLightboxItem => Boolean(item && item.type !== 'VIDEO'))
      .map((item) => item.src);
    preloadImageUrls(adjacent);
  }, [isOpen, safeIndex, total, current, hasMultiple, items, resetZoom]);

  // Non-passive wheel zoom listener for trackpad pinch (`ctrlKey`) & mouse wheel zoom.
  useEffect(() => {
    const stage = stageRef.current;
    if (!isOpen || !rendered || !stage || isVideo) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const cur = transformRef.current;
      const sensitivity = event.ctrlKey || event.metaKey ? 0.01 : 0.0022;
      const nextScale = clampScale(cur.scale * Math.exp(-event.deltaY * sensitivity));

      if (nextScale <= 1.01) {
        applyLayerTransform({ scale: 1, x: 0, y: 0 }, { transition: 'none', backdropOpacity: 1 });
        syncZoomUi(1);
        return;
      }

      const focused = computeFocalZoomTransform({
        currentScale: cur.scale,
        targetScale: nextScale,
        currentX: cur.x,
        currentY: cur.y,
        focalX: event.clientX,
        focalY: event.clientY,
        viewportCenterX: rect.left + rect.width * 0.5,
        viewportCenterY: rect.top + rect.height * 0.5,
      });
      const box = measureContentBox();
      const { maxX, maxY } = computeMaxPanOffset({ ...box, scale: nextScale });
      const clamped = clampPanOffset(focused.x, focused.y, maxX, maxY);
      applyLayerTransform(
        { scale: nextScale, x: clamped.x, y: clamped.y },
        { transition: 'none', backdropOpacity: 1 },
      );
      syncZoomUi(nextScale);
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [isOpen, rendered, isVideo, applyLayerTransform, measureContentBox, syncZoomUi]);

  // Cleanup pending timers and active Motion springs on unmount.
  useEffect(() => {
    return () => {
      stopActiveSprings();
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      if (chromeTapTimerRef.current !== null) window.clearTimeout(chromeTapTimerRef.current);
    };
  }, [stopActiveSprings]);

  const triggerFocalToggle = useCallback(
    (clientX: number, clientY: number, scaleTarget: number) => {
      if (isVideo) return;
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const box = measureContentBox();
      const target = computeDoubleTapTarget({
        currentScale: transformRef.current.scale,
        targetScale: scaleTarget,
        tapX: clientX,
        tapY: clientY,
        viewportLeft: rect.left,
        viewportTop: rect.top,
        viewportWidth: box.viewportWidth,
        viewportHeight: box.viewportHeight,
        contentWidth: box.contentWidth,
        contentHeight: box.contentHeight,
      });
      animateToTransform(target, true);
    },
    [animateToTransform, isVideo, measureContentBox],
  );

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // Allow video controls and buttons inside the stage to operate natively.
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, video')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    // Interrupt any running settle spring immediately on touch-down (iOS feel).
    stopActiveSprings();
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may not support capture.
    }

    const pt = { x: event.clientX, y: event.clientY };
    activePointersRef.current.set(event.pointerId, pt);

    if (activePointersRef.current.size === 2 && !isVideo) {
      clearActivePressedState();
      if (chromeTapTimerRef.current !== null) {
        window.clearTimeout(chromeTapTimerRef.current);
        chromeTapTimerRef.current = null;
      }
      const [p1, p2] = Array.from(activePointersRef.current.values());
      if (p1 && p2) {
        gestureRef.current = {
          mode: 'pinch',
          startDist: Math.max(8, computePinchDistance(p1, p2)),
          startMid: computePinchMidpoint(p1, p2),
          startTransform: { ...transformRef.current },
        };
      }
      return;
    }

    const now = performance.now();
    gestureRef.current = {
      mode: 'idle',
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: pt.x,
      startY: pt.y,
      originX: pt.x,
      originY: pt.y,
      startTransform: { ...transformRef.current },
      samplesX: [{ v: pt.x, t: now }],
      samplesY: [{ v: pt.y, t: now }],
      moved: false,
    };
  };

  const handleStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || !activePointersRef.current.has(event.pointerId)) return;
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (gesture.mode === 'pinch') {
      const stage = stageRef.current;
      const [p1, p2] = Array.from(activePointersRef.current.values());
      if (!stage || !p1 || !p2) return;
      const rect = stage.getBoundingClientRect();
      const dist = Math.max(8, computePinchDistance(p1, p2));
      const mid = computePinchMidpoint(p1, p2);
      const rawScale = gesture.startTransform.scale * (dist / gesture.startDist);
      const scale = applyScaleRubberBand(rawScale, LIGHTBOX_MIN_SCALE, LIGHTBOX_MAX_SCALE);

      const focal = computeFocalZoomTransform({
        currentScale: gesture.startTransform.scale,
        targetScale: scale,
        currentX: gesture.startTransform.x,
        currentY: gesture.startTransform.y,
        focalX: gesture.startMid.x,
        focalY: gesture.startMid.y,
        viewportCenterX: rect.left + rect.width * 0.5,
        viewportCenterY: rect.top + rect.height * 0.5,
      });
      const dx = mid.x - gesture.startMid.x;
      const dy = mid.y - gesture.startMid.y;

      applyLayerTransform(
        { scale, x: focal.x + dx, y: focal.y + dy },
        { transition: 'none', backdropOpacity: 1 },
      );
      return;
    }

    if (gesture.pointerId !== event.pointerId) return;
    const now = performance.now();
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    recordAxisSample(gesture.samplesX, event.clientX, now);
    recordAxisSample(gesture.samplesY, event.clientY, now);

    if (gesture.mode === 'idle') {
      if (Math.hypot(dx, dy) < DRAG_ACTIVATION_PX) return;
      clearActivePressedState();
      gesture.moved = true;
      if (chromeTapTimerRef.current !== null) {
        window.clearTimeout(chromeTapTimerRef.current);
        chromeTapTimerRef.current = null;
      }

      if (gesture.startTransform.scale > 1.02 && !isVideo) {
        gesture.mode = 'pan';
      } else if (Math.abs(dy) >= Math.abs(dx) * 1.1) {
        gesture.mode = 'dismiss';
      } else if (hasMultiple) {
        gesture.mode = 'swipe';
      } else {
        gesture.mode = 'dismiss';
      }
      if (transformLayerRef.current && gesture.mode === 'pan') {
        transformLayerRef.current.dataset.dragging = 'true';
      }
    }

    if (gesture.mode === 'pan') {
      const box = measureContentBox();
      const { maxX, maxY } = computeMaxPanOffset({
        ...box,
        scale: gesture.startTransform.scale,
      });
      const x = applyAxisRubberBand(gesture.startTransform.x + dx, maxX);
      const y = applyAxisRubberBand(gesture.startTransform.y + dy, maxY);
      applyLayerTransform(
        { scale: gesture.startTransform.scale, x, y },
        { transition: 'none', backdropOpacity: 1 },
      );
      return;
    }

    if (gesture.mode === 'swipe') {
      const x = applySlideEdgeResistance(dx, safeIndex, total);
      applyLayerTransform({ scale: 1, x, y: 0 }, { transition: 'none', backdropOpacity: 1 });
      return;
    }

    if (gesture.mode === 'dismiss') {
      const vh = stageRef.current?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
      const reduced = prefersReducedMotion();
      const scale = reduced ? 1 : computeLightboxDismissScale(dy, vh);
      const opacity = computeLightboxBackdropOpacity(dy, vh);
      applyLayerTransform(
        { scale, x: reduced ? 0 : dx * 0.25, y: dy },
        { transition: 'none', backdropOpacity: opacity },
      );
    }
  };

  const handleStagePointerEnd = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    activePointersRef.current.delete(event.pointerId);
    const gesture = gestureRef.current;
    if (!gesture) return;

    if (transformLayerRef.current) {
      delete transformLayerRef.current.dataset.dragging;
    }

    if (gesture.mode === 'pinch') {
      if (activePointersRef.current.size > 0) return;
      gestureRef.current = null;
      const cur = transformRef.current;
      const clampedScale = clampScale(cur.scale, LIGHTBOX_MIN_SCALE, LIGHTBOX_MAX_SCALE);
      if (clampedScale <= 1.04) {
        animateToTransform({ scale: 1, x: 0, y: 0 }, false);
        return;
      }
      const box = measureContentBox();
      const { maxX, maxY } = computeMaxPanOffset({ ...box, scale: clampedScale });
      const clamped = clampPanOffset(cur.x, cur.y, maxX, maxY);
      animateToTransform({ scale: clampedScale, x: clamped.x, y: clamped.y }, false);
      return;
    }

    if (gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;

    if (cancelled) {
      if (gesture.mode === 'pan') {
        const box = measureContentBox();
        const { maxX, maxY } = computeMaxPanOffset({ ...box, scale: transformRef.current.scale });
        const clamped = clampPanOffset(transformRef.current.x, transformRef.current.y, maxX, maxY);
        animateToTransform({ scale: transformRef.current.scale, ...clamped });
      } else {
        resetZoom(true);
      }
      return;
    }

    if (gesture.mode === 'idle' && !gesture.moved) {
      // Tap/click on empty dark area outside the rendered photo closes cleanly on both
      // mobile touch and desktop mouse when unzoomed. Uses exact coordinate hit testing
      // so `setPointerCapture` retargeting and `object-contain` letterboxing never misfire.
      const mediaNode = mediaElRef.current ?? transformLayerRef.current;
      const isOutsideImage =
        mediaNode !== null
          ? (() => {
              const rect = mediaNode.getBoundingClientRect();
              const img = mediaElRef.current;
              return !isPointInsideContainedMedia({
                clientX: event.clientX,
                clientY: event.clientY,
                rectLeft: rect.left,
                rectTop: rect.top,
                rectWidth: rect.width,
                rectHeight: rect.height,
                naturalWidth: img?.naturalWidth || current?.width,
                naturalHeight: img?.naturalHeight || current?.height,
              });
            })()
          : event.target === event.currentTarget;

      if (isOutsideImage && transformRef.current.scale <= 1.02) {
        if (chromeTapTimerRef.current !== null) {
          window.clearTimeout(chromeTapTimerRef.current);
          chromeTapTimerRef.current = null;
        }
        lastTapRef.current = null;
        onCloseRef.current();
        return;
      }

      if (event.pointerType === 'mouse') {
        if (!isVideo) {
          triggerFocalToggle(event.clientX, event.clientY, LIGHTBOX_DESKTOP_ZOOM_SCALE);
        }
        return;
      }

      // Touch tap: detect double-tap for iOS Photos focal zoom, else toggle chrome.
      const now = performance.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        now - prev.t <= DOUBLE_TAP_WINDOW_MS &&
        Math.hypot(event.clientX - prev.x, event.clientY - prev.y) <= DOUBLE_TAP_MAX_DIST_PX
      ) {
        lastTapRef.current = null;
        if (chromeTapTimerRef.current !== null) {
          window.clearTimeout(chromeTapTimerRef.current);
          chromeTapTimerRef.current = null;
        }
        triggerFocalToggle(event.clientX, event.clientY, LIGHTBOX_DOUBLE_TAP_SCALE);
        return;
      }

      lastTapRef.current = { t: now, x: event.clientX, y: event.clientY };
      if (chromeTapTimerRef.current !== null) window.clearTimeout(chromeTapTimerRef.current);
      chromeTapTimerRef.current = window.setTimeout(() => {
        chromeTapTimerRef.current = null;
        setChromeVisible((visible) => !visible);
      }, DOUBLE_TAP_WINDOW_MS);
      return;
    }

    if (gesture.mode === 'pan') {
      const box = measureContentBox();
      const { maxX, maxY } = computeMaxPanOffset({ ...box, scale: transformRef.current.scale });
      const clamped = clampPanOffset(transformRef.current.x, transformRef.current.y, maxX, maxY);
      animateToTransform(
        { scale: transformRef.current.scale, ...clamped },
        false,
        {
          x: computeAxisVelocity(gesture.samplesX) * 1000,
          y: computeAxisVelocity(gesture.samplesY) * 1000,
        },
      );
      return;
    }

    if (gesture.mode === 'swipe') {
      const dx = event.clientX - gesture.startX;
      const vx = computeAxisVelocity(gesture.samplesX);
      const vw = stageRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 390);
      const step = shouldAdvanceSlide({
        offsetX: dx,
        velocityX: vx,
        viewportWidth: vw,
        currentIndex: safeIndex,
        totalSlides: total,
      });

      if (step !== 0 && onIndexChangeRef.current) {
        setSlideDirection(step);
        const reduced = prefersReducedMotion();
        if (reduced) {
          onIndexChangeRef.current(safeIndex + step);
          resetZoom(false);
        } else {
          stopActiveSprings();
          applyLayerTransform(
            { scale: 1, x: -step * Math.min(vw * 0.28, 120), y: 0 },
            { transition: `transform 150ms ${LIGHTBOX_EASE_OUT}`, backdropOpacity: 1 },
          );
          settleTimerRef.current = window.setTimeout(() => {
            settleTimerRef.current = null;
            onIndexChangeRef.current?.(safeIndex + step);
            resetZoom(false);
          }, 110);
        }
        return;
      }

      resetZoom(true, { x: vx * 1000 });
      return;
    }

    if (gesture.mode === 'dismiss') {
      const dy = event.clientY - gesture.startY;
      const vy = computeAxisVelocity(gesture.samplesY);
      const vh = stageRef.current?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
      if (shouldDismissLightbox({ offsetY: dy, velocityY: vy, viewportHeight: vh })) {
        performDismissClose(dy >= 0 ? 1 : -1);
      } else {
        resetZoom(true, { y: vy * 1000 });
      }
    }
  };

  if (!mounted || !rendered || !current) return null;

  const isZoomed = zoomPercent > 102;
  const displayLabel = current.caption ?? title ?? current.alt;

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      tabIndex={-1}
      className="fixed inset-0 z-[58] flex flex-col focus:outline-none select-none"
    >
      {/* Decoupled backdrop synced 1:1 with vertical drag-to-dismiss */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        data-state={dataState}
        className="media-lightbox-backdrop absolute inset-0 backdrop-blur-md"
      />

      {/* Screen reader polite announcement */}
      <p aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </p>

      {/* Main layout: media column + optional responsive aside (e.g. review context) */}
      <div
        className={cx(
          'relative z-10 flex min-h-0 flex-1 flex-col',
          Boolean(aside) && 'lg:flex-row',
        )}
      >
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Top bar */}
          <header
            className={cx(
              'relative z-20 flex items-center justify-between gap-3 px-4 pt-[max(env(safe-area-inset-top,0px),0.75rem)] pb-2 transition-opacity duration-200 motion-reduce:transition-none',
              chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {hasMultiple ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/14 px-3 py-1 font-label-sm text-[11px] font-semibold tabular-nums text-white backdrop-blur-md">
                  <MotionCount value={safeIndex + 1} />
                  <span>/</span>
                  <span>{total}</span>
                </span>
              ) : null}
              {displayLabel ? (
                <span className="truncate text-body-sm font-medium text-white/85">
                  {displayLabel}
                </span>
              ) : null}
            </div>

            <button
              ref={closeBtnRef}
              type="button"
              aria-label="Close media viewer"
              onClick={() => onCloseRef.current()}
              className="grid size-11 shrink-0 cursor-pointer select-none place-items-center rounded-full bg-white/14 text-white backdrop-blur-md press-icon hover:bg-white/24 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <CloseIcon size={20} />
            </button>
          </header>

          {/* Interactive gesture & zoom stage (`touch-action: none` strictly scoped here) */}
          <div
            ref={stageRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={(e) => handleStagePointerEnd(e, false)}
            onPointerCancel={(e) => handleStagePointerEnd(e, true)}
            className={cx(
              'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 py-2 sm:px-8 touch-none',
              !isVideo && (isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'),
            )}
          >
            <div
              ref={transformLayerRef}
              data-zoomed="false"
              className="relative flex max-h-full max-w-full items-center justify-center origin-center will-change-transform"
            >
              <AnimatePresence initial={false} mode="popLayout" custom={slideDirection}>
                <m.div
                  key={current.id}
                  custom={slideDirection}
                  initial={
                    slideDirection === 0
                      ? { opacity: 0 }
                      : { opacity: 0, x: slideDirection * 32 }
                  }
                  animate={{ opacity: 1, x: 0 }}
                  exit={
                    slideDirection === 0
                      ? { opacity: 0 }
                      : { opacity: 0, x: -slideDirection * 24 }
                  }
                  transition={{ duration: 0.22, ease: MAEVELLE_EASE }}
                  className="flex max-h-full max-w-full items-center justify-center"
                >
                  {isVideo ? (
                    <video
                      src={current.src}
                      poster={current.posterSrc ?? current.thumbnailSrc}
                      controls
                      playsInline
                      preload="metadata"
                      className="max-h-[76dvh] max-w-full rounded-xl bg-black shadow-modal"
                    />
                  ) : (
                    <StorefrontImage
                      imgRef={mediaElRef}
                      src={current.src}
                      alt={current.alt}
                      priority
                      draggable={false}
                      width={current.width}
                      height={current.height}
                      className="max-h-[78dvh] max-w-full rounded-lg object-contain shadow-modal select-none pointer-events-none"
                      fallback={
                        <div className="flex h-64 w-72 flex-col items-center justify-center rounded-2xl bg-inverse-surface/70 p-6 text-center text-inverse-on-surface">
                          <span className="font-serif text-4xl font-semibold text-primary-fixed">M</span>
                          <p className="mt-2 text-body-sm font-medium">{current.alt || 'Image unavailable'}</p>
                        </div>
                      }
                    />
                  )}
                </m.div>
              </AnimatePresence>
            </div>

            {/* Restrained desktop Prev/Next medallions */}
            {hasMultiple ? (
              <>
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigateBy(-1);
                  }}
                  className={cx(
                    'absolute left-3 sm:left-5 top-1/2 z-20 -translate-y-1/2 hidden sm:grid size-11 cursor-pointer select-none place-items-center rounded-full bg-surface-bright/90 text-on-surface shadow-floating backdrop-blur-md press-icon hover:bg-surface-bright hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-opacity duration-200',
                    chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  <ChevronLeftIcon size={20} />
                </button>
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigateBy(1);
                  }}
                  className={cx(
                    'absolute right-3 sm:right-5 top-1/2 z-20 -translate-y-1/2 hidden sm:grid size-11 cursor-pointer select-none place-items-center rounded-full bg-surface-bright/90 text-on-surface shadow-floating backdrop-blur-md press-icon hover:bg-surface-bright hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-opacity duration-200',
                    chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0',
                  )}
                >
                  <ChevronRightIcon size={20} />
                </button>
              </>
            ) : null}
          </div>

          {/* Bottom chrome: zoom controls, optional action slot, thumbnail rail */}
          <footer
            className={cx(
              'relative z-20 flex flex-col items-center gap-2.5 px-4 pt-1 pb-[max(env(safe-area-inset-bottom,0px),0.75rem)] transition-opacity duration-200 motion-reduce:transition-none',
              chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              {showZoomControls && !isVideo ? (
                <div
                  role="group"
                  aria-label="Zoom controls"
                  className="inline-flex items-center gap-0.5 rounded-full bg-white/12 p-1 text-white backdrop-blur-md"
                >
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoomPercent <= 100}
                    onClick={() => stepZoom('out')}
                    className="grid size-9 cursor-pointer select-none place-items-center rounded-full press-icon hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <ZoomOutIcon size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={isZoomed ? `Reset zoom from ${zoomPercent}%` : 'Zoom level 100%'}
                    onClick={() => stepZoom(isZoomed ? 'reset' : 'in')}
                    className="inline-flex h-9 min-w-[3.75rem] cursor-pointer select-none items-center justify-center gap-1 rounded-full px-2 font-mono text-[11px] font-semibold tabular-nums hover:bg-white/15 press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <span>{zoomPercent}%</span>
                    {isZoomed ? <RotateCcwIcon size={11} /> : null}
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoomPercent >= LIGHTBOX_MAX_SCALE * 100}
                    onClick={() => stepZoom('in')}
                    className="grid size-9 cursor-pointer select-none place-items-center rounded-full press-icon hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <ZoomInIcon size={16} />
                  </button>
                </div>
              ) : null}

              {footerActions}
            </div>

            {showThumbnails && hasMultiple ? (
              <LayoutGroup id={`${lightboxId}-thumbs`}>
                <m.div
                  layoutScroll
                  role="tablist"
                  aria-label="Gallery frames"
                  className="flex max-w-full items-center gap-2 overflow-x-auto no-scrollbar px-1 py-1"
                >
                  {items.map((item, idx) => {
                    const active = idx === safeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={`View item ${idx + 1} of ${total}`}
                        onClick={() => {
                          if (idx === safeIndex) return;
                          const dir: -1 | 1 = idx > safeIndex ? 1 : -1;
                          setSlideDirection(dir);
                          resetZoom(false);
                          onIndexChangeRef.current?.(idx);
                        }}
                        className={cx(
                          'relative size-12 shrink-0 cursor-pointer rounded-lg bg-white/10 press-chip transition-opacity duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                          active ? 'opacity-100' : 'opacity-55 hover:opacity-90',
                        )}
                      >
                        {active ? (
                          <MotionIndicator
                            layoutId="lightbox-thumb-ring"
                            className="z-10 rounded-lg ring-2 ring-white ring-offset-1 ring-offset-black/40"
                          />
                        ) : null}
                        <span className="block size-full overflow-hidden rounded-lg">
                          <img
                            src={item.thumbnailSrc ?? item.posterSrc ?? item.src}
                            alt=""
                            width={48}
                            height={48}
                            decoding="async"
                            className="size-full object-cover"
                          />
                        </span>
                      </button>
                    );
                  })}
                </m.div>
              </LayoutGroup>
            ) : null}
          </footer>
        </div>

        {/* Optional responsive aside panel (e.g. review metadata & narrative) */}
        {aside ? (
          <aside
            className={cx(
              'relative z-20 max-h-[34dvh] shrink-0 overflow-y-auto overscroll-contain border-t border-white/10 bg-surface-bright text-on-surface transition-opacity duration-200 motion-reduce:transition-none lg:max-h-none lg:w-84 lg:border-t-0 lg:border-l lg:border-border-subtle',
              chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0 lg:opacity-100 lg:pointer-events-auto',
            )}
          >
            {aside}
          </aside>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
