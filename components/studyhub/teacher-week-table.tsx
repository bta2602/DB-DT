'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { SemesterJournal, SemesterJournalEntry } from '@/lib/studyhub/api-contract';
import { journalDate } from '@/lib/studyhub/journal-columns';
import { nextSort, type SortState } from '@/lib/studyhub/table-sort';
import { academicTypeLabel } from '@/lib/studyhub/teacher-filters';
import { useI18n } from './preferences';
import {
  JournalFootnotes,
  type EntryAction,
  type Highlight,
  type MatrixStudent,
} from './semester-journal';
import { Icon } from './shared';
import styles from './teacher-week-table.module.css';

const categories = ['lecture', 'practice', 'srsp'] as const;
type Week = SemesterJournal['weeks'][number];

const labels = {
  ru: {
    name: 'ФИО студента',
    previous: 'Предыдущая неделя',
    next: 'Следующая неделя',
    choose: 'Выбрать неделю',
    number: 'Номер недели',
    go: 'Перейти',
    average: 'Сортировать по среднему баллу за неделю',
    noClasses: 'Нет занятий',
    keyboard: 'Стрелки перемещают фокус между оценками. Enter открывает выбранную запись.',
  },
  kk: {
    name: 'Студенттің аты-жөні',
    previous: 'Алдыңғы апта',
    next: 'Келесі апта',
    choose: 'Аптаны таңдау',
    number: 'Апта нөмірі',
    go: 'Өту',
    average: 'Аптаның орташа балы бойынша сұрыптау',
    noClasses: 'Сабақ жоқ',
    keyboard:
      'Бағалар арасында өту үшін көрсеткілерді, таңдалған жазбаны ашу үшін Enter пернесін басыңыз.',
  },
  en: {
    name: 'Student name',
    previous: 'Previous week',
    next: 'Next week',
    choose: 'Choose a week',
    number: 'Week number',
    go: 'Go',
    average: 'Sort by weekly average',
    noClasses: 'No classes',
    keyboard: 'Use the arrow keys to move between marks. Press Enter to open a record.',
  },
};

function dates(week: Week) {
  return journalDate(week.start) + ' – ' + journalDate(week.end);
}

function WeekPicker({
  weeks,
  index,
  select,
}: {
  weeks: Week[];
  index: number;
  select: (index: number) => void;
}) {
  const { locale, t } = useI18n();
  const copy = labels[locale],
    week = weeks[index];
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    input.current?.select();
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function close() {
    setOpen(false);
    toggle.current?.focus();
  }
  function go(next: number) {
    if (next < 0 || next >= weeks.length) return;
    select(next);
    close();
  }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (open || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      go(index + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  }
  return (
    <div
      ref={container}
      className={styles.picker}
      onKeyDown={onKey}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className={styles.step}
        aria-label={copy.previous}
        title={copy.previous}
        disabled={index === 0}
        onClick={() => select(index - 1)}
      >
        <Icon name="left" />
      </button>
      <button
        type="button"
        ref={toggle}
        className={styles.current}
        aria-label={copy.choose + ' · ' + t('Неделя {number}', { number: week.number })}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <strong>
          {t('Неделя {number}', { number: week.number })}
          <Icon name="down" className="sm" />
        </strong>
        <span>{dates(week)}</span>
      </button>
      <button
        type="button"
        className={styles.step}
        aria-label={copy.next}
        title={copy.next}
        disabled={index === weeks.length - 1}
        onClick={() => select(index + 1)}
      >
        <Icon name="chevron" />
      </button>
      {open && (
        <div id={panelId} className={styles.list} role="group" aria-label={copy.choose}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const n = input.current?.valueAsNumber;
              go(weeks.findIndex((w) => w.number === n));
            }}
          >
            <label>
              {copy.number}
              <input
                ref={input}
                type="number"
                inputMode="numeric"
                min={weeks[0].number}
                max={weeks[weeks.length - 1].number}
                step={1}
                required
                defaultValue={week.number}
              />
            </label>
            <button type="submit" className="button small">
              {copy.go}
            </button>
          </form>
          <div className={styles.choices}>
            {weeks.map((w, i) => (
              <button type="button" key={w.number} aria-pressed={i === index} onClick={() => go(i)}>
                <strong>{t('Неделя {number}', { number: w.number })}</strong>
                <span>{dates(w)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Arrow keys on a focused mark move through the roster. Tab and Enter keep their native behavior.
function moveMark(event: KeyboardEvent<HTMLTableSectionElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const button = event.target;
  if (!(button instanceof HTMLButtonElement) || !button.hasAttribute('data-grade')) return;
  const cell = button.closest('td'),
    row = cell?.parentElement as HTMLTableRowElement | null;
  if (!cell || !row || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key))
    return;
  const rows = event.currentTarget.rows;
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
  let rowIndex = row.sectionRowIndex;
  let columnIndex = cell.cellIndex;
  event.preventDefault();
  while (true) {
    if (horizontal) columnIndex += step;
    else rowIndex += step;
    if (rowIndex < 0 || rowIndex >= rows.length || columnIndex < 1 || columnIndex > 3) return;
    const next =
      rows[rowIndex].cells[columnIndex]?.querySelector<HTMLButtonElement>('button[data-grade]');
    if (next) {
      next.focus();
      return;
    }
  }
}

export function TeacherWeekTable({
  weeks,
  students,
  referenceDate,
  actionFor,
  sort,
  onSort,
  highlight,
}: {
  weeks: Week[];
  students: MatrixStudent[];
  referenceDate: string;
  actionFor: (student: MatrixStudent, entry: SemesterJournalEntry) => EntryAction;
  sort: SortState;
  onSort: (sort: SortState) => void;
  highlight?: Highlight;
}) {
  const { locale, t } = useI18n();
  const copy = labels[locale];
  const [chosen, setChosen] = useState<number | null>(null);
  const keyboardHelp = useId();
  const initial = weeks.find((w) => referenceDate <= w.end) ?? weeks.at(-1);
  const week = weeks.find((w) => w.number === chosen) ?? initial;
  if (!week) return null;
  const index = weeks.indexOf(week);
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const rows = students.map((student) => ({
    student,
    entries: student.entries.filter((e) => e.week === week.number),
  }));
  const classDates = categories.map(
    (category) =>
      new Set(
        rows.flatMap((row) =>
          row.entries.filter((e) => e.category === category).map((e) => e.date),
        ),
      ),
  );
  function select(i: number) {
    setChosen(weeks[i].number);
    if (sort.key !== 'name') onSort({ ...sort, key: String(weeks[i].number) });
  }
  return (
    <div className={styles.journal}>
      <div className={styles.tableFrame}>
        <table
          className={styles.table}
          aria-label={t('Журнал занятий')}
          aria-describedby={keyboardHelp}
        >
          <colgroup>
            <col className={styles.names} />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th
                scope="col"
                rowSpan={2}
                aria-sort={
                  sort.key === 'name'
                    ? sort.direction === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                }
              >
                <button
                  type="button"
                  className={styles.nameSort}
                  onClick={() => onSort(nextSort(sort, 'name'))}
                >
                  {copy.name}
                  <Icon
                    name={
                      sort.key === 'name'
                        ? sort.direction === 'asc'
                          ? 'arrowUp'
                          : 'arrowDown'
                        : 'sort'
                    }
                    className="sm"
                  />
                </button>
              </th>
              <th colSpan={3} scope="colgroup" className={styles.toolbar}>
                <WeekPicker weeks={weeks} index={index} select={select} />
                <button
                  type="button"
                  className={styles.sort}
                  aria-label={copy.average}
                  title={copy.average}
                  aria-pressed={sort.key === String(week.number)}
                  onClick={() => onSort(nextSort(sort, String(week.number)))}
                >
                  <Icon
                    name={
                      sort.key === String(week.number)
                        ? sort.direction === 'asc'
                          ? 'arrowUp'
                          : 'arrowDown'
                        : 'sort'
                    }
                    className="sm"
                  />
                </button>
              </th>
            </tr>
            <tr>
              {categories.map((category, c) => (
                <th scope="col" key={category}>
                  {academicTypeLabel(category, locale)}
                  {classDates[c].size === 1 && <small>{journalDate([...classDates[c]][0])}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody onKeyDown={moveMark}>
            {rows.map(({ student, entries }) => (
              <tr key={student.id}>
                <th scope="row">{student.name}</th>
                {categories.map((category, c) => {
                  const matches = entries.filter((e) => e.category === category);
                  return (
                    <td key={category}>
                      {matches.length ? (
                        matches.map((entry) => {
                          const action = actionFor(student, entry);
                          const mark =
                            typeof entry.mark === 'number'
                              ? format.format(entry.mark)
                              : t(entry.mark ?? '—');
                          const selected =
                            !!highlight &&
                            student.id === highlight.studentId &&
                            entry.kind === 'assignment' &&
                            (entry.id === highlight.assignmentId ||
                              !!entry.assignmentIds?.includes(highlight.assignmentId));
                          const description = [
                            student.name,
                            academicTypeLabel(category, locale),
                            journalDate(entry.date),
                            entry.title,
                            mark,
                            action.detail,
                          ]
                            .filter(Boolean)
                            .join(' · ');
                          return (
                            <div
                              className={styles.entry}
                              key={entry.kind + ':' + entry.id}
                              ref={selected ? highlight?.ref : undefined}
                              tabIndex={selected ? -1 : undefined}
                              data-highlight={(selected && highlight?.active) || undefined}
                            >
                              {(classDates[c].size > 1 || matches.length > 1) && (
                                <small>{journalDate(entry.date)}</small>
                              )}
                              <button
                                type="button"
                                data-grade=""
                                data-assessment={entry.kind}
                                data-empty={entry.mark === null || undefined}
                                title={description}
                                aria-label={description}
                                aria-haspopup="dialog"
                                onClick={action.run}
                              >
                                {mark}
                                {entry.kind === 'assignment' && <Icon name="file" className="sm" />}
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <span aria-label={copy.noClasses} className={styles.empty}>
                          —
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <JournalFootnotes students={students} actionFor={actionFor} highlight={highlight} />
      <p id={keyboardHelp} className="journal-help">
        {copy.keyboard}
      </p>
    </div>
  );
}
