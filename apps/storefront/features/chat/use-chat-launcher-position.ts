'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

type Position = { x: number; y: number };
const STORAGE_KEY = 'maevelle-chat-position';
const HOLD_MS = 350;
const MARGIN = 8;

function clampPosition(position: Position, element: HTMLElement): Position {
  return {
    x: Math.max(MARGIN, Math.min(position.x, window.innerWidth - element.offsetWidth - MARGIN)),
    y: Math.max(MARGIN, Math.min(position.y, window.innerHeight - element.offsetHeight - MARGIN)),
  };
}

export function useChatLauncherPosition() {
  const [position, setPosition] = useState<Position | null>(null);
  const [dragging, setDragging] = useState(false);
  const elementRef = useRef<HTMLButtonElement | null>(null);
  const gesture = useRef<{
    id: number;
    startX: number;
    startY: number;
    origin: Position;
    active: boolean;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const suppressClick = useRef(false);

  const save = useCallback((value: Position) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      /* Storage is optional. */
    }
  }, []);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Position | null;
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y))
        setPosition(clampPosition(saved, element));
    } catch {
      /* Ignore unavailable or invalid storage. */
    }
    const resize = () =>
      setPosition((current) => (current ? clampPosition(current, element) : null));
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      if (gesture.current) clearTimeout(gesture.current.timer);
    };
  }, []);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    const rect = event.currentTarget.getBoundingClientRect();
    const current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: { x: rect.left, y: rect.top },
      active: false,
      timer: 0 as unknown as ReturnType<typeof setTimeout>,
    };
    current.timer = setTimeout(() => {
      current.active = true;
      suppressClick.current = true;
      setDragging(true);
    }, HOLD_MS);
    gesture.current = current;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.active && Math.hypot(dx, dy) > 10) {
      clearTimeout(current.timer);
      gesture.current = null;
      suppressClick.current = true;
      return;
    }
    if (current.active)
      setPosition(
        clampPosition({ x: current.origin.x + dx, y: current.origin.y + dy }, event.currentTarget),
      );
  }

  function finishPointer(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    clearTimeout(current.timer);
    if (current.active && event.type !== 'pointercancel') {
      const next = clampPosition(
        {
          x: current.origin.x + event.clientX - current.startX,
          y: current.origin.y + event.clientY - current.startY,
        },
        event.currentTarget,
      );
      setPosition(next);
      save(next);
    }
    gesture.current = null;
    setDragging(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Enter' || event.key === ' ') suppressClick.current = false;
    const directions: Record<string, Position> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const next = clampPosition(
      { x: rect.left + direction.x * 32, y: rect.top + direction.y * 32 },
      event.currentTarget,
    );
    setPosition(next);
    save(next);
  }

  return {
    elementRef,
    position,
    dragging,
    suppressClick,
    onPointerDown,
    onPointerMove,
    finishPointer,
    onKeyDown,
  };
}
