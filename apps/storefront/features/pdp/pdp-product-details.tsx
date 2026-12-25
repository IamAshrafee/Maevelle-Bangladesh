'use client';

import React, { useMemo } from 'react';

export interface PdpProductDetailsProps {
  readonly description?: string | null;
  readonly productDetails?: readonly { group: string; label: string; value: string }[];
  readonly productFaqs?: readonly { question: string; answer: string }[];
  readonly onFittingGuide?: () => void;
  readonly className?: string;
}

export function PdpProductDetails({
  description,
  productDetails = [],
  productFaqs = [],
  onFittingGuide,
  className = '',
}: PdpProductDetailsProps) {
  const groups = useMemo(() => {
    const grouped = new Map<string, { title: string; items: { label: string; value: string }[] }>();
    for (const detail of productDetails) {
      const key = detail.group.trim().toLocaleLowerCase('en');
      const existing = grouped.get(key);
      if (existing) {
        existing.items.push({ label: detail.label, value: detail.value });
      } else {
        grouped.set(key, {
          title: detail.group,
          items: [{ label: detail.label, value: detail.value }],
        });
      }
    }
    return Array.from(grouped.values());
  }, [productDetails]);

  const hasDescription = Boolean(description && description.trim().length > 0);
  const hasGroups = groups.length > 0;
  const hasFaqs = productFaqs.length > 0;

  if (!hasDescription && !hasGroups && !hasFaqs && !onFittingGuide) {
    return null;
  }

  return (
    <section
      aria-label="Product specifications and details"
      className={`flex flex-col gap-9 ${className}`}
    >
      {/* ─── Product Description ─── */}
      {hasDescription && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <p className="m-0 text-label-sm font-semibold uppercase tracking-widest text-primary">
              About The Piece
            </p>
            <h2 className="m-0 font-serif text-[20px] font-semibold tracking-tight text-on-surface sm:text-[22px]">
              Story &amp; Silhouette
            </h2>
          </div>
          <div className="space-y-3 whitespace-pre-line font-normal text-body-md leading-relaxed text-on-surface-variant sm:text-[15px]">
            {description}
          </div>
        </div>
      )}

      {/* ─── Attribute Groups & Key-Value Specifications (Table View, Unboxed) ─── */}
      {hasGroups && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <p className="m-0 text-label-sm font-semibold uppercase tracking-widest text-primary">
              Specifications
            </p>
            <h2 className="m-0 font-serif text-[20px] font-semibold tracking-tight text-on-surface sm:text-[22px]">
              Product Details &amp; Craft
            </h2>
          </div>

          <div className="flex flex-col gap-6">
            {groups.map((group) => (
              <div key={group.title} className="flex flex-col gap-2">
                {groups.length > 1 ||
                group.title.trim().toLocaleLowerCase('en') !== 'key attributes' ? (
                  <h3 className="m-0 flex items-center gap-2 text-body-md font-semibold text-on-surface">
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full bg-primary"
                    />
                    {group.title}
                  </h3>
                ) : null}
                <div className="w-full overflow-x-auto">
                  <table className="w-full border-collapse border-t border-border-subtle text-left">
                    <tbody>
                      {group.items.map((item, itemIndex) => (
                        <tr
                          key={`${item.label}-${itemIndex}`}
                          className="border-b border-border-subtle transition-colors duration-150 hover:bg-surface-container-low/60"
                        >
                          <th
                            scope="row"
                            className="w-5/12 py-2.5 pr-4 text-left align-top font-sans text-caption font-medium uppercase tracking-wider text-foreground-subtle sm:w-1/3 sm:py-3"
                          >
                            {item.label}
                          </th>
                          <td className="w-7/12 py-2.5 align-top font-normal text-body-sm text-on-surface tabular-nums sm:w-2/3 sm:py-3 sm:text-body-md">
                            {item.value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── Sizing Guidance Callout (Unboxed, Border-Divided) ─── */}
      {onFittingGuide && (
        <div className="flex flex-col items-start justify-between gap-3 border-t border-b border-border-subtle py-4 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-0.5">
            <span className="text-body-md font-semibold text-on-surface">
              Need help with sizing?
            </span>
            <span className="text-caption text-on-surface-variant">
              Check this piece&apos;s published measurements and measuring instructions.
            </span>
          </div>
          <button
            type="button"
            onClick={onFittingGuide}
            className="inline-flex min-h-10 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border border-primary px-4 py-1.5 text-label-md font-semibold text-primary press-chip hover:bg-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Size &amp; Fit Guide &rarr;
          </button>
        </div>
      )}

      {/* ─── Frequently Asked Questions (Unboxed) ─── */}
      {hasFaqs && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="m-0 text-label-sm font-semibold uppercase tracking-widest text-primary">
              Common Questions
            </p>
            <h2 className="m-0 font-serif text-[20px] font-semibold tracking-tight text-on-surface sm:text-[22px]">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="flex flex-col divide-y divide-border-subtle border-t border-b border-border-subtle">
            {productFaqs.map((faq, index) => (
              <div
                key={`${faq.question}-${index}`}
                className="flex flex-col gap-1.5 py-3.5 sm:py-4"
              >
                <h3 className="m-0 flex items-start gap-2 text-body-md font-semibold text-on-surface sm:text-[15px]">
                  <span aria-hidden="true" className="mt-0.5 shrink-0 text-body-sm font-bold text-primary">
                    Q.
                  </span>
                  <span>{faq.question}</span>
                </h3>
                <p className="m-0 pl-5 font-normal text-body-sm leading-relaxed text-on-surface-variant sm:text-body-md">
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
