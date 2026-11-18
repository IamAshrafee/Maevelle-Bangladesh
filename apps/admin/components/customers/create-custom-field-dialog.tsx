'use client';

import * as React from 'react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import type { CustomerCustomFieldDefinitionDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { fetchApiData } from '@/lib/api';

export interface CreateCustomFieldDialogProps {
  readonly onFieldCreated?: () => void;
  readonly trigger?: React.ReactNode;
}

export function CreateCustomFieldDialog({ onFieldCreated, trigger }: CreateCustomFieldDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [key, setKey] = React.useState('');
  const [label, setLabel] = React.useState('');
  const [type, setType] = React.useState<CustomerCustomFieldDefinitionDto['valueType']>('TEXT');
  const [choices, setChoices] = React.useState('');
  const [isRequired, setIsRequired] = React.useState(false);
  const [isSearchable, setIsSearchable] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (key.length < 2 || !label.trim() || saving) return;
    setSaving(true);
    setError('');

    try {
      await fetchApiData('/admin/crm/custom-fields', {
        method: 'POST',
        body: JSON.stringify({
          key,
          label,
          valueType: type,
          ...(['SINGLE_CHOICE', 'MULTI_CHOICE'].includes(type)
            ? {
                choices: choices
                  .split(',')
                  .map((item) => item.trim())
                  .filter(Boolean),
              }
            : {}),
          isRequired,
          isSearchable,
        }),
      });

      setKey('');
      setLabel('');
      setChoices('');
      setIsRequired(false);
      setIsSearchable(false);
      setOpen(false);
      onFieldCreated?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Custom field could not be created.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? (
        <DialogTrigger render={trigger as React.ReactElement} />
      ) : (
        <DialogTrigger
          render={
            <Button size="sm" className="h-9 text-xs">
              <Plus className="size-3.5 mr-1.5" aria-hidden="true" />
              Add Custom Attribute
            </Button>
          }
        />
      )}
      <DialogContent className="sm:max-w-lg p-5 sm:p-6">
        <DialogHeader className="border-b pb-3 mb-2">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
              <SlidersHorizontal className="size-4" />
            </span>
            Add Custom Customer Attribute
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Define a typed profile attribute with schema validation and editing capabilities.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="custom-field-key" className="text-xs font-medium">
                Field Key (Identifier) <span className="text-destructive">*</span>
              </Label>
              <Input
                id="custom-field-key"
                value={key}
                onChange={(e) =>
                  setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                }
                placeholder="preferred_fabric"
                required
                className="h-9 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custom-field-label" className="text-xs font-medium">
                Display Label <span className="text-destructive">*</span>
              </Label>
              <Input
                id="custom-field-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Preferred Fabric"
                required
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="custom-field-type" className="text-xs font-medium">
              Data Type
            </Label>
            <NativeSelect
              id="custom-field-type"
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
              className="h-9 text-xs"
            >
              {['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SINGLE_CHOICE', 'MULTI_CHOICE'].map(
                (val) => (
                  <NativeSelectOption key={val} value={val}>
                    {val.replaceAll('_', ' ')}
                  </NativeSelectOption>
                ),
              )}
            </NativeSelect>
          </div>

          {['SINGLE_CHOICE', 'MULTI_CHOICE'].includes(type) && (
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
              <Label htmlFor="custom-field-choices" className="text-xs font-medium">
                Allowed Choices (Comma Separated)
              </Label>
              <Input
                id="custom-field-choices"
                value={choices}
                onChange={(e) => setChoices(e.target.value)}
                placeholder="Cotton, Silk, Linen, Denim"
                className="h-9 text-xs"
              />
              <p className="text-[11px] text-muted-foreground">Separate each choice with a comma.</p>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1 border-t">
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={isRequired}
                onChange={(e) => setIsRequired(e.target.checked)}
              />
              <span>Required on customer profiles</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={isSearchable}
                onChange={(e) => setIsSearchable(e.target.checked)}
              />
              <span>Searchable in customer directory lookup</span>
            </label>
          </div>

          <DialogFooter className="pt-2 border-t flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={
                saving ||
                key.length < 2 ||
                !label.trim() ||
                (['SINGLE_CHOICE', 'MULTI_CHOICE'].includes(type) &&
                  !choices.split(',').some((item) => item.trim()))
              }
              className="h-9 text-xs"
            >
              {saving ? 'Creating…' : 'Create Attribute'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
