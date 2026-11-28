import { useId } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

export function ScheduleFields({
  startsAt,
  endsAt,
  disabled,
  onStartChange,
  onEndChange,
}: {
  startsAt: string;
  endsAt: string;
  disabled: boolean;
  onStartChange?: (value: string) => void;
  onEndChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {onStartChange && (
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-start`}>Starts at (Bangladesh time)</FieldLabel>
          <Input
            id={`${id}-start`}
            type="datetime-local"
            required
            value={startsAt}
            disabled={disabled}
            className="min-w-0 font-mono tabular-nums"
            onChange={(event) => onStartChange(event.target.value)}
          />
        </Field>
      )}
      <Field className="min-w-0">
        <FieldLabel htmlFor={`${id}-end`}>Ends at (optional, Bangladesh time)</FieldLabel>
        <Input
          id={`${id}-end`}
          type="datetime-local"
          value={endsAt}
          disabled={disabled}
          className="min-w-0 font-mono tabular-nums"
          onChange={(event) => onEndChange(event.target.value)}
        />
      </Field>
    </div>
  );
}
