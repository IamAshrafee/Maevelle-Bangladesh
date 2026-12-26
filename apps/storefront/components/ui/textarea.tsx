'use client';

import {
  type ComponentPropsWithRef,
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
} from 'react';

import { cx } from '@/components/ui/classnames';
import {
  formControlClassName,
  formControlErrorClassName,
  formControlValidClassName,
} from '@/components/ui/form-control-styles';

export type TextareaProps = ComponentPropsWithRef<'textarea'> & {
  autoGrow?: boolean | undefined;
  hasError?: boolean | undefined;
  isValid?: boolean | undefined;
  maxCharacters?: number | undefined;
  maxRows?: number | undefined;
  showCharacterCount?: boolean | undefined;
  sizeVariant?: 'default' | 'compact' | undefined;
};

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    autoGrow = false,
    className,
    disabled,
    hasError,
    id: providedId,
    isValid = false,
    maxCharacters,
    maxLength,
    maxRows = 10,
    onChange,
    showCharacterCount = false,
    sizeVariant = 'default',
    value,
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const counterId = `${id}-counter`;
  const innerRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => innerRef.current as HTMLTextAreaElement);

  const effectiveMax = maxCharacters ?? maxLength;
  const currentLength = value !== undefined && value !== null ? String(value).length : 0;
  const showCounter = showCharacterCount || effectiveMax !== undefined;
  const isNearLimit = effectiveMax !== undefined && currentLength >= effectiveMax * 0.9;
  const isAtLimit = effectiveMax !== undefined && currentLength >= effectiveMax;
  const describedBy = [props['aria-describedby'], showCounter ? counterId : undefined]
    .filter(Boolean)
    .join(' ');

  const resize = () => {
    const el = innerRef.current;
    if (!autoGrow || !el) return;
    el.style.height = 'auto';
    const computed = window.getComputedStyle(el);
    const lineHeight = Number.parseFloat(computed.lineHeight) || 22;
    const padding =
      (Number.parseFloat(computed.paddingTop) || 0) +
      (Number.parseFloat(computed.paddingBottom) || 0);
    const maxHeight = lineHeight * maxRows + padding;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  };

  useEffect(() => {
    if (autoGrow) resize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoGrow, value, maxRows]);

  return (
    <div className="w-full space-y-1">
      <textarea
        {...props}
        aria-describedby={describedBy || undefined}
        aria-invalid={hasError ? true : props['aria-invalid']}
        className={cx(
          formControlClassName,
          sizeVariant === 'compact'
            ? 'min-h-[4.75rem] px-3.5 py-2.5 leading-relaxed'
            : 'min-h-24 px-3.5 py-3 leading-relaxed sm:min-h-28',
          autoGrow ? 'resize-none overflow-hidden' : 'resize-y',
          hasError && formControlErrorClassName,
          isValid && !hasError && formControlValidClassName,
          className,
        )}
        disabled={disabled}
        id={id}
        maxLength={effectiveMax}
        onChange={(event) => {
          if (autoGrow) resize();
          onChange?.(event);
        }}
        ref={innerRef}
        value={value}
      />
      {showCounter ? (
        <div
          className={cx(
            'flex justify-end pr-1 text-[11px] tabular-nums transition-colors duration-150',
            isAtLimit
              ? 'font-medium text-error'
              : isNearLimit
                ? 'text-warning'
                : 'text-on-surface-variant/70',
          )}
          id={counterId}
        >
          <span>{currentLength}</span>
          {effectiveMax !== undefined ? <span>/{effectiveMax}</span> : null}
        </div>
      ) : null}
    </div>
  );
});
