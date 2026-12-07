'use client';

import { Select } from './select';
import '@/app/styles/lesson-tools.css';
import { useId, useState, type ReactNode } from 'react';
import { lessonToolsLabels } from '@/lib/studyhub/lesson-tools-labels';
import { groupSearchKey } from '@/lib/studyhub/group-cohorts.mjs';
import { useI18n } from './preferences';
import { Icon } from './shared';

export type SearchOption = { id: string; name: string; search?: string; disabled?: boolean };

/** Search reduces a native select; keyboard navigation and mobile pickers stay native. */
export function SearchSelect({
  label,
  options,
  value,
  onChange,
  placeholder,
  selectedOption,
  disabled = false,
  required = false,
  children,
  name,
  resetKey = 0,
  autoMatch = false,
}: {
  label: string;
  options: SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  selectedOption?: SearchOption;
  disabled?: boolean;
  required?: boolean;
  children?: ReactNode;
  name?: string;
  resetKey?: number;
  autoMatch?: boolean;
}) {
  const id = useId();
  const { locale } = useI18n();
  const labels = lessonToolsLabels[locale];
  const [search, setSearch] = useState({ key: resetKey, query: '' });
  const query = search.key === resetKey ? search.query : '';
  const setQuery = (query: string) => setSearch({ key: resetKey, query });
  const keyOf = autoMatch ? groupSearchKey : (text: string) => text.trim().toLocaleLowerCase(locale);
  const normalized = keyOf(query);
  const matches = options.filter((option) =>
    keyOf(`${option.name} ${option.search || ''}`).includes(normalized),
  );
  function applyQuery(text: string) {
    setQuery(text);
    if (autoMatch) {
      const exact = options.find(option => !option.disabled && keyOf(option.name) === keyOf(text));
      if ((exact?.id ?? '') !== value) onChange(exact?.id ?? '');
    }
  }
  const selected = value
    ? options.find((option) => option.id === value) ||
      (selectedOption?.id === value ? selectedOption : undefined)
    : undefined;
  const outside = selected && !matches.some((option) => option.id === value);
  return (
    <div className="field search-select">
      <label htmlFor={`${id}-select`}>{label}</label>
      {children}
      <div className="search-select-search">
        <Icon name="search" className="sm" />
        <input
          type="search"
          value={query}
          disabled={disabled}
          aria-label={`${labels.search}: ${label}`}
          placeholder={labels.search}
          onChange={(event) => applyQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (autoMatch && matches.length === 1 && !matches[0].disabled) {
                applyQuery(matches[0].name);
              }
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="icon-btn"
            disabled={disabled}
            onClick={() => applyQuery('')}
            aria-label={`${labels.reset}: ${label}`}
          >
            <Icon name="close" className="sm" />
          </button>
        )}
      </div>
      <Select
        id={`${id}-select`}
        name={name}
        value={value}
        required={required}
        disabled={disabled || (autoMatch && matches.length === 0)}
        onChange={(event) => {
          setQuery('');
          onChange(event.target.value);
        }}
        aria-describedby={!disabled && (query || !matches.length) ? `${id}-count` : undefined}
      >
        <option value="">{placeholder}</option>
        {outside && (
          <option value={selected.id} disabled={selected.disabled}>
            {selected.name} ({labels.selected})
          </option>
        )}
        {matches.map((option) => (
          <option key={option.id} value={option.id} disabled={option.disabled}>
            {option.name}
          </option>
        ))}
      </Select>
      <small
        id={`${id}-count`}
        className="muted"
        aria-live="polite"
        hidden={disabled || (!query && matches.length > 0)}
      >
        {!disabled &&
          (query || !matches.length) &&
          (matches.length ? `${labels.matches}: ${matches.length}` : labels.nothing)}
      </small>
    </div>
  );
}
