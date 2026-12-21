'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CartView } from '../types';
import { Button } from '@/components/ui/button';
import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { formatMoney, wholeQuantity } from '@/lib/format/money';
import { cartStore } from '../browser-runtime';
import { loadCartReplacementConfigurations } from '../configurations';

export function CartVariantEditor({
  cart,
  line,
  busy,
  hasCartIssue = false,
  onReviewIssue,
}: {
  cart: CartView;
  line: CartView['lines'][number];
  busy: boolean;
  hasCartIssue?: boolean;
  onReviewIssue?: () => void;
}) {
  const inputId = useId();
  const form = useRef<HTMLFormElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const restoreFocus = useRef(false);
  const focusOnOpen = useRef(false);
  const [options, setOptions] = useState<
    Awaited<ReturnType<typeof loadCartReplacementConfigurations>>
  >([]);
  const [phase, setPhase] = useState<'closed' | 'loading' | 'ready' | 'error'>('closed');
  const [target, setTarget] = useState('');
  const [replacementQuantity, setReplacementQuantity] = useState(() =>
    wholeQuantity(line.quantity),
  );
  const [selectionChanged, setSelectionChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [observedVersion, setObservedVersion] = useState(cart.version);
  const selected = options.find((option) => option.id === target);
  const quantity = wholeQuantity(line.quantity);
  const existingQuantity = targetQuantity(target);
  const maxQuantity = Math.max(0, (selected?.cartQuantityLimit ?? 99) - existingQuantity);
  const combined = replacementQuantity + existingQuantity;
  const stale = observedVersion !== cart.version;

  function targetQuantity(variantId: string) {
    const existing = cart.lines.find((item) => item.variantId === variantId && item.id !== line.id);
    return existing ? wholeQuantity(existing.quantity) : 0;
  }

  useEffect(() => {
    if (phase === 'loading' && focusOnOpen.current) {
      focusOnOpen.current = false;
      closeButton.current?.focus();
    }
    if (phase === 'closed' && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [phase]);

  function close() {
    request.current++;
    restoreFocus.current = Boolean(form.current?.contains(document.activeElement));
    setPhase('closed');
  }

  async function open() {
    const ticket = ++request.current;
    focusOnOpen.current = phase === 'closed';
    setPhase('loading');
    setTarget('');
    setSelectionChanged(false);
    setSaveFailed(false);
    setObservedVersion(cart.version);
    try {
      const current = await loadCartReplacementConfigurations(line.productHandle, cart.currency);
      if (ticket !== request.current) return;
      setOptions(current.filter((option) => option.id !== line.variantId));
      setPhase('ready');
    } catch {
      if (ticket === request.current) setPhase('error');
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !selected ||
      saving ||
      busy ||
      stale ||
      selectionChanged ||
      replacementQuantity > maxQuantity
    )
      return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await cartStore.replaceVariant(line.id, selected.id, String(replacementQuantity), {
        ownerContext: cart.ownerContext,
        version: observedVersion,
      });
      close();
    } catch (error) {
      setSaveFailed(true);
      if (
        error instanceof StorefrontClientApiError &&
        ['UNAVAILABLE', 'UNPRICED', 'INVALID_CONFIGURATION'].includes(error.code)
      )
        setSelectionChanged(true);
    } finally {
      setSaving(false);
    }
  }

  if (phase === 'closed')
    return (
      <Button ref={trigger} variant="ghost" disabled={busy} onClick={() => void open()}>
        Change selection
      </Button>
    );

  return (
    <form
      ref={form}
      className="space-y-3 rounded-xl bg-surface-container-low p-3"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
      aria-busy={phase === 'loading' || saving}
    >
      {phase === 'loading' && <p role="status">Loading current selections…</p>}
      {phase === 'error' && (
        <p role="status">Selections could not be loaded. Try again or remove this item.</p>
      )}
      {phase === 'ready' && !options.length && (
        <p role="status">
          No other current selection is listed. You can remove this item from your bag.
        </p>
      )}
      {phase === 'ready' && options.length > 0 && (
        <>
          <p role="status" className="sr-only">
            Selections loaded. Choose a new selection.
          </p>
          <label className="block font-semibold" htmlFor={inputId}>
            Choose a new selection
          </label>
          <select
            id={inputId}
            name="variant"
            className="min-h-12 w-full rounded-lg border border-border bg-surface-container-lowest px-3"
            value={target}
            onChange={(event) => {
              const variantId = event.target.value;
              const choice = options.find((option) => option.id === variantId);
              const limit = (choice?.cartQuantityLimit ?? 99) - targetQuantity(variantId);
              setTarget(variantId);
              setReplacementQuantity(Math.max(1, Math.min(quantity, limit)));
            }}
            disabled={busy || saving || stale}
            required
          >
            <option value="">Choose an option</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} · {formatMoney(option.unitPrice, cart.currency)}
              </option>
            ))}
          </select>
          {selected && maxQuantity > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-semibold">Replacement quantity</p>
              <QuantityStepper
                label="Replacement quantity"
                size="touch"
                value={replacementQuantity}
                max={maxQuantity}
                disabled={busy || saving || stale || selectionChanged}
                onChange={setReplacementQuantity}
              />
              <p role="status" className="text-sm text-on-surface-variant">
                {existingQuantity > 0
                  ? `Matching items will combine into one line of ${combined}.`
                  : `Your new selection will have ${replacementQuantity}.`}{' '}
                Current price and stock are checked when you save.
              </p>
            </div>
          )}
          {selected && maxQuantity === 0 && (
            <p role="status" className="text-sm text-on-surface-variant">
              Your bag already has the maximum available quantity of this selection. Choose another
              option or reduce the matching line first.
            </p>
          )}
        </>
      )}
      {stale && <p role="status">Your bag changed. Check the current selections before saving.</p>}
      {selectionChanged && (
        <p role="status">
          This selection changed. Check the latest price and availability before saving.
        </p>
      )}
      {saveFailed && hasCartIssue && onReviewIssue && (
        <p role="status" className="text-sm text-on-surface-variant">
          This selection change could not be confirmed.{' '}
          <button
            type="button"
            className="min-h-11 font-semibold text-primary underline underline-offset-4"
            onClick={onReviewIssue}
          >
            Review bag message
          </button>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {phase === 'ready' && options.length > 0 && (
          <Button
            type="submit"
            disabled={
              !selected || busy || stale || selectionChanged || replacementQuantity > maxQuantity
            }
            loading={saving}
          >
            Save selection
          </Button>
        )}
        {(stale || selectionChanged || phase === 'error') && (
          <Button variant="outline" disabled={busy || saving} onClick={() => void open()}>
            Check selections
          </Button>
        )}
        <Button ref={closeButton} variant="ghost" disabled={saving} onClick={close}>
          Close editor
        </Button>
      </div>
    </form>
  );
}
