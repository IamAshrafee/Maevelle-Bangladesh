'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SettingsCard, SettingsSection } from '@/components/settings/settings-card';
import { SettingField } from '@/components/settings/setting-field';
import { fetchApiData } from '@/lib/api';
import type { EmailSettingsDto, ModuleSettingsResponseDto } from '@maevelle/contracts';

type Profile = { fromName: string; fromAddress: string; replyTo: string };
type Profiles = Record<string, Profile>;
const identities = [
  { key: 'accounts', title: 'Accounts', description: 'Customer verification, password resets and account security.' },
  { key: 'orders', title: 'Orders', description: 'Orders, payments, delivery and returns.' },
  { key: 'team', title: 'Team', description: 'Staff invitations and Admin account security.' },
  { key: 'support', title: 'Support', description: 'Customer chat follow-ups and review messages.' },
] as const;

export function EmailSenderIdentities({ settings, onSaved, disabled }: {
  settings: EmailSettingsDto;
  onSaved: () => void;
  disabled: boolean;
}) {
  const [profiles, setProfiles] = useState<Profiles>(settings.senderIdentities ?? {});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const savedProfiles = JSON.stringify(settings.senderIdentities ?? {});
  useEffect(() => setProfiles(JSON.parse(savedProfiles) as Profiles), [savedProfiles]);
  const dirty = JSON.stringify(profiles) !== savedProfiles;
  function update(key: string, field: keyof Profile, value: string) {
    setProfiles((current) => ({ ...current, [key]: { ...(current[key] ?? { fromName: settings.fromName, fromAddress: settings.fromAddress, replyTo: settings.replyTo }), [field]: value } }));
  }
  async function save() {
    setSaving(true); setMessage('');
    try {
      await fetchApiData<ModuleSettingsResponseDto<EmailSettingsDto>>('/admin/settings/email', {
        method: 'PATCH', body: JSON.stringify({ settings: { 'email.senderIdentities': profiles }, expectedSettings: { 'email.senderIdentities': settings.senderIdentities ?? {} }, reason: 'Updated email sender identities' }),
      });
      setMessage('Sender identities saved. New emails will use these addresses.');
      onSaved();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save sender identities.'); }
    finally { setSaving(false); }
  }
  return <SettingsSection title="Sender identities" description="Choose the sender for each kind of email. Unconfigured identities use the default mailbox above. Existing queued emails retain their sender.">
    <p className="text-sm text-muted-foreground">Verify each sending domain in Resend before saving. Replies go to the specified mailbox, not automatically to the Admin inbox. Make sure that mailbox receives mail and is monitored.</p>
    <div className="space-y-4">
      {identities.map(({ key, title, description }) => {
        const profile = profiles[key];
        return <SettingsCard key={key} title={title} description={description}>
          {!profile ? <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Using default sender: {settings.fromAddress} · Reply-To: {settings.replyTo}</p><Button variant="outline" type="button" onClick={() => update(key, 'fromName', settings.fromName)}>Configure</Button></div> : <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <SettingField id={`${key}-name`} label="Display name" required><Input id={`${key}-name`} value={profile.fromName} onChange={(event) => update(key, 'fromName', event.target.value)} /></SettingField>
              <SettingField id={`${key}-from`} label="Sender address" required><Input id={`${key}-from`} type="email" value={profile.fromAddress} onChange={(event) => update(key, 'fromAddress', event.target.value)} /></SettingField>
              <SettingField id={`${key}-reply`} label="Reply-To address" required><Input id={`${key}-reply`} type="email" value={profile.replyTo} onChange={(event) => update(key, 'replyTo', event.target.value)} /></SettingField>
            </div>
            <Button type="button" variant="ghost" onClick={() => setProfiles((current) => { const next = { ...current }; delete next[key]; return next; })}>Use default sender</Button>
          </div>}
        </SettingsCard>;
      })}
    </div>
    {disabled && <p className="text-sm text-muted-foreground">Save or discard the default email settings before saving sender identities.</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => void save()} disabled={!dirty || saving || disabled}>{saving ? 'Saving…' : 'Save sender identities'}</Button><Button type="button" variant="outline" disabled={!dirty || saving} onClick={() => setProfiles(settings.senderIdentities ?? {})}>Discard</Button></div>
  </SettingsSection>;
}
