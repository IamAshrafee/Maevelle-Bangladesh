import { useState } from 'react';

import { cx } from '@/components/ui/classnames';

export function BottomNavSelection({ offset }: { offset: string | undefined }) {
  const [lens, setLens] = useState({ offset, visible: offset !== undefined, slide: false });
  if ((lens.visible ? lens.offset : undefined) !== offset) {
    setLens({
      offset: offset ?? lens.offset,
      visible: offset !== undefined,
      slide: lens.visible && offset !== undefined,
    });
  }

  return (
    <span
      aria-hidden="true"
      className={cx(
        'pointer-events-none absolute inset-y-0 left-0 w-1/4 rounded-full border border-primary/15 bg-linear-to-b from-surface-raised/85 to-primary-subtle/70 shadow-xs motion-safe:duration-200 motion-safe:ease-out forced-colors:border-[Highlight]',
        lens.slide
          ? 'motion-safe:transition-[translate,opacity]'
          : 'motion-safe:transition-opacity',
        lens.offset,
        !lens.visible && 'opacity-0',
      )}
      data-bottom-nav-selection
    />
  );
}
