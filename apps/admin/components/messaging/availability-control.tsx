'use client';

import { ChevronDown, Circle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentAvailabilityView } from '@maevelle/contracts/messaging';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import * as api from './api';

const choices: readonly AgentAvailabilityView['status'][] = ['ONLINE', 'BUSY', 'AWAY', 'OFFLINE'];

export function AvailabilityControl() {
  const [availability, setAvailability] = useState<AgentAvailabilityView | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    void api
      .getOwnAvailability()
      .then((value) => {
        if (active) setAvailability(value);
      })
      .catch(() => undefined);
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible')
        void api.heartbeatAvailability().catch(() => undefined);
    }, 60_000);
    return () => {
      active = false;
      clearInterval(heartbeat);
    };
  }, []);
  const status = availability?.status ?? 'OFFLINE';
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  className="h-9 shrink-0 gap-1.5 text-xs font-medium"
                />
              }
            />
          }
        >
          <Circle
            className={cn(
              'size-2 fill-current',
              status === 'ONLINE'
                ? 'text-success'
                : status === 'BUSY'
                  ? 'text-destructive'
                  : status === 'AWAY'
                    ? 'text-warning'
                    : 'text-muted-foreground',
            )}
          />
          <span className="capitalize">{status.toLowerCase()}</span>
          <ChevronDown className="size-3 opacity-60" />
        </TooltipTrigger>
        <TooltipContent>
          Support availability · Status: {status.toLowerCase()} ({availability?.capacity ?? 10} max
          capacity)
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>My availability</DropdownMenuLabel>
        {choices.map((choice) => (
          <DropdownMenuItem
            key={choice}
            onClick={async () => {
              if (choice === status) return;
              setSaving(true);
              try {
                const updated = await api.setOwnAvailability(choice, availability?.capacity ?? 10);
                setAvailability(updated);
                toast.add({
                  title: `Availability set to ${choice.toLowerCase()}`,
                  type: 'success',
                });
              } catch (error) {
                toast.add({
                  title: 'Could not update availability',
                  description: error instanceof Error ? error.message : 'Please try again.',
                  type: 'error',
                });
              } finally {
                setSaving(false);
              }
            }}
          >
            <Circle
              className={cn(
                'size-2.5 fill-current',
                choice === 'ONLINE'
                  ? 'text-success'
                  : choice === 'BUSY'
                    ? 'text-destructive'
                    : choice === 'AWAY'
                      ? 'text-warning'
                      : 'text-muted-foreground',
              )}
            />
            {choice.toLowerCase()}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
