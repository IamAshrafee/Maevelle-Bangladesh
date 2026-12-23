import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrivacyChoiceNotice } from './privacy-choice-notice';
import { PrivacyPreferencesForm } from './privacy-preferences-form';
import { syntheticPrivacySnapshot } from '@/lib/analytics/testing/privacy-fixture';

describe('Privacy choices UI', () => {
  it('renders compact notice with clear primary hierarchy and customize link', () => {
    const markup = renderToStaticMarkup(
      <PrivacyChoiceNotice
        advertisingAvailable={false}
        onCustomize={vi.fn()}
        onDefer={vi.fn()}
        onSave={vi.fn()}
        pending=""
        surfaceRef={{ current: null }}
      />,
    );

    expect(markup).toContain('Your privacy choices');
    expect(markup).toContain('Essentials only');
    expect(markup).toContain('Allow analytics');
    expect(markup).toContain('Customize preferences');
    expect(markup).not.toContain('Allow all');
  });

  it('renders detailed preferences form with honest advertising status', () => {
    const snapshot = syntheticPrivacySnapshot('DENIED', 'DENIED');
    const markup = renderToStaticMarkup(
      <PrivacyPreferencesForm onSave={vi.fn()} saving={false} snapshot={snapshot} />,
    );

    expect(markup).toContain('Essential features');
    expect(markup).toContain('Always active');
    expect(markup).toContain('Store analytics');
    expect(markup).toContain('Advertising measurement');
    expect(markup).toContain('Not active');
    expect(markup).toContain('Use essentials only');
    expect(markup).toContain('Save choices');
  });
});
