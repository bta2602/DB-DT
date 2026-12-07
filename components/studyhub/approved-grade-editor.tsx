'use client';

import { useState } from 'react';
import type { JournalPeriod, SemesterStage } from '@/lib/studyhub/api-contract';
import { gradeRequestLabels } from '@/lib/studyhub/grade-request-labels';
import { campusDate } from '@/lib/studyhub/lesson-rules.mjs';
import { useStudyHub } from './context';
import { PeriodEditor, resultBlocks } from './period-marks';
import { useI18n } from './preferences';
import { Modal } from './shared';
import { GradeEditor, ReviewWorkspace } from './teacher-pages';
import { useSemesterJournal } from './use-semester-journal';

type Target =
  | { kind: 'lesson' | 'assignment'; id: string }
  | { kind: 'period'; academicYear: number; semester: 1 | 2; phase: SemesterStage };

export type GradeRequestRecord = {
  id: string;
  status: 'pending' | 'approved' | 'denied' | 'used';
  reason: string;
  date: string;
  target: string;
  teacherId: string;
  teacher: string;
  studentId: string;
  student: string;
  groupId: string;
  groupName: string;
  subjectId: string;
  subject: string;
  decidedBy: string | null;
  edit: Target | null;
};

export function ApprovedGradeEditor({
  row,
  onClose,
}: {
  row: GradeRequestRecord;
  onClose: () => void;
}) {
  const { data, user } = useStudyHub();
  const { t, locale } = useI18n();
  const copy = gradeRequestLabels[locale];
  const [selectedWork, setSelectedWork] = useState('');
  const target = row.edit;
  const period: JournalPeriod | null =
    target?.kind === 'period'
      ? {
          groupId: row.groupId,
          subjectId: row.subjectId,
          academicYear: target.academicYear,
          semester: target.semester,
        }
      : null;
  const { journal, error, retry } = useSemesterJournal(period);
  const student = data.users.find((u) => u.id === row.studentId && u.groupId === row.groupId);
  const owns = (item: { groupId: string; subjectId: string; teacherId: string }) =>
    item.groupId === row.groupId && item.subjectId === row.subjectId && item.teacherId === user?.id;
  const unavailable = (
    <Modal title={copy.edit} onClose={onClose}>
      <p role="status">{copy.unavailable}</p>
    </Modal>
  );
  if (
    !target ||
    !student ||
    row.status !== 'approved' ||
    row.teacherId !== user?.id ||
    !data.teachingAssignments.some(owns)
  )
    return unavailable;

  if (target.kind === 'period') {
    if (!journal)
      return (
        <Modal title={copy.edit} onClose={onClose}>
          <p role="status">{t(error || 'Загрузка раздела…')}</p>
          {error && (
            <button type="button" className="button" onClick={retry}>
              {copy.refresh}
            </button>
          )}
        </Modal>
      );
    const marks = journal.students.find((entry) => entry.studentId === student.id)?.marks;
    const block = resultBlocks.find((entry) => entry.phase === target.phase);
    if (!marks || !block || marks.stages[target.phase].opensOn !== row.date) return unavailable;
    return (
      <PeriodEditor
        result={{ student, marks }}
        block={block}
        subjectName={row.subject}
        onClose={onClose}
        permissionGranted
      />
    );
  }

  const lesson = target.kind === 'lesson' ? data.lessons.find((l) => l.id === target.id) : null;
  if (
    target.kind === 'lesson' &&
    (!lesson ||
      !owns(lesson) ||
      lesson.archivedAt ||
      lesson.status === 'cancelled' ||
      lesson.date !== row.date)
  )
    return unavailable;
  const assignments = data.assignments.filter(
    (item) =>
      owns(item) &&
      (lesson
        ? item.lessonId === lesson.id
        : item.id === target.id &&
          !item.lessonId &&
          campusDate(Date.parse(item.dueAt)) === row.date),
  );
  const works = assignments.flatMap((assignment) => {
    const work = data.submissions.find(
      (s) => s.assignmentId === assignment.id && s.studentId === student.id,
    );
    return work ? [{ assignment, work }] : [];
  });
  const reviewed = works.filter(({ work }) => work.status === 'reviewed');
  const record =
    lesson && data.grades.find((g) => g.lessonId === lesson.id && g.studentId === student.id);
  if (lesson && !reviewed.length && (record || !works.length)) {
    return (
      <GradeEditor
        lesson={lesson}
        student={student}
        record={record || undefined}
        onClose={onClose}
        permissionGranted
      />
    );
  }
  const choices = reviewed.length ? reviewed : works;
  const choice =
    choices.length === 1 ? choices[0] : choices.find(({ work }) => work.id === selectedWork);
  if (choice)
    return <ReviewWorkspace {...choice} student={student} onBack={onClose} permissionGranted />;
  if (!choices.length) return unavailable;
  return (
    <Modal title={copy.selectWork} onClose={onClose}>
      <p className="mb">
        {student.name} · {row.subject}
      </p>
      <div className="stack">
        {choices.map(({ assignment, work }) => (
          <button
            key={work.id}
            type="button"
            className="button"
            onClick={() => setSelectedWork(work.id)}
          >
            {assignment.title}
          </button>
        ))}
      </div>
    </Modal>
  );
}
