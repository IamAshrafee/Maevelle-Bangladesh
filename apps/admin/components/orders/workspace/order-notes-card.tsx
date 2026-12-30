'use client';

import { useState } from 'react';
import { Loader2, MessageSquare, Send } from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { fetchApiData } from '@/lib/api';

import { formatOrderDateTime } from './order-formatters';
import { InfoHint } from './info-hint';

interface OrderNotesCardProps {
  readonly order: OrderWorkspaceDto;
  readonly onUpdated: () => void;
}

export function OrderNotesCard({ order, onUpdated }: OrderNotesCardProps) {
  const [body, setBody] = useState('');
  const [noteType, setNoteType] = useState<'INTERNAL' | 'CUSTOMER_VISIBLE'>('INTERNAL');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteType, body: trimmed }),
      });
      setBody('');
      toast.add({
        title: noteType === 'INTERNAL' ? 'Internal note added' : 'Customer-visible note added',
        type: 'success',
      });
      onUpdated();
    } catch (caught) {
      toast.add({
        title: 'Could not save note',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="section-notes"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="notes-heading"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
        <div className="flex items-center gap-2">
          <MessageSquare className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="notes-heading" className="text-sm font-semibold text-foreground">
            Operational Notes
          </h2>
          {order.notes.length > 0 ? (
            <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">
              {order.notes.length}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="space-y-4 p-5">
        {order.permissions.canManageOrders ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
            <Textarea
              id="new-order-note-input"
              value={body}
              onChange={(e) => setBody(e.target.value.slice(0, 4000))}
              placeholder="Add an operator note (call outcome, packing instruction, delivery preference)..."
              rows={2}
              aria-label="New operational note"
              className="resize-none text-xs"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <NativeSelect
                  aria-label="Note visibility"
                  value={noteType}
                  onChange={(e) => setNoteType(e.target.value as 'INTERNAL' | 'CUSTOMER_VISIBLE')}
                  className="h-8 w-auto text-xs"
                >
                  <option value="INTERNAL">Internal staff only</option>
                  <option value="CUSTOMER_VISIBLE">Customer visible</option>
                </NativeSelect>
                <InfoHint text="Internal notes are strictly for staff. Customer-visible notes may be shown in customer communications." />
              </div>
              <Button type="submit" size="sm" disabled={submitting || !body.trim()}>
                {submitting ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Add Note
              </Button>
            </div>
          </form>
        ) : null}

        {order.notes.length > 0 ? (
          <ul className="space-y-3 border-t border-border pt-4">
            {order.notes.map((note) => (
              <li
                key={note.id}
                className="space-y-1 border-b border-border/60 pb-3 text-xs last:border-0 last:pb-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-medium ${
                        note.noteType === 'CUSTOMER_VISIBLE'
                          ? 'border-info/35 bg-info/10 text-info'
                          : 'border-border bg-muted text-muted-foreground'
                      }`}
                    >
                      {note.noteType === 'CUSTOMER_VISIBLE' ? 'Customer' : 'Internal'}
                    </Badge>
                    <span className="font-medium text-foreground">
                      {note.authorName ?? 'Staff operator'}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {formatOrderDateTime(note.createdAt)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-foreground/90">
                  {note.body}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs italic text-muted-foreground">No notes recorded yet.</p>
        )}
      </div>
    </section>
  );
}
