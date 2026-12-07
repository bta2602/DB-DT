import { academicCoachForStudent, academicCoachIntent } from './academic-coach.mjs';
import { wellbeingAnswer, wellbeingKind } from './wellbeing-support.mjs';
import type { Role } from './api-contract';
import type { Locale } from './i18n';
import type { ChatTurn, SupportReply } from './support-service';
import {
  counselingUrl,
  modeCopy,
  policyUrl,
  scholarshipUrl,
  type SupportMode,
} from './support-modes';

function academicIntentFor(question: string, locale: Locale) {
  const example = modeCopy[locale].academicPrompts.indexOf(question.trim());
  return (['progress', 'scholarship', 'summer'] as const)[example] ?? academicCoachIntent(question);
}

export function localWellbeing(
  turns: ChatTurn[],
  locale: Locale,
  mode: SupportMode,
): SupportReply | null {
  const kind = wellbeingKind(turns, mode === 'wellbeing');
  if (mode !== 'wellbeing' && !kind) return null;
  const question = turns.at(-1)!.text;
  const safety = kind === 'urgent' || kind === 'check';
  if (mode !== 'wellbeing' && !safety && academicIntentFor(question, locale)) return null;
  const answer = wellbeingAnswer(turns, locale, mode === 'wellbeing');
  if (!answer) return null;
  return {
    text: answer,
    source: 'wellbeing',
    references: safety ? [] : [{ title: modeCopy[locale].counseling, url: counselingUrl }],
  };
}

export async function localAcademic(
  user: { id: string; role: Role },
  locale: Locale,
  turns: ChatTurn[],
  mode: SupportMode,
): Promise<SupportReply | null> {
  const question = turns.at(-1)!.text;
  const previous = turns
    .slice(0, -1)
    .filter((turn) => turn.role === 'user')
    .at(-1);
  const followup =
    /^(?:(?:а\s+)?по\s+|а если|что дальше|а сколько|почему|подробнее|what about|what next|how much|why\b|and if|толығырақ|ал егер|әрі қарай)/iu.test(
      question.trim(),
    );
  const intent =
    academicIntentFor(question, locale) ??
    (previous && followup ? academicIntentFor(previous.text, locale) : null);
  if (mode !== 'academic' && !intent) return null;
  const copy = modeCopy[locale];
  if (user.role !== 'student') return { text: copy.noAcademic, source: 'guide' };
  if (!intent) return { text: copy.askAcademic, source: 'guide' };
  const advice = await academicCoachForStudent(user.id, locale, intent, question);
  if (!advice) return { text: copy.askAcademic, source: 'guide' };
  const references = [];
  if (intent === 'scholarship') references.push({ title: copy.scholarship, url: scholarshipUrl });
  if (intent === 'scholarship' || intent === 'summer')
    references.push({
      title: copy.policy,
      url: policyUrl + (intent === 'summer' ? '#page=58' : '#page=73'),
    });
  return { ...advice, source: 'academic', references };
}
