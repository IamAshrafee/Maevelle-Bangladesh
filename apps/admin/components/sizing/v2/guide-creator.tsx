'use client';

import { ArrowLeft, Check, Loader2, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useMemo, useRef, useState } from 'react';
import {
  SIZING_GUIDE_TEMPLATES,
  type MeasurementBasis,
  type SizingUnit,
  type TemplateGroup,
} from '@maevelle/contracts/sizing';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { AdminPage, PageHeader, PagePanel, PageSection } from '@/components/ui/page-shell';
import { Textarea } from '@/components/ui/textarea';
import { createGuideV2 } from '@/lib/sizing/v2-api';
import { SizingHelpTooltip, SizingHowToButton } from './sizing-help';

const GROUPS: readonly TemplateGroup[] = [
  'Clothing',
  'Ethnic & Multi-Piece',
  'Headwear & Scarves',
  'Jewelry & Accessories',
  'Footwear',
  'Custom',
];

export function GuideCreatorV2() {
  const router = useRouter();
  const keyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('womens-shirts-tops');
  const selectedTemplate = useMemo(
    () => SIZING_GUIDE_TEMPLATES.find((t) => t.id === selectedTemplateId) ?? SIZING_GUIDE_TEMPLATES[0]!,
    [selectedTemplateId],
  );

  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [measurementBasis, setMeasurementBasis] = useState<MeasurementBasis>(
    selectedTemplate.measurementBasis,
  );
  const [defaultUnit, setDefaultUnit] = useState<SizingUnit>(selectedTemplate.defaultUnit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function pickTemplate(id: string) {
    setSelectedTemplateId(id);
    const tpl = SIZING_GUIDE_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    setMeasurementBasis(tpl.measurementBasis);
    setDefaultUnit(tpl.defaultUnit);
    if (!nameEdited) setName(tpl.id === 'blank' ? '' : tpl.name);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Enter a name for this size guide.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        measurementBasis,
        defaultUnit,
        templateId: selectedTemplateId,
      };
      const fingerprint = JSON.stringify(payload);
      if (keyRef.current?.fingerprint !== fingerprint) {
        keyRef.current = { fingerprint, key: crypto.randomUUID() };
      }
      const created = await createGuideV2({
        ...payload,
        idempotencyKey: keyRef.current.key,
      });
      router.push(`/sizing/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create size guide.');
      setBusy(false);
    }
  }

  return (
    <AdminPage>
      <div>
        <Link
          href="/sizing"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Size Guides
        </Link>
        <PageHeader
          eyebrow="Sizing & Fit"
          title="Create Size Guide"
          description="Pick a starting structure for your product type. Templates only set up columns and size rows — you enter the real measurements next."
          actions={<SizingHowToButton />}
        />
      </div>

      <form onSubmit={onSubmit} className="space-y-8">
        <PageSection
          title="1. Choose a starting structure"
          description="You can rename, add, or remove any section, column, or size row afterward."
        >
          <div className="space-y-6">
            {GROUPS.map((group) => {
              const items = SIZING_GUIDE_TEMPLATES.filter((t) => t.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {group}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((tpl) => {
                      const active = tpl.id === selectedTemplateId;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => pickTemplate(tpl.id)}
                          aria-pressed={active}
                          className={`flex min-h-24 flex-col items-start justify-between gap-2 rounded-xl border p-4 text-left transition-colors ${
                            active
                              ? 'border-primary bg-primary/5 ring-1 ring-primary'
                              : 'border-border bg-card hover:border-primary/40'
                          }`}
                        >
                          <div className="flex w-full items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-foreground">{tpl.name}</span>
                            {active ? (
                              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                                <Check className="size-3" />
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs leading-5 text-muted-foreground">{tpl.description}</p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <Badge variant="outline" className="text-[10px]">
                              {tpl.sections.length} section{tpl.sections.length === 1 ? '' : 's'}
                            </Badge>
                            <Badge variant="secondary" className="text-[10px]">
                              {tpl.defaultUnit}
                            </Badge>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </PageSection>

        <PageSection
          title="2. Guide details"
          description="Use a clear customer-facing name. No internal codes required."
        >
          <PagePanel className="space-y-4 p-5">
            {error ? (
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="guide-name">Guide name</Label>
                <Input
                  id="guide-name"
                  required
                  value={name}
                  onChange={(event) => {
                    setNameEdited(true);
                    setName(event.target.value);
                  }}
                  placeholder="e.g. Women's Regular Fit Shirt"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                <p className="font-semibold text-foreground">
                  This template sets up {selectedTemplate.sections.length} section
                  {selectedTemplate.sections.length === 1 ? '' : 's'}:
                </p>
                <ul className="mt-1 space-y-1 text-muted-foreground">
                  {selectedTemplate.sections.map((sec) => (
                    <li key={sec.title}>
                      <span className="font-medium text-foreground">{sec.title}</span> (
                      {sec.mode === 'FIXED' ? 'Fixed spec' : `${sec.rowLabels.length} sizes`}) —{' '}
                      {sec.columns.map((c) => c.name).join(', ')}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="guide-basis" className="inline-flex items-center gap-1.5">
                  <span>What do the numbers measure?</span>
                  <SizingHelpTooltip
                    label="About measurement basis"
                    content="Garment = flat item (e.g. Bust 38 in laid flat). Body = customer's own body. Product = accessories like dupatta 2.5 m × 1.0 m or ring diameter in mm."
                  />
                </Label>
                <NativeSelect
                  id="guide-basis"
                  value={measurementBasis}
                  onChange={(event) => setMeasurementBasis(event.target.value as MeasurementBasis)}
                >
                  <option value="GARMENT">Garment measurements (measured flat on the item)</option>
                  <option value="BODY">Body measurements (customer&apos;s own body)</option>
                  <option value="PRODUCT">Product dimensions (scarf, chain, ring, fabric)</option>
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="guide-unit" className="inline-flex items-center gap-1.5">
                  <span>Default unit</span>
                  <SizingHelpTooltip
                    label="About default unit"
                    content="Use inch or cm for clothing and footwear (shoppers can toggle in ↔ cm). Use mm for rings/jewelry or m for fabric/dupatta length."
                  />
                </Label>
                <NativeSelect
                  id="guide-unit"
                  value={defaultUnit}
                  onChange={(event) => setDefaultUnit(event.target.value as SizingUnit)}
                >
                  <option value="inch">Inches (inch)</option>
                  <option value="cm">Centimeters (cm)</option>
                  <option value="mm">Millimeters (mm — rings &amp; jewelry)</option>
                  <option value="m">Meters (m — fabric &amp; dupatta)</option>
                </NativeSelect>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="guide-desc">
                  Internal note <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Textarea
                  id="guide-desc"
                  rows={2}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Which products or supplier fits should use this guide?"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-end">
              <Button type="button" variant="outline" render={<Link href="/sizing" />}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !name.trim()} className="gap-1.5">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                <span>Create &amp; Enter Measurements</span>
              </Button>
            </div>
          </PagePanel>
        </PageSection>
      </form>
    </AdminPage>
  );
}
