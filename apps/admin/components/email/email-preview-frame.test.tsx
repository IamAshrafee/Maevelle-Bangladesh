import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmailPreviewFrame } from './email-preview-frame';

describe('EmailPreviewFrame QA workbench', () => {
  it('renders QA controls, inbox snippet, size meter, and strictly sandboxed iframe', () => {
    const html = `<!DOCTYPE html><html><head><meta name="color-scheme" content="light dark"><style>@media (prefers-color-scheme:dark){.mv-ink{color:#f7efeb!important;}}</style></head><body><div style="display:none;max-height:0;">Your order is confirmed&#847;&zwnj;&nbsp;</div><p class="mv-ink">Hello</p></body></html>`;
    const markup = renderToStaticMarkup(
      <EmailPreviewFrame
        subject="Order MV-10248 confirmed"
        html={html}
        text="Hello — Order MV-10248 confirmed"
        from="Maevelle <orders@maevelle.bd>"
        replyTo="support@maevelle.bd"
        recipient="ayesha@example.com"
        templateKey="order-confirmed"
        templateVersion={2}
        isSampleFixture
        fixtureName="multi-item"
        qa={{
          preheader: 'Your order is confirmed',
          htmlByteLength: 24_576,
          gmailClipLimitBytes: 104_448,
          category: 'transactional',
          unsubscribeEligible: false,
          headersPreview: {},
          warnings: [],
        }}
      />,
    );

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('Visual');
    expect(markup).toContain('Plain Text');
    expect(markup).toContain('Details');
    expect(markup).toContain('Desktop');
    expect(markup).toContain('Mobile');
    expect(markup).toContain('Light');
    expect(markup).toContain('Dark');
    expect(markup).toContain('24.0 KB / 102 KB');
    expect(markup).toContain('Inbox Snippet Preview');
    expect(markup).toContain('Your order is confirmed');
    // Strictly empty sandbox blocks scripts and same-origin access
    expect(markup).toContain('sandbox=""');
    expect(markup).not.toContain('allow-same-origin');
    expect(markup).not.toContain('allow-scripts');
  });
});
