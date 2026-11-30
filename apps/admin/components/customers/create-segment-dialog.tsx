'use client';

import * as React from 'react';
import { Plus, UsersRound } from 'lucide-react';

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

export interface CreateSegmentDialogProps {
  readonly onSegmentCreated?: () => void;
  readonly trigger?: React.ReactNode;
}

export function CreateSegmentDialog({ onSegmentCreated, trigger }: CreateSegmentDialogProps) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<'STATIC' | 'DYNAMIC'>('STATIC');
  const [stage, setStage] = React.useState('REPEAT_CUSTOMER');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError('');

    try {
      await fetchApiData('/admin/crm/segments', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          segmentType: type,
          ...(type === 'DYNAMIC'
            ? {
                ruleDefinition: {
                  all: [{ field: 'lifecycleStage', operator: 'EQ', value: stage }],
                },
              }
            : {}),
        }),
      });

      setName('');
      setType('STATIC');
      setStage('REPEAT_CUSTOMER');
      setOpen(false);
      onSegmentCreated?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Segment could not be created.');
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
              Create Segment
            </Button>
          }
        />
      )}
      <DialogContent className="sm:max-w-md p-5 sm:p-6">
        <DialogHeader className="border-b pb-3 mb-2">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
              <UsersRound className="size-4" />
            </span>
            Create Customer Segment
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Build reusable static groups or validated rule-based audiences.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {error ? <p className="text-xs text-destructive">{error}</p> : null}

          <div className="space-y-1.5">
            <Label htmlFor="create-segment-name" className="text-xs font-medium">
              Segment Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="create-segment-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. VIP Repeat Buyers"
              required
              autoFocus
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-segment-type" className="text-xs font-medium">
              Segment Type
            </Label>
            <NativeSelect
              id="create-segment-type"
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
              className="h-9 text-xs"
            >
              <NativeSelectOption value="STATIC">
                Static (Manual operator membership)
              </NativeSelectOption>
              <NativeSelectOption value="DYNAMIC">
                Dynamic (Rule-based automatic audience)
              </NativeSelectOption>
            </NativeSelect>
          </div>

          {type === 'DYNAMIC' ? (
            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
              <Label htmlFor="create-segment-stage" className="text-xs font-medium">
                Target Lifecycle Stage Rule
              </Label>
              <NativeSelect
                id="create-segment-stage"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className="h-9 text-xs"
              >
                {[
                  'NEW_CONTACT',
                  'PROSPECT',
                  'ENGAGED_PROSPECT',
                  'FIRST_TIME_BUYER',
                  'REPEAT_CUSTOMER',
                  'LOYAL_CUSTOMER',
                  'INACTIVE_CUSTOMER',
                  'RE_ENGAGED_CUSTOMER',
                ].map((val) => (
                  <NativeSelectOption key={val} value={val}>
                    {val.replaceAll('_', ' ')}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <p className="text-[11px] text-muted-foreground pt-1">
                Dynamic rules are compiled to bounded parameterized PostgreSQL queries.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground">
              Members are added explicitly by operators from customer profiles or directory bulk
              actions.
            </div>
          )}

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
              disabled={saving || !name.trim()}
              className="h-9 text-xs"
            >
              {saving ? 'Creating…' : 'Create Segment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
