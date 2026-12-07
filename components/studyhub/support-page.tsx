'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Locale } from '@/lib/studyhub/i18n';
import { campusDate, lessonPeriod } from '@/lib/studyhub/lesson-rules.mjs';
import type { ChatTurn, SupportReply } from '@/lib/studyhub/support-service';
import { supportGuide } from '@/lib/studyhub/support-guide';
import { isAwaitingGroup } from '@/lib/studyhub/client-utils';
import { modeCopy } from '@/lib/studyhub/support-modes';
import { useStudyHub } from './context';
import { useI18n } from './preferences';
import { Icon } from './shared';
import { AinaMark } from './aina-mark';
import { chatCopy } from './support-copy';
import styles from './support.module.css';

type Message = ChatTurn & Partial<SupportReply>;
type Exchange = { id: string; question: string; answer: SupportReply };
type History = { revision: number; turns: Exchange[]; replyPending?: boolean; remainingMs?: number };
const endpoint = '/api/support';
const destinations: Record<string, string> = {
  '/documents': 'Справки',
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

function SupportThread({ prompts, locale }: { prompts: string[]; locale: Locale }) {
  const { request, user } = useStudyHub();
  const awaitingGroup = isAwaitingGroup(user?.role, user?.groupId);
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [transcript, setTranscript] = useState<History | null>(null);
  const [pending, setPending] = useState<{ id: string; text: string } | null>(null);
  const ready = transcript !== null;
  const messages: Message[] = (transcript?.turns ?? []).flatMap((exchange) => [
    { role: 'user', text: exchange.question },
    { role: 'assistant', ...exchange.answer },
  ]);
  if (pending) messages.push({ role: 'user', text: pending.text });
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
  const placeholder = labels.placeholder;
  const load = useCallback(async () => {
    const current = await request<History>(endpoint);
    setTranscript(current);
    return current;
  }, [request]);
  useEffect(() => {
    let live = true;
    void request<History>(endpoint)
      .then((value) => {
        if (live) setTranscript(value);
      })
      .catch((failure: Error) => {
        if (live) setError(failure.message);
      });
    return () => {
      live = false;
    };
  }, [request]);
  const waitingForReply = Boolean(transcript?.replyPending);
  const remainingMs = transcript?.remainingMs;
  useEffect(() => {
    if (!waitingForReply || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + Math.min(remainingMs ?? 45000, 45000);
    function stopWaiting() {
      setTranscript((previous) => previous && { ...previous, replyPending: false });
      setError(labels.expired);
    }
    async function poll() {
      try {
        const latest = await request<History>(endpoint);
        if (!active || sending.current) return;
        const completed = latest.turns.some((turn) => turn.id === pending?.id);
        if (!latest.replyPending || completed) {
          setTranscript(latest);
          if (completed) {
            setPending(null);
            setError('');
          } else if (pending) setError(labels.expired);
          return;
        }
      } catch {
        if (!active) return;
      }
      if (Date.now() >= deadline) stopWaiting();
      else timer = setTimeout(poll, Math.min(2500, deadline - Date.now()));
    }
    timer = setTimeout(poll, Math.max(0, Math.min(1500, deadline - Date.now())));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [busy, waitingForReply, remainingMs, request, pending, labels.expired]);
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [transcript, pending, busy, error]);
  useEffect(() => {
    if (!showQuestions) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target))
        setShowQuestions(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [showQuestions]);
  async function ask(question: string, retry = false) {
    const text = question.trim();
    if (!text || !transcript || transcript.replyPending || sending.current) return;
    const next = retry && pending ? pending : { id: crypto.randomUUID(), text };
    sending.current = true;
    setBusy(true);
    setShowQuestions(false);
    setError('');
    setDraft('');
    setPending(next);
    try {
      const result = await request<{ revision: number; turn: Exchange }>(endpoint, {
        method: 'POST',
        body: { ...next, locale, revision: transcript.revision },
      });
      if (result.revision === transcript.revision + 1) {
        setTranscript({
          revision: result.revision,
          turns: [...transcript.turns, result.turn].slice(-50),
        });
      } else {
        await load();
      }
      setPending(null);
    } catch (failure) {
      let completed = false;
      try {
        const latest = await load();
        completed = latest.turns.some((turn) => turn.id === next.id);
      } catch {
        /* A failed network request can be retried with the same message ID. */
      }
      if (completed) setPending(null);
      else setError(failure instanceof Error ? failure.message : labels.unknownError);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  async function clear() {
    if (!transcript || sending.current || !window.confirm(labels.confirmClear)) return;
    sending.current = true;
    setBusy(true);
    try {
      setTranscript(
        await request<History>(endpoint, {
          method: 'DELETE',
          body: { revision: transcript.revision },
        }),
      );
      setPending(null);
      setDraft('');
      setError('');
      setShowQuestions(false);
      input.current?.focus();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : labels.unknownError);
      await load().catch(() => {});
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  async function retryAction() {
    if (pending) {
      await ask(pending.text, true);
      return;
    }
    try {
      await load();
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : labels.unknownError);
    }
  }
  function promptButton(text: string) {
    return (
      <button
        type="button"
        key={text}
        disabled={!ready || busy || transcript?.replyPending}
        onClick={() => void ask(text)}
      >
        <span>{text}</span>
        <Icon name="chevron" className="sm" />
      </button>
    );
  }
  return (
    <div className={styles.thread}>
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
              <p className={styles.bubble}>{labels.introduction}</p>
            </div>
          </div>
          {!ready && !error && (
            <p className={styles.typing} role="status">
              {t('Загрузка…')}
            </p>
          )}
          {ready && !messages.length && !transcript?.replyPending && (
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
                  {message.link && (!awaitingGroup || message.link.path !== '/documents') && (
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
          {((busy && pending) || transcript?.replyPending) && (
            <div className={styles.typing} role="status">
              <span aria-hidden="true">•••</span>
              {labels.pending}
            </div>
          )}
          {error && (
            <div className={styles.error} role="alert">
              {error}{' '}
              <button type="button" onClick={() => void retryAction()}>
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
                  <strong>{labels.examples}</strong>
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
          {(messages.length > 0 || transcript?.replyPending) && (
            <button
              type="button"
              className={styles.clear}
              disabled={busy}
              onClick={() => void clear()}
            >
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
            disabled={!ready || busy || transcript?.replyPending || !draft.trim()}
          >
            <Icon name="arrowUp" />
          </button>
        </form>
      </div>
    </div>
  );
}

export function SupportPage() {
  const { user, data, now } = useStudyHub();
  const { locale } = useI18n();
  if (!user) return null;
  const labels = chatCopy[locale],
    modes = modeCopy[locale];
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
  const portal = supportGuide(user.role, locale, isAwaitingGroup(user.role, user.groupId)).map(
    (topic) => topic.title,
  );
  const academics =
    user.role === 'student' && user.groupId
      ? [
          ...modes.academicPrompts,
          ...data.subjects.filter((s) => subjectIds.has(s.id)).map((s) => labels.subject(s.name)),
        ]
      : [];
  const wellbeing = modes.wellbeingPrompts.slice(0, -1);
  const prompts = [
    ...new Set(
      [portal[0], academics[0], wellbeing[0], ...portal, ...academics, ...wellbeing].filter(
        Boolean,
      ),
    ),
  ];
  return (
    <section className={styles.chat} aria-label={labels.name}>
      <header className={styles.header}>
        <AinaMark size={51} />
        <div className={styles.identity}>
          <h1>{labels.name}</h1>
          <p>{labels.subtitle}</p>
        </div>
        <details className={styles.privacy}>
          <summary aria-label={labels.privacy} title={labels.privacy}>
            <Icon name="shield" className="sm" />
            <span>{labels.privacy}</span>
          </summary>
          <p>{labels.intro}</p>
        </details>
      </header>
      <SupportThread key={user.id + ':' + user.role} prompts={prompts} locale={locale} />
    </section>
  );
}
