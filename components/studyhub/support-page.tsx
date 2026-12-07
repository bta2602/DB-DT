'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { Locale } from '@/lib/studyhub/i18n';
import { campusDate, lessonPeriod } from '@/lib/studyhub/lesson-rules.mjs';
import type { ChatTurn, SupportReply } from '@/lib/studyhub/support-service';
import { supportGuide } from '@/lib/studyhub/support-guide';
import { modeCopy, type SupportMode } from '@/lib/studyhub/support-modes';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';
import { AinaMark } from './aina-mark';
import { chatCopy } from './support-copy';
import styles from './support.module.css';

type Message = ChatTurn & Partial<SupportReply>;
const subscribeReady = () => () => {};
const browserReady = () => true;
const serverReady = () => false;
const destinations: Record<string, string> = {
  '/documents': 'Справки и транскрипт',
  '/subjects': 'Журнал (ЖТУ)',
  '/subjects?tools=grades': 'Калькулятор и прогноз',
  '/tasks': 'Задания',
  '/journal': 'Журнал',
  '/assignments': 'Мои задания',
  '/grade-requests': 'Запросы на изменение оценок',
  '/statistics': 'Статистика',
  '/rooms': 'Аудитории',
  '/review': 'Проверка работ',
  '/schedule': 'Расписание',
  '/people': 'Пользователи и группы',
  '/profile': 'Мой профиль',
};

function SupportThread({
  mode,
  active,
  prompts,
  ready,
  locale,
}: {
  mode: SupportMode;
  active: boolean;
  prompts: string[];
  ready: boolean;
  locale: Locale;
}) {
  const { request } = useStudyHub();
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showQuestions, setShowQuestions] = useState(false);
  const sending = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labels = chatCopy[locale];
  const modes = modeCopy[locale];
  const sourceNames: Record<SupportReply['source'], string> = {
    gemini: 'Gemini',
    guide: labels.guide,
    unavailable: labels.offline,
    academic: modes.academicSource,
    wellbeing: modes.wellbeingSource,
  };
  const placeholder =
    mode === 'portal'
      ? labels.placeholder
      : mode === 'academic'
        ? modes.academicPlaceholder
        : modes.wellbeingPlaceholder;
  useEffect(() => {
    if (active && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [messages, busy, error, active]);
  useEffect(() => {
    if (!active || !showQuestions) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target))
        setShowQuestions(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [active, showQuestions]);
  async function ask(question: string, retry = false) {
    const text = question.trim();
    if (!text || sending.current) return;
    sending.current = true;
    setBusy(true);
    setShowQuestions(false);
    const confirmed = error ? messages.slice(0, -1) : messages;
    const next: Message[] = retry ? messages : [...confirmed, { role: 'user', text }];
    setError('');
    if (!retry) {
      setDraft('');
      setMessages(next);
    }
    const recent = next.slice(-5).map((turn) => ({
      role: turn.role,
      text: turn.text.slice(0, turn.role === 'user' ? 800 : 1400),
    }));
    try {
      const answer = await request<SupportReply>('/api/support', {
        method: 'POST',
        body: { messages: recent, locale, mode },
      });
      setMessages([...next, { role: 'assistant', ...answer }]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : labels.unknownError);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  function clear() {
    setMessages([]);
    setDraft('');
    setError('');
    setShowQuestions(false);
    input.current?.focus();
  }
  function promptButton(text: string) {
    return (
      <button type="button" key={text} disabled={!ready || busy} onClick={() => void ask(text)}>
        <span>{text}</span>
        <Icon name="chevron" className="sm" />
      </button>
    );
  }
  return (
    <div className={styles.thread} hidden={!active} aria-label={modes[mode]}>
      <div
        className={styles.scroll}
        ref={history}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        <div className={styles.timeline}>
          <div className={styles.incoming}>
            <AinaMark size={27} className={styles.smallMark} />
            <div className={styles.entry}>
              <small>{labels.name}</small>
              <p className={styles.bubble}>{labels[mode]}</p>
            </div>
          </div>
          {!messages.length && (
            <div className={styles.starters}>
              <span>{labels.examples}</span>
              <div>{prompts.slice(0, 3).map(promptButton)}</div>
            </div>
          )}
          {messages.map((message, index) => (
            <article
              key={index}
              className={message.role === 'user' ? styles.outgoing : styles.incoming}
            >
              {message.role === 'assistant' && <AinaMark size={27} className={styles.smallMark} />}
              <div className={styles.entry}>
                <small>
                  {message.role === 'user'
                    ? labels.you
                    : labels.name + ' · ' + sourceNames[message.source ?? 'guide']}
                </small>
                <div className={styles.bubble}>
                  <p>{message.text}</p>
                  {message.link && (
                    <Link className={styles.internalLink} href={message.link.path}>
                      {message.source === 'academic' || !destinations[message.link.path]
                        ? message.link.title
                        : t(destinations[message.link.path])}
                      <Icon name="arrow" className="sm" />
                    </Link>
                  )}
                  {!!message.references?.length && (
                    <div className={styles.references}>
                      {message.references.map((ref) => (
                        <a key={ref.url} href={ref.url} target="_blank" rel="noopener noreferrer">
                          {ref.title} ↗
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          ))}
          {busy && (
            <div className={styles.typing} role="status">
              <span aria-hidden="true">•••</span>
              {labels.pending}
            </div>
          )}
          {error && (
            <div className={styles.error} role="alert">
              {error}{' '}
              <button
                type="button"
                onClick={() => void ask(messages[messages.length - 1].text, true)}
              >
                {labels.retry}
              </button>
            </div>
          )}
        </div>
      </div>
      <div className={styles.footer}>
        <div className={styles.tools}>
          <div
            ref={picker}
            className={styles.picker}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && showQuestions) {
                e.preventDefault();
                setShowQuestions(false);
                trigger.current?.focus();
              }
            }}
            onBlur={(e) => {
              if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget))
                setShowQuestions(false);
            }}
          >
            <button
              ref={trigger}
              type="button"
              className={styles.questionButton}
              aria-controls={listId}
              aria-expanded={showQuestions}
              disabled={!ready || busy}
              onClick={() => setShowQuestions(!showQuestions)}
            >
              <Icon name="book" className="sm" />
              {labels.all}
              <span className={styles.count}>{prompts.length}</span>
            </button>
            {showQuestions && (
              <div id={listId} className={styles.questionList} role="group" aria-label={labels.all}>
                <div className={styles.listHeading}>
                  <strong>{modes[mode]}</strong>
                  <button
                    type="button"
                    aria-label={labels.close}
                    onClick={() => {
                      setShowQuestions(false);
                      trigger.current?.focus();
                    }}
                  >
                    <Icon name="close" className="sm" />
                  </button>
                </div>
                <div className={styles.options}>{prompts.map(promptButton)}</div>
              </div>
            )}
          </div>
          {messages.length > 0 && (
            <button type="button" className={styles.clear} disabled={busy} onClick={clear}>
              {labels.clear}
            </button>
          )}
        </div>
        <form
          className={styles.composer}
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft);
          }}
        >
          <textarea
            ref={input}
            disabled={!ready}
            rows={1}
            maxLength={800}
            aria-label={placeholder}
            placeholder={placeholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(draft);
              }
            }}
          />
          <button
            type="submit"
            className={styles.send}
            title={labels.send}
            aria-label={labels.send}
            disabled={!ready || busy || !draft.trim()}
          >
            <Icon name="arrowUp" />
          </button>
        </form>
      </div>
    </div>
  );
}

export function SupportPage() {
  const ready = useSyncExternalStore(subscribeReady, browserReady, serverReady);
  const { user, data, now } = useStudyHub();
  const { locale } = useI18n();
  const [mode, setMode] = useState<SupportMode>('portal');
  if (!user) return null;
  const labels = chatCopy[locale],
    modes = modeCopy[locale];
  const available: SupportMode[] =
    user.role === 'student' ? ['portal', 'academic', 'wellbeing'] : ['portal', 'wellbeing'];
  const term = lessonPeriod(campusDate(now));
  const subjectIds = new Set(
    data.groupSubjects
      .filter(
        (row) =>
          row.groupId === user.groupId &&
          row.academicYear === term.academicYear &&
          row.semester === term.semester,
      )
      .map((row) => row.subjectId),
  );
  const prompts: Record<SupportMode, string[]> = {
    portal: supportGuide(user.role, locale).map((topic) => topic.title),
    academic: [
      ...modes.academicPrompts,
      ...data.subjects.filter((s) => subjectIds.has(s.id)).map((s) => labels.subject(s.name)),
    ],
    wellbeing: modes.wellbeingPrompts,
  };
  const privacy =
    mode === 'portal'
      ? labels.intro
      : mode === 'academic'
        ? modes.academicHint
        : modes.wellbeingHint;
  return (
    <section className={styles.chat} aria-label={labels.name}>
      <header className={styles.header}>
        <AinaMark size={51} />
        <div className={styles.identity}>
          <h1>{labels.name}</h1>
          <p>{labels.subtitle}</p>
        </div>
        <details className={styles.privacy} key={mode}>
          <summary aria-label={labels.privacy} title={labels.privacy}>
            <Icon name="shield" className="sm" />
            <span>{labels.privacy}</span>
          </summary>
          <p>{privacy}</p>
        </details>
      </header>
      <div className={styles.modes} role="group" aria-label={modes.modes}>
        {available.map((item) => (
          <button
            type="button"
            key={item}
            aria-pressed={mode === item}
            disabled={!ready}
            onClick={() => setMode(item)}
          >
            {modes[item]}
          </button>
        ))}
      </div>
      {available.map((item) => (
        <SupportThread
          key={item}
          mode={item}
          active={mode === item}
          prompts={prompts[item]}
          ready={ready}
          locale={locale}
        />
      ))}
    </section>
  );
}
