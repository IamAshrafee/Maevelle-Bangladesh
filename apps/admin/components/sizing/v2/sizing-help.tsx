'use client';

import { CheckCircle2, CircleHelp, Layers, Lightbulb, Ruler, Sparkles, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * Compact, accessible contextual help tooltip using the Admin Base UI Tooltip primitive.
 */
export function SizingHelpTooltip({
  content,
  label = 'More information',
  side = 'top',
}: {
  readonly content: string;
  readonly label?: string;
  readonly side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className="inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        }
      >
        <CircleHelp className="size-3.5" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side={side} className="max-w-xs leading-relaxed">
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

const EXAMPLES = [
  {
    title: "Women's Shirt / Kurti",
    basis: 'Garment · inch',
    detail: 'Single "Size Chart" section (Per size: S–XXL) with Bust, Waist, Shoulder, Length, Sleeve. Shoppers can toggle in ↔ cm.',
  },
  {
    title: '3-Piece Suit (Kameez + Bottom + Dupatta)',
    basis: 'Multi-section',
    detail: 'Add "Kameez" (Per size), "Bottom" (Per size), and "Dupatta" (Fixed: 2.5 m × 1.0 m shared across all sizes).',
  },
  {
    title: 'Abaya (Length 50–60)',
    basis: 'Garment · inch',
    detail: 'Match against an "Abaya Length" option axis automatically. Shows "Size & Fit Guide" right next to the length chips on PDP.',
  },
  {
    title: 'Rings / Hairbands / Jewelry',
    basis: 'Product · mm or cm',
    detail: 'Use mm for ring inner diameter or cm for head circumference/bracelets. Sections in mm or m keep their natural unit without in/cm toggling.',
  },
  {
    title: 'Hairpins, Bags, Earrings, Nail Glue',
    basis: 'No guide needed',
    detail: 'Keep "Expects guide" turned OFF on the category (or choose "No size guide" on the product). No warnings will appear.',
  },
];

const CELL_EXAMPLES = [
  ['38', 'Exact measurement → 38 in'],
  ['36-38', 'Range measurement → 36–38 in'],
  ['~38', 'Approximate → ≈38 in'],
  ['38" / 96 cm', 'Trailing units stripped automatically on save or paste'],
  ['UK 8 / 5\'4"–5\'7"', 'Use a Text / Label column for non-numeric info'],
  ['Excel / Sheets paste', 'Copy a block of cells and paste into the top-left cell'],
];

const ATTENTION_LEGEND = [
  {
    code: 'MISSING GUIDE',
    tone: 'bg-destructive/15 text-destructive',
    meaning: 'Product belongs to a category with "Expects guide" ON (or points to an archived/draft guide). Assign or publish a guide.',
  },
  {
    code: 'AMBIGUOUS MATCH',
    tone: 'bg-destructive/15 text-destructive',
    meaning: 'A product size (e.g. "2XL") matches more than one row in the guide. Edit duplicate labels/aliases.',
  },
  {
    code: 'UNMATCHED SIZE',
    tone: 'bg-warning/15 text-warning',
    meaning: 'A product offers a size that has no matching row in its guide. Add the missing row or alias.',
  },
  {
    code: 'UNPUBLISHED CHANGES',
    tone: 'bg-warning/15 text-warning',
    meaning: 'You saved draft edits, but shoppers still see the previous live version. Click Review & Publish.',
  },
  {
    code: 'EMPTY SECTION',
    tone: 'bg-destructive/15 text-destructive',
    meaning: 'A live guide contains a section with zero columns or rows. Add measurements and republish.',
  },
];

/**
 * Reusable "How it works" trigger + slide-over guide sheet with real examples and cheatsheets.
 */
export function SizingHowToButton({
  size = 'sm',
  variant = 'outline',
}: {
  readonly size?: 'sm' | 'default';
  readonly variant?: 'outline' | 'ghost' | 'secondary';
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <CircleHelp className="size-4" aria-hidden="true" />
        <span>How it works</span>
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="border-b border-border px-5 py-4 text-left">
            <SheetTitle className="flex items-center gap-2">
              <Ruler className="size-4 text-primary" aria-hidden="true" />
              How Sizing &amp; Fit Works
            </SheetTitle>
            <SheetDescription>
              One reusable concept — <strong className="text-foreground">Size Guides</strong> — shared across categories, products, and the Storefront.
            </SheetDescription>
          </SheetHeader>

          <SheetBody className="space-y-6 px-5 py-5 text-sm">
            {/* 3-Step Workflow */}
            <section className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                Simple 3-Step Workflow
              </h3>
              <ol className="space-y-2.5">
                {[
                  [
                    '1. Create a Size Guide',
                    'Start from a template (Shirt, Kurti, 3-Piece, Abaya, Footwear, Ring, etc.) and enter real measurements. Edits autosave as a draft until you click Review & Publish.',
                  ],
                  [
                    '2. Set Category Defaults',
                    'Assign one default guide to a category (e.g. "Tops"). Sub-categories inherit it automatically unless overridden. Turn off "Expects guide" for non-sized items.',
                  ],
                  [
                    '3. Fine-tune on Products (optional)',
                    'Products inherit their category guide by default. On any product, you can pick a different guide, hide it, override the matched option axis, or add a Fit badge and Model note.',
                  ],
                ].map(([title, desc]) => (
                  <li key={title} className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{desc}</p>
                  </li>
                ))}
              </ol>
            </section>

            {/* Real Fashion Examples */}
            <section className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Lightbulb className="size-3.5 text-primary" aria-hidden="true" />
                Real Examples
              </h3>
              <div className="space-y-2">
                {EXAMPLES.map((ex) => (
                  <div key={ex.title} className="rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">{ex.title}</p>
                      <Badge variant="secondary" className="text-[10px]">
                        {ex.basis}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{ex.detail}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Cell Entry Formats */}
            <section className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Layers className="size-3.5 text-primary" aria-hidden="true" />
                Entering Measurements
              </h3>
              <div className="overflow-hidden rounded-lg border border-border">
                <dl className="divide-y divide-border text-xs">
                  {CELL_EXAMPLES.map(([input, result]) => (
                    <div key={input} className="grid grid-cols-[10rem_1fr] gap-2 px-3 py-2">
                      <dt className="font-mono font-medium text-foreground">{input}</dt>
                      <dd className="text-muted-foreground">{result}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="flex items-start gap-2 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                <span>
                  Common fashion labels match automatically across products and guides — e.g.{' '}
                  <span className="font-mono text-foreground">2XL ↔ XXL</span>,{' '}
                  <span className="font-mono text-foreground">Free Size ↔ One Size</span>, and{' '}
                  <span className="font-mono text-foreground">M（56-58cm） → M</span>. Add extra
                  names on any row if needed.
                </span>
              </p>
            </section>

            {/* Attention Codes */}
            <section className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <TriangleAlert className="size-3.5 text-warning" aria-hidden="true" />
                Needs Attention Badges
              </h3>
              <div className="space-y-2">
                {ATTENTION_LEGEND.map((item) => (
                  <div key={item.code} className="flex items-start gap-2.5 text-xs">
                    <Badge variant="secondary" className={`shrink-0 text-[10px] ${item.tone}`}>
                      {item.code}
                    </Badge>
                    <p className="leading-5 text-muted-foreground">{item.meaning}</p>
                  </div>
                ))}
              </div>
            </section>
          </SheetBody>

          <SheetFooter className="border-t border-border px-5 py-3 sm:flex-row sm:justify-end">
            <Button size="sm" onClick={() => setOpen(false)}>
              Got it
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
