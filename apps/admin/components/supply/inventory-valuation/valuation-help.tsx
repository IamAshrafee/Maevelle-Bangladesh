'use client';

import { BookOpen } from 'lucide-react';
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

const guides = {
  queue: {
    title: 'How to find stock that needs valuation',
    description: 'Find the stock position and open its source evidence.',
    steps: [
      'Search by SKU, product name, or warehouse. Select a condition to narrow the results.',
      'Check the warehouse and condition before opening a row. A SKU can appear in several locations.',
      'Compare On hand, Valued, and Unvalued. Open the position to review the original additions and follow the stock movement history.',
      'Select up to 50 stock positions and choose Review selected to work through them with individual amounts and evidence.',
      'Use History and Finance review to find posted valuations. Select Awaiting Finance review to find cases that still need an accounting decision.',
    ],
  },
  position: {
    title: 'How to review stock valuation evidence',
    description: 'Trace the stock and gather the cost evidence a costing operator needs.',
    steps: [
      'Check the SKU, warehouse, condition, and current unvalued quantity.',
      'Compare the quantity originally added with the quantity traced here. Use Inventory movement history to investigate stock whose source is still unclear.',
      'Gather the matching invoice or opening-stock schedule and share it with the person responsible for costing. If you started from System Integrity, keep the finding open or mark it Investigating while gathering evidence.',
      'With posting access, enter the documented cost and review the units and amount before posting. If the result is interrupted, use Check posting status to recover the receipt.',
      'Use valuation history to check verification, retry a failed check, or correct an eligible valuation. Send moved or consumed stock, or documented zero cost, to Finance review.',
      'For a pending source, enter the total for all its unresolved units. For a correction, enter the replacement total for the original valuation. Finance chooses the reporting month and treatment, previews every effect, and posts the reviewed costs.',
      'Open Costing, then Cost adjustments and losses to see posted inventory, sales, and loss effects by month. Recording an external accounting reference alone does not apply costs inside Maevelle.',
    ],
  },
} as const;

export function ValuationHelp({ page }: { page: keyof typeof guides }) {
  const guide = guides[page];
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        <BookOpen aria-hidden="true" /> How to use this page
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="pr-7">
          <DialogTitle>{guide.title}</DialogTitle>
          <DialogDescription>{guide.description}</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-3 pl-5">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="rounded-lg bg-muted p-3 text-muted-foreground">
          Operators with posting access can review and post documented costs for traced units. Use
          Inventory Adjustments when the physical count needs correcting.
        </p>
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
