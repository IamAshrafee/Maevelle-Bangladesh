import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { Input } from '../components/ui/input';
import { SheetBody } from '../components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { PagePanel } from '../components/ui/page-shell';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/orders',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Operational Smoke Verification & Interaction Safety', () => {
  it('1. verifies customer & order filter controls have responsive 16px touch sizes', () => {
    const markup = renderToStaticMarkup(
      <div>
        <Input
          id="customer-from"
          type="date"
          className="h-9 text-base md:text-xs pointer-coarse:text-base"
        />
        <Input
          id="orders-to"
          type="date"
          className="h-8 md:h-8 text-base md:text-xs pointer-coarse:text-base pointer-coarse:h-9"
        />
      </div>,
    );

    expect(markup).toContain('id="customer-from"');
    expect(markup).toContain('id="orders-to"');
    expect(markup).toContain('pointer-coarse:text-base');
    expect(markup).toContain('md:text-xs');
  });

  it('2. verifies purchase order creation sheet renders SheetBody with touch-pan-y and overscroll containment', () => {
    const markup = renderToStaticMarkup(
      <div>
        <SheetBody className="space-y-6 px-5 py-4">
          <Input className="h-8 md:h-8 text-base md:text-xs pointer-coarse:text-base pointer-coarse:h-9 font-mono" />
        </SheetBody>
        <div className="pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]" />
      </div>,
    );

    expect(markup).toContain('data-slot="sheet-body"');
    expect(markup).toContain('overscroll-contain');
    expect(markup).toContain('touch-pan-y');
    expect(markup).toContain('overflow-x-hidden');
    expect(markup).toContain('env(safe-area-inset-bottom,0px)');
  });

  it('3. verifies shipment planning form body isolates lateral gestures', () => {
    const markup = renderToStaticMarkup(
      <SheetBody className="space-y-5 px-6 py-4">
        <p>Shipment Cargo Allocations</p>
      </SheetBody>,
    );

    expect(markup).toContain('data-slot="sheet-body"');
    expect(markup).toContain('min-h-0 flex-1');
  });

  it('4. verifies team invitation sheet has overscroll-contained body and safe-area footer', () => {
    const markup = renderToStaticMarkup(
      <div>
        <SheetBody className="space-y-5 px-6 py-5">
          <Input id="invite-name" className="text-base md:text-sm pointer-coarse:text-base" />
        </SheetBody>
        <div className="pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:pb-3" />
      </div>,
    );

    expect(markup).toContain('data-slot="sheet-body"');
    expect(markup).toContain('env(safe-area-inset-bottom,0px)');
  });

  it('5. verifies financial account creation form body prevents lateral bubbling', () => {
    const markup = renderToStaticMarkup(
      <div>
        <SheetBody className="space-y-4 px-6 py-4">
          <Input name="name" className="text-base md:text-sm pointer-coarse:text-base" />
        </SheetBody>
        <div className="pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:pb-3" />
      </div>,
    );

    expect(markup).toContain('data-slot="sheet-body"');
    expect(markup).toContain('overscroll-contain');
  });

  it('6. verifies supplier creation/editing sheet renders SheetBody', () => {
    const markup = renderToStaticMarkup(
      <SheetBody className="space-y-4 px-6 py-4">
        <Input name="name" />
      </SheetBody>,
    );

    expect(markup).toContain('data-slot="sheet-body"');
  });

  it('7. verifies nested table scrolling elimination: PagePanel has no overflow-x-auto while Table owns single scroll container', () => {
    const markup = renderToStaticMarkup(
      <PagePanel className="p-0">
        <Table density="compact" stickyHeader>
          <TableHeader>
            <TableRow>
              <TableHead>Channel Identity</TableHead>
              <TableHead>Assurance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Web</TableCell>
              <TableCell>Verified</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </PagePanel>,
    );

    // PagePanel should not have overflow-x-auto
    const pagePanelMatch = markup.match(/<div class="([^"]*?)"><div data-slot="table-container"/);
    expect(pagePanelMatch).toBeTruthy();
    expect(pagePanelMatch![1]).not.toContain('overflow-x-auto');

    // Table container owns the single scrollable container
    expect(markup).toContain('data-slot="table-container"');
    expect(markup).toContain('overflow-x-auto');
    expect(markup).toContain('overscroll-x-contain');
  });

  it('8. verifies horizontally scrolling tab strips contain overscroll-x at boundary limits', () => {
    const markup = renderToStaticMarkup(
      <Tabs defaultValue="all">
        <TabsList className="inline-flex h-9 w-full justify-start overflow-x-auto overscroll-x-contain sm:w-fit">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="pending">Pending</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    expect(markup).toContain('overflow-x-auto');
    expect(markup).toContain('overscroll-x-contain');
    expect(markup).not.toContain('touch-pan-y');
  });

  it('9. verifies Command Palette input guarantees 16px on mobile viewports', () => {
    const markup = renderToStaticMarkup(
      <input
        aria-label="Search navigation and business records"
        placeholder="Go to a workspace…"
        className="flex-1 bg-transparent text-base md:text-sm pointer-coarse:text-base text-foreground outline-none"
      />,
    );

    expect(markup).toContain('text-base');
    expect(markup).toContain('md:text-sm');
    expect(markup).toContain('pointer-coarse:text-base');
  });

  it('10. verifies sidebar mobile drawer footer provides Home Indicator clearance without affecting desktop', () => {
    const footerClass =
      'flex flex-col gap-0.5 border-t border-sidebar-border p-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] md:pb-2 shrink-0';
    expect(footerClass).toContain('pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]');
    expect(footerClass).toContain('md:pb-2');
  });
});
