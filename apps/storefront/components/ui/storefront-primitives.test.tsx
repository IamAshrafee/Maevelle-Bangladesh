import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { Accordion, Disclosure } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { OtpInput } from '@/components/ui/otp-input';
import { PasswordInput } from '@/components/ui/password-input';
import { PhoneInput } from '@/components/ui/phone-input';
import { ProgressStepper } from '@/components/ui/progress-stepper';
import { PromoCodeInput } from '@/components/ui/promo-code-input';
import { RangeSlider } from '@/components/ui/range-slider';
import { SearchInput } from '@/components/ui/search-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { EmptyState, ErrorState } from '@/components/ui/state-panel';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Textarea } from '@/components/ui/textarea';

describe('storefront reusable primitives', () => {
  it('renders QuantityStepper with spinbutton semantics, icons, and trash-at-min', () => {
    const html = renderToStaticMarkup(
      <QuantityStepper
        allowRemoveAtMin
        label="Silk scarf"
        max={5}
        min={0}
        onChange={vi.fn()}
        stockHint="3 left"
        value={1}
        variant="pill"
      />,
    );
    expect(html).toContain('role="spinbutton"');
    expect(html).toContain('aria-valuenow="1"');
    expect(html).toContain('aria-valuemax="5"');
    expect(html).toContain('aria-label="Remove silk scarf"');
    expect(html).toContain('3 left');
  });

  it('renders QuantityStepper pending and error states cleanly', () => {
    const html = renderToStaticMarkup(
      <QuantityStepper
        error="Only 2 available"
        max={2}
        onChange={vi.fn()}
        pending
        value={2}
        variant="bordered"
      />,
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Only 2 available');
  });

  it('renders PhoneInput with unified +880 prefix, formatted national digits, and carrier badge', () => {
    const html = renderToStaticMarkup(
      <Field id="test-phone" label="Mobile number" required>
        <PhoneInput clearable value="01712345678" />
      </Field>,
    );
    expect(html).toContain('+880');
    expect(html).toContain('value="1712-345678"');
    expect(html).toContain('GP');
    expect(html).not.toContain('value="01712-345678"');
  });

  it('renders PhoneInput error state properly via Field', () => {
    const html = renderToStaticMarkup(
      <Field error="Enter a valid mobile number" id="bad-phone" label="Mobile">
        <PhoneInput value="123" />
      </Field>,
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('Enter a valid mobile number');
  });

  it('renders OtpInput with configured cell count, separator, and verified/error states', () => {
    const idleHtml = renderToStaticMarkup(
      <OtpInput length={6} onResend={vi.fn()} resendCooldownSeconds={42} value="12" />,
    );
    expect(idleHtml).toContain('autoComplete="one-time-code"');
    expect(idleHtml).toContain('Digit 6 of 6');
    expect(idleHtml).toContain('0:42');

    const errorHtml = renderToStaticMarkup(
      <OtpInput error="Incorrect code" length={4} value="1234" />,
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Incorrect code');
    expect(errorHtml).toContain('Clear code');

    const verifiedHtml = renderToStaticMarkup(
      <OtpInput length={4} value="1234" verified verifiedMessage="Verified" />,
    );
    expect(verifiedHtml).toContain('Verified');
  });

  it('renders EmailInput with email keypad defaults and mail icon', () => {
    const html = renderToStaticMarkup(
      <Field id="email-test" label="Email">
        <EmailInput clearable value="amina@maevelle.bd" />
      </Field>,
    );
    expect(html).toContain('type="email"');
    expect(html).toContain('inputMode="email"');
    expect(html).toContain('maxLength="254"');
    expect(html).toContain('aria-label="Clear input"');
  });

  it('renders PasswordInput with strength bar, checklist, and confirm-match hint', () => {
    const html = renderToStaticMarkup(
      <PasswordInput
        onChange={vi.fn()}
        showRequirements
        showStrength
        value="Maevelle2026!Secure"
      />,
    );
    expect(html).toContain('Strong');
    expect(html).toContain('12+ characters');
    expect(html).toContain('aria-label="Show password"');

    const mismatchHtml = renderToStaticMarkup(
      <PasswordInput matchValue="different" onChange={vi.fn()} value="actual" />,
    );
    expect(mismatchHtml).toContain("Passwords don&#x27;t match yet");
  });

  it('renders Button pill shape and visible loadingText', () => {
    const html = renderToStaticMarkup(
      <Button loading loadingText="Saving…" shape="pill">
        Save
      </Button>,
    );
    expect(html).toContain('rounded-full');
    expect(html).toContain('Saving…');
    expect(html).toContain('aria-busy="true"');
  });

  it('renders Input addons and counter, and Textarea auto-grow counter', () => {
    const inputHtml = renderToStaticMarkup(
      <Input
        maxCharacters={20}
        onChange={vi.fn()}
        prefixAddon="৳"
        showCharacterCount
        value="2450"
      />,
    );
    expect(inputHtml).toContain('৳');
    expect(inputHtml).toContain('4');
    expect(inputHtml).toContain('/20');

    const textareaHtml = renderToStaticMarkup(
      <Textarea autoGrow maxCharacters={100} onChange={vi.fn()} showCharacterCount value="Gift" />,
    );
    expect(textareaHtml).toContain('resize-none');
    expect(textareaHtml).toContain('/100');
  });

  it('renders SegmentedControl, PromoCodeInput, SearchInput, and State Panels', () => {
    const segHtml = renderToStaticMarkup(
      <SegmentedControl
        ariaLabel="Mode"
        onChange={vi.fn()}
        options={[
          { value: 'a', label: 'Sign in' },
          { value: 'b', label: 'Register', badge: 2 },
        ]}
        value="a"
      />,
    );
    expect(segHtml).toContain('role="tablist"');
    expect(segHtml).toContain('aria-selected="true"');

    const promoHtml = renderToStaticMarkup(
      <PromoCodeInput onChange={vi.fn()} onSubmit={vi.fn()} value="eid10" />,
    );
    expect(promoHtml).toContain('Apply');
    expect(promoHtml).toContain('Clear promo code');

    const searchHtml = renderToStaticMarkup(
      <SearchInput onValueChange={vi.fn()} placeholder="Find piece" value="silk" />,
    );
    expect(searchHtml).toContain('type="search"');
    expect(searchHtml).toContain('Clear search');

    const groupedSearchHtml = renderToStaticMarkup(
      <SearchInput
        onValueChange={vi.fn()}
        placeholder="Find piece"
        suffixAddon={<button type="submit">Search</button>}
        value=""
      />,
    );
    expect(groupedSearchHtml).toContain('border-0');
    expect(groupedSearchHtml).toContain('rounded-none');
    expect(groupedSearchHtml).toContain('min-h-0');
    expect(groupedSearchHtml).toContain('focus-visible:outline-none');

    const emptyHtml = renderToStaticMarkup(
      <EmptyState description="Nothing here yet." title="Empty bag" />,
    );
    expect(emptyHtml).toContain('Empty bag');

    const errorHtml = renderToStaticMarkup(
      <ErrorState description="Try again shortly." title="Offline" />,
    );
    expect(errorHtml).toContain('role="alert"');
  });

  it('renders CopyButton, Disclosure/Accordion, ProgressStepper, and RangeSlider', () => {
    const copyHtml = renderToStaticMarkup(<CopyButton label="Copy ID" value="MV-100" />);
    expect(copyHtml).toContain('Copy ID');

    const copyIconHtml = renderToStaticMarkup(
      <CopyButton ariaLabel="Copy phone" iconOnly value="01712345678" />,
    );
    expect(copyIconHtml).toContain('aria-label="Copy phone"');

    const disclosureHtml = renderToStaticMarkup(
      <Disclosure defaultOpen title="Care guide">
        Store dry
      </Disclosure>,
    );
    expect(disclosureHtml).toContain('aria-expanded="true"');
    expect(disclosureHtml).toContain('Store dry');

    const accordionHtml = renderToStaticMarkup(
      <Accordion
        items={[{ id: 'faq', title: 'Shipping', content: '24-48h inside Dhaka' }]}
        variant="subtle"
      />,
    );
    expect(accordionHtml).toContain('Shipping');

    const barHtml = renderToStaticMarkup(
      <ProgressStepper
        ariaLabel="Steps"
        steps={[
          { id: 'a', label: 'One', state: 'done' },
          { id: 'b', label: 'Two', state: 'current' },
        ]}
        variant="bar"
      />,
    );
    expect(barHtml).toContain('aria-current="step"');

    const timelineHtml = renderToStaticMarkup(
      <ProgressStepper
        ariaLabel="Milestones"
        steps={[
          { id: 'p', label: 'Placed', state: 'done' },
          { id: 'd', label: 'Delivered', state: 'upcoming' },
        ]}
        variant="timeline"
      />,
    );
    expect(timelineHtml).toContain('Placed');
    expect(timelineHtml).not.toContain('<ol><div');

    const sliderHtml = renderToStaticMarkup(
      <RangeSlider
        formatValue={(v) => `৳${v}`}
        label="Budget"
        max={5000}
        min={500}
        onChange={vi.fn()}
        value={2500}
      />,
    );
    expect(sliderHtml).toContain('type="range"');
    expect(sliderHtml).toContain('৳2500');
  });

  it('renders LiquidGlass tiers and StickyActionBar floating island', () => {
    const dockHtml = renderToStaticMarkup(<LiquidGlass tier="dock">Nav</LiquidGlass>);
    expect(dockHtml).toContain('rounded-full');
    expect(dockHtml).toContain('prefers-reduced-transparency:reduce');

    const barHtml = renderToStaticMarkup(
      <StickyActionBar topSlot={<span>Notice</span>}>
        <button type="button">Checkout</button>
      </StickyActionBar>,
    );
    expect(barHtml).toContain('data-storefront-bottom-controls');
    expect(barHtml).toContain('Notice');
    expect(barHtml).toContain('Checkout');
  });
});
