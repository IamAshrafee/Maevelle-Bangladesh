'use client';

import * as React from 'react';
import { ClipboardPaste, Sparkles, X } from 'lucide-react';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { parseSocialOrderMessage, type ParsedSocialOrder } from './types';

interface SmartPastePanelProps {
  readonly onApply: (parsed: ParsedSocialOrder) => void;
  readonly disabled?: boolean;
}

export function SmartPastePanel({ onApply, disabled = false }: SmartPastePanelProps) {
  const [open, setOpen] = React.useState(false);
  const [rawText, setRawText] = React.useState('');

  const parsed = React.useMemo(() => parseSocialOrderMessage(rawText), [rawText]);
  const hasAny = Boolean(parsed.name || parsed.phone || parsed.address || parsed.geographyNodeId);

  function handleApply() {
    if (!hasAny) return;
    onApply(parsed);
    setRawText('');
    setOpen(false);
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="gap-1.5 text-xs"
      >
        <ClipboardPaste className="size-3.5 text-primary" aria-hidden="true" />
        <span>{open ? 'Hide message parser' : 'Paste FB / WA order'}</span>
      </Button>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="smart-paste"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={ADMIN_MOTION.panel}
            className="overflow-hidden"
          >
            <div className="space-y-3 rounded-xl border border-primary/25 bg-primary-subtle/25 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Smart paste from Messenger / WhatsApp</span>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close smart paste"
                  className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>

              <Textarea
                rows={4}
                value={rawText}
                onChange={(event) => setRawText(event.target.value)}
                placeholder={'Example:\nName: Nusrat Jahan\nPhone: ০১৭১২৩৪৫৬৭৮\nAddress: House 12, Road 4, Dhanmondi, Dhaka\nNote: Call before arriving'}
                className="bg-card text-xs"
              />

              {hasAny ? (
                <div className="grid gap-1.5 rounded-lg border border-border bg-card p-2.5 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">Name: </span>
                    <span className="font-medium text-foreground">{parsed.name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Phone: </span>
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {parsed.phone || '—'}
                    </span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground">Address: </span>
                    <span className="font-medium text-foreground">{parsed.address || '—'}</span>
                  </div>
                  {parsed.geographyNodeLabel ? (
                    <div>
                      <span className="text-muted-foreground">Area: </span>
                      <span className="font-medium text-primary">{parsed.geographyNodeLabel}</span>
                    </div>
                  ) : null}
                  {parsed.note ? (
                    <div>
                      <span className="text-muted-foreground">Note: </span>
                      <span className="font-medium text-foreground">{parsed.note}</span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                  Bangla numerals &amp; Dhaka/Outside keywords are detected automatically.
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setRawText('')}
                    disabled={!rawText}
                  >
                    Clear
                  </Button>
                  <Button type="button" size="sm" onClick={handleApply} disabled={!hasAny}>
                    Apply to order
                  </Button>
                </div>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
