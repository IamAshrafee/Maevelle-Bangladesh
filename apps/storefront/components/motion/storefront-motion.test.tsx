import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AnimatedListRow,
  LayoutGroup,
  MAEVELLE_EASE,
  MAEVELLE_EXIT_EASE,
  MAEVELLE_INDICATOR_SPRING,
  MAEVELLE_LIGHTBOX_SPRING,
  MAEVELLE_SPRING,
  MotionChevron,
  MotionCollapse,
  MotionCount,
  MotionIndicator,
  StorefrontMotionProvider,
} from './storefront-motion';
import { SpatialTransitionsSpecimen } from './spatial-transitions-specimen';

const storefrontRoot = path.resolve(import.meta.dirname, '..', '..');

function collectSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      files.push(full);
    }
  }
  return files;
}

describe('Storefront Motion architecture & primitives', () => {
  it('loads domMax asynchronously in strict mode with reducedMotion="user"', () => {
    const providerSrc = fs.readFileSync(
      path.join(import.meta.dirname, 'storefront-motion.tsx'),
      'utf8',
    );
    const featuresSrc = fs.readFileSync(
      path.join(import.meta.dirname, 'motion-features.ts'),
      'utf8',
    );

    expect(featuresSrc).toContain("export { domMax } from 'motion/react'");
    expect(providerSrc).toContain("import('./motion-features')");
    expect(providerSrc).toContain('<LazyMotion features={loadMotionFeatures} strict>');
    expect(providerSrc).toContain('reducedMotion="user"');
    expect(providerSrc).toContain("transitionEnd: { overflow: 'visible' }");
    expect(providerSrc).toContain('<MotionAnimatePresence initial={false}>');
    expect(providerSrc).not.toMatch(/export\s*\{[^}]*\bmotion\b/);
  });

  it('never imports the unoptimized motion object or framer-motion directly in storefront source', () => {
    const files = collectSourceFiles(storefrontRoot);
    const violations: string[] = [];

    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      if (/from\s+['"]framer-motion['"]/.test(src)) {
        violations.push(`${path.relative(storefrontRoot, file)}: imports framer-motion directly`);
      }
      if (/import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s+['"]motion\/react['"]/.test(src)) {
        violations.push(`${path.relative(storefrontRoot, file)}: imports unoptimized motion object`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps spring and easing curves calm and critically damped', () => {
    expect(MAEVELLE_EASE).toEqual([0.22, 1, 0.36, 1]);
    expect(MAEVELLE_EXIT_EASE).toEqual([0.4, 0, 1, 1]);
    expect(MAEVELLE_SPRING.type).toBe('spring');
    expect(MAEVELLE_INDICATOR_SPRING.type).toBe('spring');
    expect(MAEVELLE_LIGHTBOX_SPRING.type).toBe('spring');
    // Critically damped / near-critical damping ratio check
    const springRatio =
      MAEVELLE_SPRING.damping / (2 * Math.sqrt(MAEVELLE_SPRING.stiffness * MAEVELLE_SPRING.mass));
    expect(springRatio).toBeGreaterThanOrEqual(0.85);
    const lightboxSpringRatio =
      MAEVELLE_LIGHTBOX_SPRING.damping /
      (2 * Math.sqrt(MAEVELLE_LIGHTBOX_SPRING.stiffness * MAEVELLE_LIGHTBOX_SPRING.mass));
    expect(lightboxSpringRatio).toBeGreaterThanOrEqual(0.85);
  });

  it('renders MotionCollapse content visibly on SSR when open and omits when closed', () => {
    const openHtml = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <MotionCollapse id="panel" open>
          <p>Care instructions</p>
        </MotionCollapse>
      </StorefrontMotionProvider>,
    );
    const closedHtml = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <MotionCollapse id="panel" open={false}>
          <p>Care instructions</p>
        </MotionCollapse>
      </StorefrontMotionProvider>,
    );

    expect(openHtml).toContain('Care instructions');
    expect(openHtml).toContain('id="panel"');
    expect(closedHtml).not.toContain('Care instructions');
  });

  it('renders MotionIndicator as non-interactive aria-hidden background layer', () => {
    const html = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <LayoutGroup id="test-group">
          <MotionIndicator layoutId="active-pill" className="rounded-full bg-primary" />
        </LayoutGroup>
      </StorefrontMotionProvider>,
    );

    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('pointer-events-none');
    expect(html).toContain('rounded-full bg-primary');
  });

  it('renders MotionCount, MotionChevron, and semantic AnimatedListRow safely on SSR', () => {
    const html = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <MotionCount value={7} />
        <MotionChevron open>
          <span>v</span>
        </MotionChevron>
        <ul>
          <AnimatedListRow as="li">
            <span>Coupon line</span>
          </AnimatedListRow>
        </ul>
      </StorefrontMotionProvider>,
    );

    expect(html).toContain('>7<');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('<li');
    expect(html).toContain('Coupon line');
  });

  it('renders the design-system SpatialTransitionsSpecimen cleanly on SSR', () => {
    const html = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <SpatialTransitionsSpecimen />
      </StorefrontMotionProvider>,
    );

    expect(html).toContain('Spatial Transitions');
    expect(html).toContain('Gliding Tab Indicator');
    expect(html).toContain('MotionCollapse Disclosure');
    expect(html).toContain('Counter &amp; Chip Reflow');
  });
});
