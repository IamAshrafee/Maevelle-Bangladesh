import type { SecurityRow, SecurityView } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ContainmentAction } from './containment-dialog';

export const securityClassifications = {
  honeypot_trip: 'Honeypot',
  vulnerability_probe: 'Vulnerability probe',
  broken_link: 'Potential broken link',
  general_404: 'General 404',
};
const datetime = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});
export const securityCount = new Intl.NumberFormat('en-BD');

export function securityDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/u, '$1:00'));
  return Number.isFinite(date.getTime()) ? datetime.format(date) : '—';
}

function Signal({ classification }: { classification: string }) {
  const warning = classification === 'honeypot_trip' || classification === 'vulnerability_probe';
  return (
    <StatusBadge
      status={
        securityClassifications[classification as keyof typeof securityClassifications] ??
        classification.replaceAll(/[_.]/g, ' ')
      }
      tone={warning ? 'warning' : 'neutral'}
    />
  );
}

function details(row: SecurityRow) {
  return (
    row.details || [row.country, row.asn && 'AS' + row.asn, row.agent].filter(Boolean).join(' · ')
  );
}

function rowKey(row: SecurityRow) {
  return [row.key, row.classification, row.lastSeen, row.blockId].join('|');
}

export function SecurityEvents({
  items,
  view,
  canManage,
  currentIp,
  onAction,
}: {
  items: SecurityRow[];
  view: SecurityView;
  canManage: boolean;
  currentIp: string | null;
  onAction: (action: ContainmentAction) => void;
}) {
  const management = canManage && (view === 'sources' || view === 'blocks');
  const target =
    view === 'sources' ? 'IP address' : view === 'blocks' ? 'Network' : 'Path or action';
  const timeLabel = view === 'blocks' ? 'Expires' : 'Last seen';
  const time = (row: SecurityRow) =>
    view === 'blocks'
      ? row.expiresAt
        ? securityDate(row.expiresAt)
        : 'Permanent'
      : securityDate(row.lastSeen);
  const controls = ({ blockId, ip }: SecurityRow) => {
    if (!management) return null;
    if (blockId)
      return (
        <Button variant="outline" onClick={() => onAction({ action: 'revoke', value: blockId })}>
          Revoke
        </Button>
      );
    if (ip)
      return (
        <Button
          variant="outline"
          disabled={ip === currentIp}
          onClick={() => onAction({ action: 'block', value: ip })}
        >
          Block
        </Button>
      );
  };
  return (
    <>
      <ul className="divide-y divide-border lg:hidden" aria-label="Security activity">
        {items.map((row) => (
          <li key={rowKey(row)} className="grid gap-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-all font-mono text-sm font-medium">
                {row.key || 'Unavailable'}
              </span>
              <Signal classification={row.classification} />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Hits</dt>
                <dd className="font-mono tabular-nums">{securityCount.format(row.hits)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{timeLabel}</dt>
                <dd className="font-mono tabular-nums">{time(row)}</dd>
              </div>
              {view === 'paths' && (
                <div>
                  <dt className="text-muted-foreground">Unique IPs</dt>
                  <dd className="font-mono tabular-nums">{securityCount.format(row.uniqueIps)}</dd>
                </div>
              )}
            </dl>
            {details(row) && (
              <p className="break-words text-sm text-muted-foreground">{details(row)}</p>
            )}
            {management && <div className="justify-self-end">{controls(row)}</div>}
          </li>
        ))}
      </ul>
      <Table density="compact" containerClassName="hidden lg:block">
        <TableHeader>
          <TableRow>
            <TableHead>{target}</TableHead>
            <TableHead>Signal</TableHead>
            <TableHead className="text-right">Hits</TableHead>
            {view === 'paths' && <TableHead className="text-right">Unique IPs</TableHead>}
            <TableHead>{timeLabel}</TableHead>
            <TableHead>Details</TableHead>
            {management && <TableHead>Containment</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((row) => (
            <TableRow key={rowKey(row)}>
              <TableCell className="max-w-72 break-all font-mono">
                {row.key || 'Unavailable'}
              </TableCell>
              <TableCell>
                <Signal classification={row.classification} />
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {securityCount.format(row.hits)}
              </TableCell>
              {view === 'paths' && (
                <TableCell className="text-right font-mono tabular-nums">
                  {securityCount.format(row.uniqueIps)}
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap font-mono tabular-nums">
                {time(row)}
              </TableCell>
              <TableCell className="max-w-64 break-words">{details(row) || '—'}</TableCell>
              {management && <TableCell>{controls(row)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
