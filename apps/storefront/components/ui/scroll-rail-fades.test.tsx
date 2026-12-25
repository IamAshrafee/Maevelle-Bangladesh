import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScrollRailFades } from './scroll-rail-fades';

describe('ScrollRailFades', () => {
  it('renders non-interactive opacity-driven gradient edge fades', () => {
    const html = renderToStaticMarkup(
      <ScrollRailFades overflow={{ left: true, right: false }} tone="surface" />,
    );

    expect(html).toContain('data-scroll-fade="left"');
    expect(html).toContain('data-scroll-fade="right"');
    expect(html).toContain('pointer-events-none');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('opacity-100');
    expect(html).toContain('opacity-0');
    expect(html).toContain('motion-reduce:transition-none');
  });

  it('supports tinted surface-container-low fades for thumbnail rails', () => {
    const html = renderToStaticMarkup(
      <ScrollRailFades overflow={{ left: false, right: true }} tone="surface-container-low" />,
    );

    expect(html).toContain('from-surface-container-low');
    expect(html).toContain('opacity-100');
  });
});
