'use client';

import { type ReactNode, useId, useState } from 'react';

import { MotionChevron, MotionCollapse } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { ChevronDownIcon } from '@/components/ui/icons';

export type DisclosureProps = {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  defaultOpen?: boolean;
  disabled?: boolean | undefined;
  headerClassName?: string | undefined;
  icon?: ReactNode | undefined;
  id?: string | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  open?: boolean | undefined;
  subtitle?: ReactNode | undefined;
  title: ReactNode;
  /** Visual framing: `'card'` (soft rounded border), `'subtle'` (tinted), or `'plain'` (bottom hairline). */
  variant?: 'card' | 'subtle' | 'plain';
};

export function Disclosure({
  children,
  className,
  contentClassName,
  defaultOpen = false,
  disabled = false,
  headerClassName,
  icon,
  id: providedId,
  onOpenChange,
  open: controlledOpen,
  subtitle,
  title,
  variant = 'card',
}: DisclosureProps) {
  const generatedId = useId();
  const baseId = providedId ?? generatedId;
  const panelId = `${baseId}-panel`;
  const triggerId = `${baseId}-trigger`;

  const isControlled = controlledOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const toggle = () => {
    if (disabled) return;
    const next = !isOpen;
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div
      className={cx(
        'min-w-0',
        variant === 'card' &&
          'rounded-2xl border border-border-subtle bg-surface-container-lowest',
        variant === 'subtle' &&
          'rounded-2xl border border-border-subtle bg-surface-container-low/45',
        variant === 'plain' && 'border-b border-border-subtle',
        className,
      )}
    >
      <button
        aria-controls={panelId}
        aria-expanded={isOpen}
        className={cx(
          'flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 text-left transition-colors duration-150 press-row',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          'disabled:cursor-not-allowed disabled:opacity-55',
          variant === 'plain' ? 'py-3.5' : 'rounded-2xl px-4 py-3',
          headerClassName,
        )}
        disabled={disabled}
        id={triggerId}
        onClick={toggle}
        type="button"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {icon ? (
            <span aria-hidden="true" className="shrink-0 text-primary">
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <span className="block text-body-sm font-semibold text-on-surface">{title}</span>
            {subtitle ? (
              <span className="mt-0.5 block text-caption text-on-surface-variant">{subtitle}</span>
            ) : null}
          </div>
        </div>
        <MotionChevron className="shrink-0 text-on-surface-variant" open={isOpen}>
          <ChevronDownIcon size={16} />
        </MotionChevron>
      </button>

      <MotionCollapse
        aria-labelledby={triggerId}
        id={panelId}
        innerClassName={cx(
          variant === 'plain'
            ? 'pb-4 text-body-sm leading-relaxed text-on-surface-variant'
            : 'border-t border-border-subtle px-4 pt-3.5 pb-4 text-body-sm leading-relaxed text-on-surface-variant',
          contentClassName,
        )}
        open={isOpen}
      >
        {children}
      </MotionCollapse>
    </div>
  );
}

export type AccordionItem = {
  readonly content: ReactNode;
  readonly disabled?: boolean;
  readonly icon?: ReactNode;
  readonly id: string;
  readonly subtitle?: ReactNode;
  readonly title: ReactNode;
};

export type AccordionProps = {
  allowMultiple?: boolean;
  className?: string;
  defaultOpenIds?: readonly string[];
  items: readonly AccordionItem[];
  variant?: 'card' | 'subtle' | 'plain';
};

export function Accordion({
  allowMultiple = false,
  className,
  defaultOpenIds = [],
  items,
  variant = 'plain',
}: AccordionProps) {
  const [openIds, setOpenIds] = useState<string[]>(() => [...defaultOpenIds]);

  const handleToggle = (id: string, nextOpen: boolean) => {
    setOpenIds((prev) => {
      if (allowMultiple) {
        return nextOpen ? [...new Set([...prev, id])] : prev.filter((item) => item !== id);
      }
      return nextOpen ? [id] : [];
    });
  };

  return (
    <div
      className={cx(
        variant === 'plain' ? 'border-t border-border-subtle' : 'space-y-2.5',
        className,
      )}
    >
      {items.map((item) => (
        <Disclosure
          disabled={item.disabled}
          icon={item.icon}
          id={`accordion-${item.id}`}
          key={item.id}
          onOpenChange={(nextOpen) => handleToggle(item.id, nextOpen)}
          open={openIds.includes(item.id)}
          subtitle={item.subtitle}
          title={item.title}
          variant={variant}
        >
          {item.content}
        </Disclosure>
      ))}
    </div>
  );
}
