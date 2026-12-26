'use client';

import { forwardRef, useImperativeHandle, useRef } from 'react';

import { cx } from '@/components/ui/classnames';
import { SearchIcon } from '@/components/ui/icons';
import { Input, type InputProps } from '@/components/ui/input';

export type SearchInputProps = Omit<InputProps, 'type' | 'inputMode'> & {
  onEscape?: () => void;
  onValueChange?: (value: string) => void;
};

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  {
    autoCapitalize = 'none',
    autoComplete = 'off',
    autoCorrect = 'off',
    className,
    clearable = true,
    clearLabel = 'Clear search',
    enterKeyHint = 'search',
    leftIcon,
    onChange,
    onClear,
    onEscape,
    onKeyDown,
    onValueChange,
    placeholder = 'Search…',
    shape = 'pill',
    sizeVariant = 'md',
    spellCheck = false,
    value,
    ...props
  },
  ref,
) {
  const innerRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

  const iconSize = sizeVariant === 'sm' ? 15 : sizeVariant === 'lg' ? 18 : 16;

  return (
    <Input
      {...props}
      autoCapitalize={autoCapitalize}
      autoComplete={autoComplete}
      autoCorrect={autoCorrect}
      className={cx(
        '[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none',
        className,
      )}
      clearable={clearable}
      clearLabel={clearLabel}
      enterKeyHint={enterKeyHint}
      inputMode="search"
      leftIcon={leftIcon ?? <SearchIcon size={iconSize} />}
      onChange={(event) => {
        onValueChange?.(event.target.value);
        onChange?.(event);
      }}
      onClear={() => {
        if (onClear) {
          onClear();
        } else {
          onValueChange?.('');
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          onEscape?.();
        }
        onKeyDown?.(event);
      }}
      placeholder={placeholder}
      ref={innerRef}
      shape={shape}
      sizeVariant={sizeVariant}
      spellCheck={spellCheck}
      type="search"
      value={value}
    />
  );
});
