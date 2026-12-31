'use client';

import { CalendarClock, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type {
  AgentAvailabilityView,
  ConversationSummary,
  FollowUpView,
} from '@maevelle/contracts/messaging';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import * as api from './api';
import { formatLocalDateTime, getFollowUpPresets } from './format';

export type FollowUpFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: readonly AgentAvailabilityView[];
  onSaved: () => Promise<void>;
} & ({ mode: 'create'; item?: undefined } | { mode: 'edit'; item: FollowUpView });

/**
 * Shared create/edit dialog for conversation follow-ups so scheduling and
 * rescheduling reuse identical fields, presets, validation, and mobile scrolling.
 */
export function FollowUpFormDialog(props: FollowUpFormDialogProps) {
  const { open, onOpenChange, agents, onSaved, mode } = props;
  const editingItem = mode === 'edit' ? props.item : undefined;

  const [conversations, setConversations] = useState<readonly ConversationSummary[]>([]);
  const [conversationSearch, setConversationSearch] = useState('');
  const [conversationState, setConversationState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [retry, setRetry] = useState(0);
  const [conversationId, setConversationId] = useState(editingItem?.conversationId ?? '');
  const [responsibleId, setResponsibleId] = useState(
    editingItem?.responsibleMembershipId ?? agents[0]?.membershipId ?? '',
  );
  const [dueAt, setDueAt] = useState(
    editingItem?.dueAt ? formatLocalDateTime(new Date(editingItem.dueAt)) : '',
  );
  const [note, setNote] = useState(editingItem?.note ?? '');
  const [busy, setBusy] = useState(false);
  const presets = useMemo(() => getFollowUpPresets(), []);

  useEffect(() => {
    if (!open || mode !== 'create') return;
    const controller = new AbortController();
    setConversationState('loading');
    const timer = setTimeout(
      () => {
        const search = conversationSearch.trim();
        void api
          .listConversations(
            { sort: 'newest', ...(search ? { search } : {}) },
            undefined,
            controller.signal,
          )
          .then((page) => {
            if (controller.signal.aborted) return;
            setConversations(page.data);
            setConversationState('ready');
          })
          .catch(() => {
            if (!controller.signal.aborted) setConversationState('error');
          });
      },
      conversationSearch ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, mode, conversationSearch, retry]);

  useEffect(() => {
    if (!open) return;
    if (mode === 'create' && !dueAt && presets[1]) {
      setDueAt(presets[1].value);
    }
  }, [open, mode, dueAt, presets]);

  useEffect(() => {
    if (open && !responsibleId && agents[0]) {
      setResponsibleId(agents[0].membershipId);
    }
  }, [open, responsibleId, agents]);

  async function submit() {
    if ((mode === 'create' && !conversationId) || !responsibleId || !dueAt) return;
    setBusy(true);
    try {
      if (mode === 'edit' && editingItem) {
        await api.updateFollowUp(editingItem.id, editingItem.version, {
          responsibleMembershipId: responsibleId,
          dueAt: new Date(dueAt).toISOString(),
          note: note.trim() || null,
        });
        toast.add({ title: 'Follow-up updated', type: 'success' });
      } else {
        await api.createFollowUp(conversationId, {
          responsibleMembershipId: responsibleId,
          dueAt: new Date(dueAt).toISOString(),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        toast.add({ title: 'Follow-up scheduled', type: 'success' });
      }
      await onSaved();
    } catch (error) {
      toast.add({
        title: mode === 'edit' ? 'Could not update follow-up' : 'Could not schedule follow-up',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === 'edit' ? 'Edit & Reschedule Follow-up' : 'Schedule Follow-up Reminder'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'edit'
              ? 'Update ownership, due time, or operational notes.'
              : 'Assign an actionable reminder linked to a customer conversation.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {mode === 'create' ? (
            <div className="space-y-1.5 text-sm">
              <label htmlFor="follow-up-conversation" className="font-medium">
                Linked conversation
              </label>
              <SearchInput
                aria-label="Search conversations"
                placeholder="Search customer, order, or message…"
                value={conversationSearch}
                onChange={(value) => {
                  setConversationId('');
                  setConversationSearch(value);
                }}
                className="h-9 text-xs"
              />
              <NativeSelect
                id="follow-up-conversation"
                value={conversationId}
                disabled={conversationState !== 'ready' || !conversations.length}
                onChange={(event) => setConversationId(event.target.value)}
              >
                <NativeSelectOption value="">
                  {conversationState === 'loading'
                    ? 'Loading conversations…'
                    : conversations.length
                      ? 'Choose a conversation'
                      : 'No matching conversations'}
                </NativeSelectOption>
                {conversations.map((conversation) => (
                  <NativeSelectOption key={conversation.id} value={conversation.id}>
                    {conversation.contact.displayName ?? conversation.channel.name} (
                    {conversation.channel.kind.toLowerCase()})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {conversationState === 'error' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRetry((value) => value + 1)}
                >
                  Retry loading conversations
                </Button>
              ) : null}
            </div>
          ) : null}

          {agents.length ? (
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Responsible staff</span>
              <NativeSelect
                value={responsibleId}
                onChange={(event) => setResponsibleId(event.target.value)}
              >
                {agents.map((agent) => (
                  <NativeSelectOption key={agent.membershipId} value={agent.membershipId}>
                    {agent.displayName} ({agent.effectiveStatus.toLowerCase()})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ) : (
            <p className="rounded-lg border border-warning/35 bg-warning/10 p-2.5 text-xs text-warning">
              No eligible staff members are available to assign.
            </p>
          )}

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Quick presets</span>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  variant={dueAt === preset.value ? 'secondary' : 'outline'}
                  size="xs"
                  onClick={() => setDueAt(preset.value)}
                  className="text-xs"
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Due date &amp; time</span>
            <Input
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              className="font-mono text-xs tabular-nums"
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Note</span>
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. Call customer back about courier delivery update…"
              rows={3}
            />
          </label>
        </div>

        <DialogFooter className="gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {mode === 'edit' ? 'Close' : 'Cancel'}
          </Button>
          <Button
            disabled={(mode === 'create' && !conversationId) || !responsibleId || !dueAt || busy}
            onClick={() => void submit()}
            className="gap-1.5"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <CalendarClock className="size-4" />}
            {mode === 'edit' ? 'Save changes' : 'Schedule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
