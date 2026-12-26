'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { CheckIcon, CopyIcon } from '@/components/ui/icons';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { copyTextToClipboard } from '@/lib/browser/clipboard';

export type CopyButtonProps = {
  ariaLabel?: string;
  className?: string;
  copiedDurationMs?: number;
  copiedLabel?: ReactNode;
  disabled?: boolean;
  /** Icon-only circular button vs pill/rounded button with text label. */
  iconOnly?: boolean;
  label?: ReactNode;
  onCopied?: () => void;
  onCopyError?: () => void;
  shape?: 'pill' | 'rounded';
  size?: ButtonSize;
  /** Optional toast shown on copy success (disabled by default for calm inline feedback). */
  toastMessage?: string;
  value: string;
  variant?: ButtonVariant;
};

export function CopyButton({
  ariaLabel,
  className,
  copiedDurationMs = 2200,
  copiedLabel = 'Copied',
  disabled = false,
  iconOnly = false,
  label = 'Copy',
  onCopied,
  onCopyError,
  shape = 'pill',
  size = 'sm',
  toastMessage,
  value,
  variant = 'outline',
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (disabled || !value) return;
    const ok = await copyTextToClipboard(value);
    if (!ok) {
      showStorefrontToast({
        message: 'Could not copy automatically. Please copy manually.',
        icon: 'alert',
        tone: 'danger',
      });
      onCopyError?.();
      return;
    }

    setCopied(true);
    if (toastMessage) {
      showStorefrontToast({ message: toastMessage, icon: 'check' });
    }
    onCopied?.();

    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, copiedDurationMs);
  };

  if (iconOnly) {
    return (
      <button
        aria-label={ariaLabel ?? (copied ? 'Copied' : 'Copy to clipboard')}
        className={cx(
          'inline-flex shrink-0 cursor-pointer touch-manipulation select-none items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-150 press-icon',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50',
          size === 'lg' ? 'size-11' : size === 'md' ? 'size-10' : 'size-8 pointer-coarse:size-9',
          copied
            ? 'border-success/35 bg-success-subtle text-success'
            : 'border-border-subtle bg-surface-container-lowest text-on-surface-variant hover:border-border-strong/70 hover:text-primary',
          className,
        )}
        disabled={disabled || !value}
        onClick={() => void handleCopy()}
        title={copied ? 'Copied' : 'Copy'}
        type="button"
      >
        {copied ? (
          <CheckIcon aria-hidden="true" size={size === 'lg' ? 17 : 15} strokeWidth="2.5" />
        ) : (
          <CopyIcon aria-hidden="true" size={size === 'lg' ? 17 : 15} />
        )}
      </button>
    );
  }

  return (
    <Button
      aria-label={ariaLabel}
      className={cx(
        copied && 'border-success/35 bg-success-subtle text-success-foreground hover:bg-success-subtle hover:text-success-foreground',
        className,
      )}
      disabled={disabled || !value}
      onClick={() => void handleCopy()}
      shape={shape}
      size={size}
      variant={copied ? 'outline' : variant}
    >
      {copied ? (
        <CheckIcon aria-hidden="true" className="text-success" size={14} strokeWidth="2.5" />
      ) : (
        <CopyIcon aria-hidden="true" size={14} />
      )}
      <span>{copied ? copiedLabel : label}</span>
    </Button>
  );
}
