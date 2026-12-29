'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  contactChallengeModes,
  contactLimits,
  contactMapModes,
  isValidGoogleMapsEmbedUrl,
  isValidSafeHttpsUrl,
  type ContactChallengeMode,
  type ContactMapMode,
  type ContactSettingsDto,
} from '@maevelle/contracts';
import { AlertTriangle, ArrowLeft, ExternalLink, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  AdminPage,
  ErrorState,
  LoadingState,
  PageActions,
  PageDescription,
  PageHeader,
  PagePanel,
  PageTitle,
} from '@/components/ui/page-shell';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';

const EMAIL_CHECK = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function linesToArray(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function ContactSettingsWorkspace() {
  const [settings, setSettings] = useState<ContactSettingsDto | null>(null);
  const [topicsText, setTopicsText] = useState('');
  const [recipientsText, setRecipientsText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApiData<ContactSettingsDto>('/admin/contact/settings');
      setSettings(data);
      setTopicsText(data.topics.join('\n'));
      setRecipientsText(data.notificationRecipients.join('\n'));
      setDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Contact Us settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function update<K extends keyof ContactSettingsDto>(key: K, value: ContactSettingsDto[K]) {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
    setNotice(null);
  }

  function validateBeforeSave(current: ContactSettingsDto): string | null {
    if (current.supportEmail.trim() && !EMAIL_CHECK.test(current.supportEmail.trim())) {
      return 'Public support email must be a valid email address.';
    }
    if (current.googleMapsUrl.trim() && !isValidSafeHttpsUrl(current.googleMapsUrl)) {
      return 'Google Maps link must start with https://.';
    }
    if (current.mapMode === 'static_image') {
      if (!current.mapImageUrl.trim()) {
        return 'Static image mode requires a map image URL.';
      }
      if (!isValidSafeHttpsUrl(current.mapImageUrl)) {
        return 'Static map image URL must start with https://.';
      }
    }
    if (current.mapMode === 'facade_embed') {
      if (!current.mapEmbedUrl.trim()) {
        return 'Interactive embed mode requires an official Google Maps embed URL.';
      }
      if (!isValidGoogleMapsEmbedUrl(current.mapEmbedUrl)) {
        return 'Map embed URL must be an official https://www.google.com/maps/embed URL.';
      }
    }
    for (const link of current.socialLinks) {
      if (link.label.trim() && link.url.trim() && !isValidSafeHttpsUrl(link.url)) {
        return `Social link "${link.label.trim()}" must start with https://.`;
      }
    }
    for (const recipient of linesToArray(recipientsText)) {
      if (!EMAIL_CHECK.test(recipient)) {
        return `Notification recipient "${recipient}" is not a valid email address.`;
      }
    }
    return null;
  }

  async function handleSave() {
    if (!settings || saving) return;
    const validationError = validateBeforeSave(settings);
    if (validationError) {
      setError(validationError);
      setNotice(null);
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await fetchApiData<ContactSettingsDto>('/admin/contact/settings', {
        method: 'PUT',
        body: JSON.stringify({
          version: settings.version,
          eyebrow: settings.eyebrow,
          title: settings.title,
          lead: settings.lead,
          responseTimeLabel: settings.responseTimeLabel,
          businessHours: settings.businessHours,
          supportEmail: settings.supportEmail,
          supportPhone: settings.supportPhone,
          showLiveChatCta: settings.showLiveChatCta,
          showSelfServiceLinks: settings.showSelfServiceLinks,
          pickupHeading: settings.pickupHeading,
          pickupAddressLine: settings.pickupAddressLine,
          pickupNote: settings.pickupNote,
          googleMapsUrl: settings.googleMapsUrl,
          mapMode: settings.mapMode,
          mapImageUrl: settings.mapImageUrl,
          mapEmbedUrl: settings.mapEmbedUrl,
          socialLinks: settings.socialLinks,
          topics: linesToArray(topicsText),
          showTopicField: settings.showTopicField,
          showOrderRefField: settings.showOrderRefField,
          faqs: settings.faqs,
          formEnabled: settings.formEnabled,
          pausedMessage: settings.pausedMessage,
          challengeMode: settings.challengeMode,
          notificationRecipients: linesToArray(recipientsText),
          sendStaffEmail: settings.sendStaffEmail,
          sendCustomerAck: settings.sendCustomerAck,
          customerAckSubject: settings.customerAckSubject,
          customerAckBody: settings.customerAckBody,
        }),
      });
      setSettings(saved);
      setTopicsText(saved.topics.join('\n'));
      setRecipientsText(saved.notificationRecipients.join('\n'));
      setDirty(false);
      setNotice('Contact Us settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Contact Us settings.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <AdminPage>
        <LoadingState message="Loading Contact Us settings..." />
      </AdminPage>
    );
  }

  if (!settings) {
    return (
      <AdminPage>
        <ErrorState message={error ?? 'Settings unavailable.'} onRetry={() => void load()} />
      </AdminPage>
    );
  }

  return (
    <AdminPage>
      <PageHeader>
        <div className="min-w-0">
          <PageTitle>Contact Page Settings</PageTitle>
          <PageDescription>
            Customize storefront copy, pickup location details, email notifications, and anti-spam
            protection.
          </PageDescription>
        </div>
        <PageActions>
          {dirty && (
            <span className="inline-flex items-center rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">
              Unsaved changes
            </span>
          )}
          <a
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            href="/contact"
            rel="noopener noreferrer"
            target="_blank"
          >
            <ExternalLink className="size-3.5" />
            <span>View live page</span>
          </a>
          <Button
            nativeButton={false}
            render={<Link href="/contact" />}
            size="sm"
            variant="outline"
          >
            <ArrowLeft className="size-4" />
            <span>Back to Submissions</span>
          </Button>
          <Button disabled={saving} onClick={() => void handleSave()} size="sm">
            <Save className="size-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </Button>
        </PageActions>
      </PageHeader>

      {error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
          {notice}
        </div>
      )}

      {/* 1. Page Copy */}
      <PagePanel className="space-y-4">
        <h2 className="text-base font-semibold">Page Header &amp; Copy</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-eyebrow">
              Eyebrow Label
            </label>
            <Input
              id="c-eyebrow"
              onChange={(e) => update('eyebrow', e.target.value)}
              value={settings.eyebrow}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-title">
              Page Title
            </label>
            <Input
              id="c-title"
              onChange={(e) => update('title', e.target.value)}
              value={settings.title}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="c-lead">
            Intro Description
          </label>
          <Textarea
            id="c-lead"
            onChange={(e) => update('lead', e.target.value)}
            rows={2}
            value={settings.lead}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="c-sla">
            Response-Time Promise
          </label>
          <Input
            id="c-sla"
            onChange={(e) => update('responseTimeLabel', e.target.value)}
            value={settings.responseTimeLabel}
          />
        </div>
      </PagePanel>

      {/* 2. Form Controls */}
      <PagePanel className="space-y-4">
        <h2 className="text-base font-semibold">Form Fields &amp; Intake Kill-Switch</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Accept submissions</p>
              <p className="text-xs text-muted-foreground">Pause immediately if under spam attack.</p>
            </div>
            <Switch
              checked={settings.formEnabled}
              onCheckedChange={(checked) => update('formEnabled', checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Optional Topic dropdown</p>
              <p className="text-xs text-muted-foreground">Keep off for minimal 3-field form.</p>
            </div>
            <Switch
              checked={settings.showTopicField}
              onCheckedChange={(checked) => update('showTopicField', checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Optional Order Ref field</p>
              <p className="text-xs text-muted-foreground">Let buyers attach ORD-XXXXXXX.</p>
            </div>
            <Switch
              checked={settings.showOrderRefField}
              onCheckedChange={(checked) => update('showOrderRefField', checked)}
            />
          </label>
        </div>

        {!settings.formEnabled && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-paused">
              Paused Notice Copy
            </label>
            <Textarea
              id="c-paused"
              onChange={(e) => update('pausedMessage', e.target.value)}
              rows={2}
              value={settings.pausedMessage}
            />
          </div>
        )}

        {settings.showTopicField && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-topics">
              Topics (one per line)
            </label>
            <Textarea
              id="c-topics"
              onChange={(e) => {
                setTopicsText(e.target.value);
                setDirty(true);
                setNotice(null);
              }}
              rows={4}
              value={topicsText}
            />
          </div>
        )}
      </PagePanel>

      {/* 3. Business Location & Map */}
      <PagePanel className="space-y-4">
        <h2 className="text-base font-semibold">Business &amp; Pickup Location</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-loc-head">
              Section Heading
            </label>
            <Input
              id="c-loc-head"
              onChange={(e) => update('pickupHeading', e.target.value)}
              value={settings.pickupHeading}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-loc-addr">
              Location Line
            </label>
            <Input
              id="c-loc-addr"
              onChange={(e) => update('pickupAddressLine', e.target.value)}
              value={settings.pickupAddressLine}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="c-loc-note">
            Pickup / Online-Only Clarification Note
          </label>
          <Textarea
            id="c-loc-note"
            onChange={(e) => update('pickupNote', e.target.value)}
            rows={2}
            value={settings.pickupNote}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-map-mode">
              Map Display Mode
            </label>
            <NativeSelect
              id="c-map-mode"
              onChange={(e) => update('mapMode', e.target.value as ContactMapMode)}
              value={settings.mapMode}
            >
              {contactMapModes.map((mode) => (
                <option key={mode} value={mode}>
                  {mode === 'link_only'
                    ? 'Text card + Open in Google Maps link (Recommended)'
                    : mode === 'static_image'
                      ? 'Static map image + link'
                      : mode === 'facade_embed'
                        ? 'Click-to-load interactive Google Map'
                        : 'Hide map link'}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-map-url">
              Google Maps Link (https://)
            </label>
            <Input
              id="c-map-url"
              onChange={(e) => update('googleMapsUrl', e.target.value)}
              placeholder="https://maps.google.com/?q=..."
              value={settings.googleMapsUrl}
            />
          </div>
        </div>
        {settings.mapMode === 'static_image' && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-map-img">
              Static Map Image URL (https://)
            </label>
            <Input
              id="c-map-img"
              onChange={(e) => update('mapImageUrl', e.target.value)}
              placeholder="https://..."
              value={settings.mapImageUrl}
            />
          </div>
        )}
        {settings.mapMode === 'facade_embed' && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-map-embed">
              Official Google Maps Embed URL
            </label>
            <Input
              id="c-map-embed"
              onChange={(e) => update('mapEmbedUrl', e.target.value)}
              placeholder="https://www.google.com/maps/embed?pb=..."
              value={settings.mapEmbedUrl}
            />
          </div>
        )}
      </PagePanel>

      {/* 4. Direct Contact & Hours */}
      <PagePanel className="space-y-4">
        <h2 className="text-base font-semibold">Direct Contact, Channels &amp; Business Hours</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-sup-email">
              Public Support Email (displayed on page)
            </label>
            <Input
              id="c-sup-email"
              onChange={(e) => update('supportEmail', e.target.value)}
              placeholder="support@yourdomain.com"
              value={settings.supportEmail}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-sup-phone">
              Public Support Phone (optional)
            </label>
            <Input
              id="c-sup-phone"
              onChange={(e) => update('supportPhone', e.target.value)}
              placeholder="+880 1XXX-XXXXXX"
              value={settings.supportPhone}
            />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span className="text-sm font-medium">Show Live Chat quick button</span>
            <Switch
              checked={settings.showLiveChatCta}
              onCheckedChange={(checked) => update('showLiveChatCta', checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span className="text-sm font-medium">Show Track Order &amp; Policy links</span>
            <Switch
              checked={settings.showSelfServiceLinks}
              onCheckedChange={(checked) => update('showSelfServiceLinks', checked)}
            />
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Business Hours</p>
            <Button
              onClick={() =>
                update('businessHours', [
                  ...settings.businessHours,
                  { label: '', value: '' },
                ])
              }
              size="sm"
              variant="outline"
            >
              <Plus className="size-3.5" />
              <span>Add row</span>
            </Button>
          </div>
          {settings.businessHours.map((row, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <Input
                onChange={(e) => {
                  const next = [...settings.businessHours];
                  next[idx] = { ...row, label: e.target.value };
                  update('businessHours', next);
                }}
                placeholder="Day(s)"
                value={row.label}
              />
              <Input
                onChange={(e) => {
                  const next = [...settings.businessHours];
                  next[idx] = { ...row, value: e.target.value };
                  update('businessHours', next);
                }}
                placeholder="Hours"
                value={row.value}
              />
              <Button
                aria-label="Remove hours row"
                onClick={() =>
                  update(
                    'businessHours',
                    settings.businessHours.filter((_, i) => i !== idx),
                  )
                }
                size="icon-sm"
                variant="ghost"
              >
                <Trash2 className="size-4 text-muted-foreground" />
              </Button>
            </div>
          ))}
        </div>

        {/* Social Links editor */}
        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">
              Social Links (https:// only, max {contactLimits.maxSocialLinks})
            </p>
            <Button
              disabled={settings.socialLinks.length >= contactLimits.maxSocialLinks}
              onClick={() =>
                update('socialLinks', [...settings.socialLinks, { label: '', url: '' }])
              }
              size="sm"
              variant="outline"
            >
              <Plus className="size-3.5" />
              <span>Add link</span>
            </Button>
          </div>
          {settings.socialLinks.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No social links added yet (e.g. Facebook, Instagram, WhatsApp).
            </p>
          )}
          {settings.socialLinks.map((item, idx) => (
            <div key={idx} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)_auto] gap-2">
              <Input
                maxLength={48}
                onChange={(e) => {
                  const next = [...settings.socialLinks];
                  next[idx] = { ...item, label: e.target.value };
                  update('socialLinks', next);
                }}
                placeholder="Label (e.g. Facebook)"
                value={item.label}
              />
              <Input
                onChange={(e) => {
                  const next = [...settings.socialLinks];
                  next[idx] = { ...item, url: e.target.value };
                  update('socialLinks', next);
                }}
                placeholder="https://..."
                value={item.url}
              />
              <Button
                aria-label="Remove social link"
                onClick={() =>
                  update(
                    'socialLinks',
                    settings.socialLinks.filter((_, i) => i !== idx),
                  )
                }
                size="icon-sm"
                variant="ghost"
              >
                <Trash2 className="size-4 text-muted-foreground" />
              </Button>
            </div>
          ))}
        </div>

        {/* FAQs editor */}
        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">
              Common Questions / FAQs (max {contactLimits.maxFaqs})
            </p>
            <Button
              disabled={settings.faqs.length >= contactLimits.maxFaqs}
              onClick={() =>
                update('faqs', [...settings.faqs, { question: '', answer: '' }])
              }
              size="sm"
              variant="outline"
            >
              <Plus className="size-3.5" />
              <span>Add FAQ</span>
            </Button>
          </div>
          {settings.faqs.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No FAQs configured. Add short answers to reduce repeat inquiries.
            </p>
          )}
          {settings.faqs.map((item, idx) => (
            <div key={idx} className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                <Input
                  maxLength={contactLimits.faqQuestionMax}
                  onChange={(e) => {
                    const next = [...settings.faqs];
                    next[idx] = { ...item, question: e.target.value };
                    update('faqs', next);
                  }}
                  placeholder="Question"
                  value={item.question}
                />
                <Button
                  aria-label="Remove FAQ item"
                  onClick={() =>
                    update(
                      'faqs',
                      settings.faqs.filter((_, i) => i !== idx),
                    )
                  }
                  size="icon-sm"
                  variant="ghost"
                >
                  <Trash2 className="size-4 text-muted-foreground" />
                </Button>
              </div>
              <Textarea
                maxLength={contactLimits.faqAnswerMax}
                onChange={(e) => {
                  const next = [...settings.faqs];
                  next[idx] = { ...item, answer: e.target.value };
                  update('faqs', next);
                }}
                placeholder="Answer"
                rows={2}
                value={item.answer}
              />
            </div>
          ))}
        </div>
      </PagePanel>

      {/* 5. Notifications & Anti-Spam */}
      <PagePanel className="space-y-4">
        <h2 className="text-base font-semibold">Email Notifications &amp; Anti-Spam Security</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Send staff alert emails</p>
              <p className="text-xs text-muted-foreground">Sent via Reply-To so you can reply fast.</p>
            </div>
            <Switch
              checked={settings.sendStaffEmail}
              onCheckedChange={(checked) => update('sendStaffEmail', checked)}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Send customer confirmation</p>
              <p className="text-xs text-muted-foreground">Rate-limited; never echoes message text.</p>
            </div>
            <Switch
              checked={settings.sendCustomerAck}
              onCheckedChange={(checked) => update('sendCustomerAck', checked)}
            />
          </label>
        </div>

        {settings.sendStaffEmail &&
          linesToArray(recipientsText).length === 0 &&
          !settings.supportEmail.trim() && (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                No staff notification recipients or public support email are set. Staff alerts will
                be skipped unless the server provides an <code>EMAIL_REPLY_TO</code> fallback.
              </p>
            </div>
          )}

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="c-recipients">
            Staff Notification Recipient Emails (one per line; leave empty to use Support Email)
          </label>
          <Textarea
            id="c-recipients"
            onChange={(e) => {
              setRecipientsText(e.target.value);
              setDirty(true);
              setNotice(null);
            }}
            placeholder="ops@yourdomain.com"
            rows={3}
            value={recipientsText}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-ack-subj">
              Auto-Reply Subject
            </label>
            <Input
              id="c-ack-subj"
              onChange={(e) => update('customerAckSubject', e.target.value)}
              value={settings.customerAckSubject}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="c-challenge">
              Cloudflare Turnstile Mode
            </label>
            <NativeSelect
              id="c-challenge"
              onChange={(e) => update('challengeMode', e.target.value as ContactChallengeMode)}
              value={settings.challengeMode}
            >
              {contactChallengeModes.map((mode) => (
                <option key={mode} value={mode}>
                  {mode === 'auto'
                    ? 'Auto (active during lockdown)'
                    : mode === 'always'
                      ? 'Always required'
                      : 'Off (honeypot + rate limit only)'}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="c-ack-body">
            Auto-Reply Message Body
          </label>
          <Textarea
            id="c-ack-body"
            onChange={(e) => update('customerAckBody', e.target.value)}
            rows={3}
            value={settings.customerAckBody}
          />
        </div>

        <div className="flex justify-end pt-2">
          <Button disabled={saving} onClick={() => void handleSave()}>
            <Save className="size-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </Button>
        </div>
      </PagePanel>
    </AdminPage>
  );
}
