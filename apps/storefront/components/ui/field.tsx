import { cloneElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';

import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon } from '@/components/ui/icons';

type FieldControlProps = {
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  hasError?: boolean;
  id?: string;
};

export type FieldProps = ComponentProps<'div'> & {
  children: ReactElement<FieldControlProps>;
  description?: ReactNode | undefined;
  error?: ReactNode | undefined;
  hint?: ReactNode | undefined;
  id: string;
  label: ReactNode;
  optional?: boolean | undefined;
  required?: boolean | undefined;
};

export function Field({
  children,
  className,
  description,
  error,
  hint,
  id,
  label,
  optional = false,
  required = false,
  ...props
}: FieldProps) {
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [children.props['aria-describedby'], descriptionId, errorId]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cx('grid gap-1.5', className)} {...props}>
      <div className="flex items-center justify-between gap-2">
        <label
          className="inline-flex items-center text-body-sm font-medium text-on-surface"
          htmlFor={id}
        >
          <span>{label}</span>
          {required ? (
            <span aria-hidden="true" className="ml-0.5 text-primary">
              *
            </span>
          ) : null}
          {optional && !required ? (
            <span className="ml-1.5 text-caption font-normal text-on-surface-variant/70">
              (Optional)
            </span>
          ) : null}
        </label>

        {hint && (
          <span className="text-caption text-on-surface-variant/80">
            {hint}
          </span>
        )}
      </div>

      {cloneElement(children, {
        id,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(error ? { 'aria-invalid': true, hasError: true } : {}),
      })}

      {description ? (
        <p className="m-0 text-caption leading-normal text-on-surface-variant" id={descriptionId}>
          {description}
        </p>
      ) : null}

      <div className="field-error-collapse" data-open={Boolean(error)}>
        <div>
          {error ? (
            <p
              className="m-0 flex items-start gap-1.5 pt-0.5 text-caption font-medium text-error"
              id={errorId}
              role="alert"
            >
              <AlertCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
              <span>{error}</span>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
