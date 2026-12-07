'use client';
import Link from 'next/link';
import { isHistoricalGradeDate } from '@/lib/studyhub/grade-window.mjs';
import { gradeRequestLabels } from '@/lib/studyhub/grade-request-labels';
import { useStudyHub } from './context';
import { useI18n } from './preferences';

type Props = { date: string; studentId: string } & (
  | { lessonId: string }
  | { assignmentId: string }
  | { group: string; subject: string; year: number; semester: number; phase: string }
);
export function GradeRequestLink(props: Props) {
  const { now } = useStudyHub();
  const { locale } = useI18n();
  if (!isHistoricalGradeDate(props.date, now)) return null;
  const query = new URLSearchParams({ student: props.studentId });
  if ('lessonId' in props) query.set('lesson', props.lessonId);
  else if ('assignmentId' in props) query.set('assignment', props.assignmentId);
  else
    for (const k of ['group', 'subject', 'year', 'semester', 'phase'] as const)
      query.set(k, String(props[k]));
  const copy = gradeRequestLabels[locale];
  return (
    <p>
      <Link
        className="text-link"
        href={'/grade-requests?' + query}
        target="_blank"
        rel="noopener noreferrer"
        title={copy.newTab}
      >
        {copy.link} ↗
      </Link>
    </p>
  );
}
