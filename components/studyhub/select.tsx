'use client';

import { createElement, useSyncExternalStore, type ComponentPropsWithRef } from 'react';

const subscribe = () => () => {};
const nativeOnly = () => false;
const hasSelectedContent = () =>
  'HTMLSelectedContentElement' in window && CSS.supports('appearance', 'base-select');

export function Select({
  children,
  title,
  onPointerEnter,
  onFocus,
  onChange,
  ...props
}: ComponentPropsWithRef<'select'>) {
  const canStyleLabel = useSyncExternalStore(subscribe, hasSelectedContent, nativeOnly);
  const styled = canStyleLabel && !props.multiple && props.size === undefined;

  function showFullValue(select: HTMLSelectElement) {
    if (title === undefined) select.title = select.selectedOptions[0]?.label ?? '';
  }

  return (
    <select
      {...props}
      title={title}
      data-studyhub-picker={styled || undefined}
      onPointerEnter={(event) => {
        showFullValue(event.currentTarget);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        showFullValue(event.currentTarget);
        onFocus?.(event);
      }}
      onChange={(event) => {
        showFullValue(event.currentTarget);
        onChange?.(event);
      }}
    >
      {styled && (
        <button type="button" className="select-value">
          {createElement('selectedcontent')}
        </button>
      )}
      {children}
    </select>
  );
}
