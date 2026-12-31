'use client';

import { Smile } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const EMOJI_GROUPS: readonly { readonly label: string; readonly items: readonly string[] }[] = [
  {
    label: 'Friendly',
    items: ['😊', '👋', '🙏', '❤️', '🥰', '✨', '👍', '🤝'],
  },
  {
    label: 'Support & Orders',
    items: ['✅', '📦', '🚚', '🧾', '💳', '⏱️', '📞', '📍'],
  },
  {
    label: 'Reactions',
    items: ['😄', '😍', '🎉', '🔥', '💯', '😮', '😔', '🙏'],
  },
];

export function EmojiQuickPicker({
  disabled,
  onSelect,
}: {
  disabled?: boolean | undefined;
  onSelect: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label="Insert emoji"
            title="Insert emoji"
          />
        }
      >
        <Smile className="size-4" />
      </PopoverTrigger>
      <PopoverContent className="w-[min(17.5rem,calc(100vw-1.5rem))] p-2.5" align="start">
        <div className="space-y-2.5">
          {EMOJI_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {group.label}
              </p>
              <div className="grid grid-cols-8 gap-0.5">
                {group.items.map((emoji, index) => (
                  <button
                    key={`${group.label}-${index}`}
                    type="button"
                    onClick={() => {
                      onSelect(emoji);
                      setOpen(false);
                    }}
                    className="grid size-8 place-items-center rounded-lg text-lg transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Insert ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
