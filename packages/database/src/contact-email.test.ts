import { describe, expect, it } from 'vitest';
import {
  isValidGoogleMapsEmbedUrl,
  isValidSafeHttpsUrl,
  normalizeContactEmail,
} from '@maevelle/contracts';
import {
  renderContactCustomerAckEmail,
  renderContactStaffAlertEmail,
  renderContactStaffReplyEmail,
} from './contact-email.js';

describe('contact-email templates and URL guards', () => {
  it('escapes XSS and strips CRLF header injection in staff alert emails', () => {
    const rendered = renderContactStaffAlertEmail({
      reference: 'INQ-BCDF346',
      fullName: 'Amina\r\nBcc: attacker@evil.test',
      email: 'amina@example.com',
      topic: 'Pickup / Meetup',
      orderRef: 'ORD-789XY34',
      message: 'Hello <script>alert(1)</script> can I pick up in Kazipara?',
      submittedAt: new Date('2026-12-29T10:00:00.000Z'),
      adminUrl: 'https://maevelle.bd/admin/contact?submission=123',
      supportEmail: 'support@maevelle.bd',
    });

    expect(rendered.subject).not.toMatch(/[\r\n]/);
    expect(rendered.subject).toContain('INQ-BCDF346');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
    expect(rendered.html).toContain('ORD-789XY34');
    expect(rendered.html).toContain('prefers-color-scheme:dark');
    expect(rendered.text).toContain('INQ-BCDF346');
  });

  it('does not echo arbitrary visitor content in customer auto-acknowledgments', () => {
    const rendered = renderContactCustomerAckEmail({
      reference: 'INQ-GHJK789',
      fullName: 'Rahim Uddin',
      subject: 'We received your message\r\nX-Injected: bad',
      body: 'Thank you for writing to Maevelle.',
      responseTimeLabel: 'We typically reply within 24 hours.',
      storefrontBaseUrl: 'https://maevelle.bd',
      supportEmail: 'support@maevelle.bd',
    });

    expect(rendered.subject).not.toMatch(/[\r\n]/);
    expect(rendered.subject).toContain('INQ-GHJK789');
    expect(rendered.html).toContain('Thank you, Rahim');
    expect(rendered.text).toContain('INQ-GHJK789');
  });

  it('renders staff replies safely with reference and dark-mode parity', () => {
    const rendered = renderContactStaffReplyEmail({
      reference: 'INQ-MNPQ467',
      fullName: 'Sadia Islam',
      subject: 'Pickup confirmed',
      replyBody: 'Yes, you can pick up tomorrow at 4 PM <img src=x onerror=alert(1)>.',
      storefrontBaseUrl: 'https://maevelle.bd',
    });

    expect(rendered.subject).toContain('INQ-MNPQ467');
    expect(rendered.html).not.toContain('<img src=x');
    expect(rendered.html).toContain('&lt;img src=x');
    expect(rendered.text).toContain('pick up');
  });

  it('validates https URLs and restricts Google Maps embeds to official origins', () => {
    expect(isValidSafeHttpsUrl('https://maps.google.com/?q=Kazipara')).toBe(true);
    expect(isValidSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isValidSafeHttpsUrl('http://insecure.example.com')).toBe(false);
    expect(isValidGoogleMapsEmbedUrl('https://www.google.com/maps/embed?pb=!1m18')).toBe(true);
    expect(isValidGoogleMapsEmbedUrl('https://evil.example.com/maps/embed?pb=1')).toBe(false);
    expect(normalizeContactEmail('  Test@Example.COM  ')).toBe('test@example.com');
  });
});
