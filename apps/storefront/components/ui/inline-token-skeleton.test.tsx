import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Breadcrumb } from './breadcrumb';
import { InlineTokenSkeleton, NumericValueSlot } from './inline-token-skeleton';

describe('InlineTokenSkeleton & NumericValueSlot', () => {
  it('renders an inline span matched to inherited line-height with ch-based width', () => {
    const html = renderToStaticMarkup(
      <p className="text-body-sm">
        <InlineTokenSkeleton preset="count-phrase" srLabel="Loading count" /> in bag
      </p>,
    );

    expect(html).toContain('<span aria-hidden="true" data-inline-token-skeleton="count-phrase"');
    expect(html).toContain('h-[0.88em]');
    expect(html).toContain('w-[9ch]');
    expect(html).toContain('motion-reduce:animate-none');
    expect(html).toContain('Loading count');
    expect(html).toContain(' in bag');
  });

  it('enforces tabular-nums and stable minimum width on NumericValueSlot', () => {
    const html = renderToStaticMarkup(
      <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="Loading total" />,
    );

    expect(html).toContain('tabular-nums');
    expect(html).toContain('min-w-[8ch]');
    expect(html).toContain('data-inline-token-skeleton="price"');
  });
});

describe('Breadcrumb single-line zero-jump lock', () => {
  it('renders flex-nowrap single-line chrome with static root and inline loading token', () => {
    const html = renderToStaticMarkup(
      <Breadcrumb
        items={[
          { label: 'Categories', href: '/categories' },
          { label: 'Loading product', loading: true, current: true },
        ]}
      />,
    );

    expect(html).toContain('flex-nowrap');
    expect(html).toContain('whitespace-nowrap');
    expect(html).toContain('min-h-[1.25rem]');
    expect(html).toContain('Categories');
    expect(html).toContain('data-inline-token-skeleton="title"');
    expect(html).not.toContain('flex-wrap');
  });

  it('truncates long current product titles without wrapping', () => {
    const html = renderToStaticMarkup(
      <Breadcrumb
        items={[
          { label: 'Categories', href: '/categories' },
          {
            label:
              'Handloom Muslin Jamdani Saree with Intricate Antique Gold Zari Border and Matching Unstitched Blouse Piece',
            current: true,
          },
        ]}
      />,
    );

    expect(html).toContain('min-w-0 truncate');
    expect(html).toContain('flex-nowrap');
  });
});
