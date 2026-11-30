'use client';

import * as React from 'react';
import { Check, Layers, Pencil, Power, PowerOff, X } from 'lucide-react';
import { StatusBadge } from '@/components/status-badge';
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
import { NativeSelect } from '@/components/ui/native-select';
import { humanizeFinanceCode, type ExpenseCategoryDto } from '@/lib/finance/types';

export interface ManageCategoriesDialogProps {
  readonly open: boolean;
  readonly categories: readonly ExpenseCategoryDto[];
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreateCategory: (data: {
    code: string;
    name: string;
    classification: string;
  }) => Promise<void>;
  readonly onUpdateCategory: (
    id: string,
    data: { name?: string; status?: 'ACTIVE' | 'INACTIVE'; classification?: string },
  ) => Promise<void>;
}

export function ManageCategoriesDialog({
  open,
  categories,
  busy,
  onOpenChange,
  onCreateCategory,
  onUpdateCategory,
}: ManageCategoriesDialogProps) {
  const [tab, setTab] = React.useState<'list' | 'add'>('list');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');

  // Add category state
  const [name, setName] = React.useState('');
  const [code, setCode] = React.useState('');
  const [classification, setClassification] = React.useState('OPERATING');

  const startEdit = (cat: ExpenseCategoryDto) => {
    setEditingId(cat.id);
    setEditName(cat.name);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName('');
  };

  const saveEdit = async (cat: ExpenseCategoryDto) => {
    if (!editName.trim() || editName.trim() === cat.name) {
      cancelEdit();
      return;
    }
    await onUpdateCategory(cat.id, { name: editName.trim() });
    cancelEdit();
  };

  const toggleStatus = async (cat: ExpenseCategoryDto) => {
    const nextStatus = cat.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await onUpdateCategory(cat.id, { status: nextStatus });
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;
    await onCreateCategory({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      classification,
    });
    setName('');
    setCode('');
    setTab('list');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col p-0 gap-0">
        <DialogHeader className="shrink-0 border-b border-border px-5 py-4 text-left">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="flex items-center gap-2">
                <Layers className="size-5 text-primary" /> Expense Categories
              </DialogTitle>
              <DialogDescription>
                Organize obligations into standardized accounting buckets.
              </DialogDescription>
            </div>
            <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  tab === 'list' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
                }`}
                onClick={() => setTab('list')}
              >
                Categories ({categories.length})
              </button>
              <button
                type="button"
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  tab === 'add' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground'
                }`}
                onClick={() => setTab('add')}
              >
                + Add New
              </button>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">
          {tab === 'list' ? (
            <div className="space-y-2">
              <div className="divide-y divide-border/60 rounded-xl border border-border bg-card">
                {categories.map((cat) => {
                  const isEditing = editingId === cat.id;
                  const isActive = cat.status === 'ACTIVE';

                  return (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between gap-3 p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <Input
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="h-7 text-xs bg-background"
                              autoFocus
                            />
                            <Button
                              size="sm"
                              variant="ghost"
                              className="size-7 p-0"
                              onClick={() => saveEdit(cat)}
                              disabled={busy}
                            >
                              <Check className="size-3.5 text-success" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="size-7 p-0"
                              onClick={cancelEdit}
                            >
                              <X className="size-3.5 text-muted-foreground" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground text-sm">
                              {cat.name}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                              {cat.code}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              · {humanizeFinanceCode(cat.classification)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <StatusBadge status={cat.status} />

                        {!isEditing ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="size-7 p-0 text-muted-foreground hover:text-foreground"
                            onClick={() => startEdit(cat)}
                            title="Rename category"
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        ) : null}

                        <Button
                          size="sm"
                          variant="ghost"
                          className={`size-7 p-0 ${
                            isActive
                              ? 'text-muted-foreground hover:text-destructive'
                              : 'text-success hover:text-success'
                          }`}
                          onClick={() => toggleStatus(cat)}
                          disabled={busy}
                          title={isActive ? 'Deactivate category' : 'Reactivate category'}
                        >
                          {isActive ? (
                            <PowerOff className="size-3.5" />
                          ) : (
                            <Power className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <form onSubmit={handleAddSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">
                  Category Name <span className="text-destructive">*</span>
                </label>
                <Input
                  placeholder="Marketing & Ads, Office Rent, Utilities…"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!code) {
                      setCode(
                        e.target.value
                          .trim()
                          .toUpperCase()
                          .replace(/[^A-Z0-9]+/g, '_')
                          .slice(0, 30),
                      );
                    }
                  }}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-foreground">
                  Code <span className="text-destructive">*</span>
                </label>
                <Input
                  className="font-mono text-xs uppercase"
                  placeholder="MARKETING_ADS"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-medium text-foreground">Classification</label>
                <NativeSelect
                  className="w-full bg-card"
                  value={classification}
                  onChange={(e) => setClassification(e.target.value)}
                >
                  <option value="OPERATING">Operating Expense (OpEx)</option>
                  <option value="COST_OF_GOODS">Cost of Goods / Landed Cost</option>
                  <option value="CAPITAL">Capital Expenditure (CapEx)</option>
                  <option value="ADMINISTRATIVE">Administrative</option>
                  <option value="MARKETING">Marketing & Acquisition</option>
                </NativeSelect>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setTab('list')}>
                  Back to List
                </Button>
                <Button type="submit" disabled={busy || !name.trim() || !code.trim()}>
                  {busy ? 'Creating…' : 'Create Category'}
                </Button>
              </div>
            </form>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-end border-t border-border bg-card/50 px-5 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
