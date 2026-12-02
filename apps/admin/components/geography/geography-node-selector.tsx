'use client';

import * as React from 'react';
import { Check, ChevronsUpDown, Loader2, MapPin, Search, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchApiData } from '@/lib/api';
import { checkoutDeliveryAreas } from '@maevelle/contracts';
import type { GeographyNodeOption } from './types';

const commonAreas: readonly GeographyNodeOption[] = Object.values(checkoutDeliveryAreas).map(
  ({ id, label }) => ({ id, name: label, localName: null, parentName: null, nodeType: 'OTHER' }),
);

interface GeographyNodeSelectorProps {
  readonly value: string | null;
  readonly onSelect: (node: GeographyNodeOption | null) => void;
  readonly initialNode?: GeographyNodeOption | null;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly deliveryAddress?: boolean;
}

export function GeographyNodeSelector({
  value,
  onSelect,
  initialNode = null,
  placeholder = 'Search by division, district, city, or thana…',
  disabled = false,
  deliveryAddress = false,
}: GeographyNodeSelectorProps) {
  const [open, setOpen] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [results, setResults] = React.useState<readonly GeographyNodeOption[]>([]);
  const [selected, setSelected] = React.useState<GeographyNodeOption | null>(initialNode);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const resultsId = React.useId();

  // Sync internal selected state if value changes externally
  React.useEffect(() => {
    if (!value) {
      setSelected(null);
    } else if (initialNode && initialNode.id === value) {
      setSelected(initialNode);
    }
  }, [value, initialNode]);

  // Search API with debounce
  React.useEffect(() => {
    if (!open) return;

    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const query = searchTerm.trim();
        const data = await fetchApiData<readonly GeographyNodeOption[]>(
          `/admin/geography/search${query ? `?q=${encodeURIComponent(query)}` : ''}`,
        );
        if (active) {
          const matches = data ?? [];
          if (deliveryAddress) {
            const common = commonAreas.filter(({ name }) =>
              name.toLowerCase().includes(query.toLowerCase()),
            );
            setResults([
              ...common,
              ...matches.filter(
                (node) =>
                  !['COUNTRY', 'DIVISION', 'OTHER'].includes(node.nodeType) &&
                  !common.some(({ id }) => id === node.id),
              ),
            ]);
          } else setResults(matches);
        }
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchTerm, open, deliveryAddress]);

  // Close on outside click
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [open]);

  function handleSelectNode(node: GeographyNodeOption) {
    setSelected(node);
    onSelect(node);
    setOpen(false);
    setSearchTerm('');
  }

  function handleClear() {
    setSelected(null);
    onSelect(null);
    setSearchTerm('');
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={open ? resultsId : undefined}
          onClick={() => setOpen((prev) => !prev)}
          className="min-w-0 flex-1 justify-between"
        >
          <div className="flex items-center gap-2 min-w-0 overflow-hidden">
            <MapPin className="size-3.5 text-primary shrink-0" />
            {selected ? (
              <div className="flex items-center gap-1.5 truncate">
                <span className="font-medium text-foreground truncate">{selected.name}</span>
                {selected.nodeType && (
                  <Badge variant="secondary" className="text-[10px] h-4 px-1 shrink-0 uppercase">
                    {selected.nodeType.replace(/_/g, ' ')}
                  </Badge>
                )}
                {selected.parentName && (
                  <span className="text-[11px] text-muted-foreground truncate">
                    in {selected.parentName}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-muted-foreground truncate">{placeholder}</span>
            )}
          </div>

          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
        {selected && !disabled && (
          <Button
            type="button"
            variant="ghost"
            aria-label="Clear geography selection"
            onClick={handleClear}
          >
            <X className="size-3.5" />
          </Button>
        )}
      </div>

      {/* Dropdown Popup */}
      {open && (
        <div
          id={resultsId}
          className="absolute left-0 top-full z-50 mt-1.5 w-full rounded-xl border border-border bg-card p-2 shadow-lg animate-in fade-in-0 zoom-in-95 duration-100"
        >
          {/* Search Input Inside Dropdown */}
          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5">
            <Search className="size-3.5 text-muted-foreground shrink-0" />
            <Input
              aria-label="Search geography"
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Type division, district, or thana name…"
              className="w-full"
            />
            {loading && <Loader2 className="size-3.5 animate-spin text-primary shrink-0" />}
          </div>

          {/* Results List */}
          <div className="mt-2 max-h-56 overflow-y-auto space-y-1">
            {results.length > 0 ? (
              results.map((node) => {
                const isSelected = selected?.id === node.id;
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => handleSelectNode(node)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary/10 text-primary font-medium'
                        : 'text-foreground hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium truncate">{node.name}</span>
                        {node.localName && (
                          <span className="text-[11px] text-muted-foreground truncate">
                            ({node.localName})
                          </span>
                        )}
                        <Badge
                          variant="outline"
                          className="text-[10px] h-4 px-1 uppercase tracking-tight"
                        >
                          {node.nodeType.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                      {node.parentName && (
                        <p className="text-[10px] text-muted-foreground truncate">
                          Belongs to: {node.parentName}
                        </p>
                      )}
                    </div>
                    {isSelected && <Check className="size-3.5 text-primary shrink-0 ml-2" />}
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center text-xs text-muted-foreground">
                {loading ? 'Searching geography database…' : 'No geographic nodes found.'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
