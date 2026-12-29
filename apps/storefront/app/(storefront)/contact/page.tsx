import type { Metadata } from 'next';
import { defaultContactSettings, isValidSafeHttpsUrl, type PublicContactPageDto } from '@maevelle/contracts';
import { Container } from '@/components/layout/container';
import { Accordion } from '@/components/ui/accordion';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { ArrowRightIcon, ClockIcon, MailIcon, PhoneIcon } from '@/components/ui/icons';
import { ContactQuickCare } from '@/features/contact/contact-care-links';
import { ContactForm } from '@/features/contact/contact-form';
import { ContactMapCard } from '@/features/contact/contact-map-card';
import { loadPublicContactPage } from '@/lib/api/server/contact';
import { absoluteStorefrontUrl } from '@/lib/seo/url';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const page = await loadPublicContactPage().catch(() => null);
  return {
    title: page?.title || 'Contact Us',
    description:
      page?.lead ||
      'Contact Maevelle for order help, sizing advice, delivery questions, or pickup coordination in Mirpur, Kazipara, Dhaka.',
    alternates: { canonical: '/contact' },
  };
}

function fallbackPage(): PublicContactPageDto {
  return {
    eyebrow: defaultContactSettings.eyebrow,
    title: defaultContactSettings.title,
    lead: defaultContactSettings.lead,
    responseTimeLabel: defaultContactSettings.responseTimeLabel,
    businessHours: defaultContactSettings.businessHours,
    supportEmail: defaultContactSettings.supportEmail,
    supportPhone: defaultContactSettings.supportPhone,
    showLiveChatCta: defaultContactSettings.showLiveChatCta,
    showSelfServiceLinks: defaultContactSettings.showSelfServiceLinks,
    pickupHeading: defaultContactSettings.pickupHeading,
    pickupAddressLine: defaultContactSettings.pickupAddressLine,
    pickupNote: defaultContactSettings.pickupNote,
    googleMapsUrl: defaultContactSettings.googleMapsUrl,
    mapMode: defaultContactSettings.mapMode,
    mapImageUrl: '',
    mapEmbedUrl: '',
    socialLinks: [],
    topics: defaultContactSettings.topics,
    showTopicField: false,
    showOrderRefField: false,
    faqs: defaultContactSettings.faqs,
    formEnabled: false,
    pausedMessage:
      'Our contact service is momentarily unavailable. Please try again shortly or reach out via Live Chat.',
    challenge: { required: false, siteKey: null, action: 'contact_submit' },
    formToken: '',
  };
}

export default async function ContactPage() {
  const page = await loadPublicContactPage().catch(() => fallbackPage());

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ContactPage',
    name: page.title,
    description: page.lead,
    url: absoluteStorefrontUrl('/contact'),
    ...(page.supportEmail || page.supportPhone || page.pickupAddressLine
      ? {
          mainEntity: {
            '@type': 'Organization',
            name: 'Maevelle Bangladesh',
            url: absoluteStorefrontUrl('/'),
            ...(page.supportEmail ? { email: page.supportEmail } : {}),
            ...(page.supportPhone ? { telephone: page.supportPhone } : {}),
            ...(page.pickupAddressLine
              ? {
                  address: {
                    '@type': 'PostalAddress',
                    streetAddress: page.pickupAddressLine,
                    addressLocality: 'Dhaka',
                    addressCountry: 'BD',
                  },
                }
              : {}),
          },
        }
      : {}),
  };

  const validSocialLinks = page.socialLinks.filter(
    (link) => link.label.trim() && isValidSafeHttpsUrl(link.url),
  );

  return (
    <main className="py-6 sm:py-10 md:py-14">
      <script
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
        }}
        type="application/ld+json"
      />
      <Container size="main">
        <header className="max-w-2xl space-y-2.5 pb-6 sm:pb-8">
          <Breadcrumb items={[{ label: 'Home', href: '/' }, { label: page.title }]} />
          {page.eyebrow && (
            <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
              {page.eyebrow}
            </p>
          )}
          <h1 className="font-serif text-[2rem] leading-[1.12] font-semibold tracking-[-0.02em] text-on-surface wrap-anywhere sm:text-[2.5rem] md:text-[2.75rem]">
            {page.title}
          </h1>
          {page.lead && (
            <p className="text-body-md leading-relaxed text-on-surface-variant sm:text-body-lg">
              {page.lead}
            </p>
          )}
        </header>

        <ContactQuickCare
          showLiveChatCta={page.showLiveChatCta}
          showSelfServiceLinks={page.showSelfServiceLinks}
        />

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.85fr)] lg:items-start lg:gap-10">
          <div className="min-w-0 space-y-8">
            <ContactForm page={page} />

            {page.faqs.length > 0 && (
              <section aria-labelledby="contact-faq-heading" className="space-y-4">
                <h2
                  id="contact-faq-heading"
                  className="font-serif text-[1.375rem] leading-snug font-semibold text-on-surface sm:text-[1.5rem]"
                >
                  Common questions
                </h2>
                <Accordion
                  items={page.faqs.map((faq, index) => ({
                    id: `faq-${index}`,
                    title: faq.question,
                    content: (
                      <p className="text-body-sm leading-relaxed text-on-surface-variant sm:text-body-md">
                        {faq.answer}
                      </p>
                    ),
                  }))}
                  variant="plain"
                />
              </section>
            )}
          </div>

          <aside className="min-w-0 space-y-5 lg:sticky lg:top-24">
            <ContactMapCard page={page} />

            {(page.supportEmail || page.supportPhone || page.businessHours.length > 0) && (
              <section
                aria-labelledby="contact-details-heading"
                className="space-y-4 rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6"
              >
                <h2
                  id="contact-details-heading"
                  className="text-body-md font-semibold text-on-surface"
                >
                  Direct contact &amp; hours
                </h2>

                <div className="space-y-3 text-body-sm">
                  {page.supportEmail && (
                    <a
                      className="flex min-h-10 items-center gap-3 rounded-xl px-2 py-1.5 text-on-surface transition-colors duration-150 hover:bg-surface-container-low hover:text-primary"
                      href={`mailto:${page.supportEmail}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary">
                        <MailIcon aria-hidden="true" size={16} />
                      </span>
                      <span className="min-w-0 break-all font-medium">{page.supportEmail}</span>
                    </a>
                  )}

                  {page.supportPhone && (
                    <a
                      className="flex min-h-10 items-center gap-3 rounded-xl px-2 py-1.5 text-on-surface transition-colors duration-150 hover:bg-surface-container-low hover:text-primary"
                      href={`tel:${page.supportPhone.replace(/[^\d+]/g, '')}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary">
                        <PhoneIcon aria-hidden="true" size={16} />
                      </span>
                      <span className="font-mono font-medium tabular-nums">{page.supportPhone}</span>
                    </a>
                  )}

                  {page.businessHours.length > 0 && (
                    <div className="flex items-start gap-3 px-2 pt-1">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary">
                        <ClockIcon aria-hidden="true" size={16} />
                      </span>
                      <dl className="min-w-0 flex-1 space-y-1.5">
                        <dt className="sr-only">Business hours</dt>
                        {page.businessHours.map((row, idx) => (
                          <div
                            key={`${row.label}-${idx}`}
                            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                          >
                            <span className="text-on-surface-variant">{row.label}</span>
                            <span className="font-mono text-caption font-medium text-on-surface tabular-nums">
                              {row.value}
                            </span>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>

                {validSocialLinks.length > 0 && (
                  <div className="border-t border-border-subtle pt-4">
                    <p className="mb-2 text-caption font-medium tracking-[0.12em] text-on-surface-variant uppercase">
                      Connect with us
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {validSocialLinks.map((social, idx) => (
                        <li key={`${social.label}-${idx}`}>
                          <a
                            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border-subtle bg-surface-container-low/60 px-3.5 text-caption font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary"
                            href={social.url}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            <span>{social.label}</span>
                            <ArrowRightIcon aria-hidden="true" size={12} />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>
      </Container>
    </main>
  );
}
