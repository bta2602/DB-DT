import { getDatabase, runTransaction } from '../../database/connection.mjs';
import { deanGroupSql } from '../../database/university-directory.mjs';
import { AuthError } from './auth-store.mjs';

// The bell is a recent-activity feed. Read receipts belong to the active role profile.
const pageSize = 30;

async function feed(db, user, now) {
  const until = new Date(now).toISOString();
  const parts = [];
  const values = [];
  function add(query, ...bindings) {
    parts.push(query);
    values.push(...bindings);
  }
  add(
    `SELECT 'announcement' AS kind,id AS item,published_at AS stamp,title AS detail,body AS extra
    FROM school_announcements WHERE published_at<=?`,
    until,
  );

  if (user.role === 'student') {
    if (user.groupId) {
      add(
        `SELECT 'enrolled',g.id,n.occurred_at,g.name,'' FROM school_group_notifications n
        JOIN school_groups g ON g.id=n.group_id WHERE n.student_id=? AND n.group_id=?`,
        user.id,
        user.groupId,
      );
      add(
        `SELECT n.kind,n.id,n.occurred_at,a.title,a.id
        FROM school_work_notifications n JOIN school_assignments a ON a.id=n.assignment_id
        WHERE a.group_id=? AND (n.student_id IS NULL OR n.student_id=?)`,
        user.groupId,
        user.id,
      );
      add(
        `SELECT 'deadline',a.id,a.due_at,a.title,''
        FROM school_assignments a WHERE a.group_id=? AND a.due_at>? AND a.due_at<=?
        AND NOT EXISTS (SELECT 1 FROM school_submissions s WHERE s.assignment_id=a.id
          AND s.student_id=? AND s.status IN ('submitted','reviewed'))`,
        user.groupId,
        until,
        new Date(now + 3 * 86400000).toISOString(),
        user.id,
      );
    } else {
      add(
        `SELECT 'welcome',user_id,accepted_at,'','' FROM auth_registration_consents WHERE user_id=?`,
        user.id,
      );
    }
  }
  if (user.role === 'teacher' || user.role === 'dean') {
    add(
      `SELECT 'submission',s.id,s.submitted_at,a.title,''
      FROM school_assignments a JOIN school_submissions s ON s.assignment_id=a.id
      WHERE a.teacher_id=? AND s.status='submitted'`,
      user.id,
    );
    add(
      `SELECT r.status,r.id,r.decided_at,g.name,r.target_label FROM school_grade_permissions r
      JOIN school_groups g ON g.id=r.group_id WHERE r.teacher_id=? AND r.status IN ('approved','denied')`,
      user.id,
    );
  }
  if (user.role === 'dean' || user.role === 'admin') {
    const dean = user.role === 'dean';
    add(
      `SELECT 'permission',r.id,r.created_at,g.name,r.target_label FROM school_grade_permissions r
      JOIN school_groups g ON g.id=r.group_id WHERE r.status='pending' AND r.teacher_id<>?
      ${dean ? 'AND r.group_id IN (' + deanGroupSql + ')' : ''}`,
      user.id,
      ...(dean ? [user.id] : []),
    );
  }
  if (user.role === 'admin') {
    add(`SELECT 'registration',c.user_id,c.accepted_at,u.name,'' FROM auth_registration_consents c
      JOIN auth_users u ON u.id=c.user_id WHERE u.role='student' AND u.group_id IS NULL`);
    add(`SELECT 'correction',r.id,r.submitted_at,u.name,'' FROM auth_profile_corrections r
      JOIN auth_users u ON u.id=r.account_id WHERE r.status='pending'`);
  }

  const rows = await db
    .prepare(
      `WITH events(kind,item,stamp,detail,extra) AS (
      ${parts.join(' UNION ALL ')}
    ), recent AS (
      SELECT *,kind || ':' || item || ':' || stamp AS event_key FROM events
      ORDER BY CASE WHEN kind='deadline' THEN 0 ELSE 1 END,
        CASE WHEN kind='deadline' THEN stamp END ASC,stamp DESC,kind,item LIMIT ${pageSize}
    ) SELECT e.*,r.event_key AS receipt FROM recent e LEFT JOIN auth_notification_reads r
      ON r.user_id=? AND r.event_key=e.event_key
      ORDER BY CASE WHEN kind='deadline' THEN 0 ELSE 1 END,
        CASE WHEN kind='deadline' THEN stamp END ASC,stamp DESC,kind,item`,
    )
    .all(...values, user.id);
  return rows.map(({ kind, item, stamp, detail, extra, event_key, receipt }) => ({
    key: event_key,
    kind,
    at: stamp,
    detail,
    extra: ['assignment', 'reviewed', 'revision'].includes(kind) ? '' : extra,
    read: receipt !== null,
    href: notificationLink(kind, item, extra),
  }));
}

function notificationLink(kind, id, extra) {
  switch (kind) {
    case 'enrolled':
      return '/schedule';
    case 'assignment':
    case 'reviewed':
    case 'revision':
      return '/tasks?assignment=' + encodeURIComponent(extra);
    case 'deadline':
      return '/tasks?assignment=' + encodeURIComponent(id);
    case 'submission':
      return '/review?work=' + encodeURIComponent(id);
    case 'permission':
    case 'approved':
    case 'denied':
      return '/grade-requests';
    case 'registration':
      return '/people?tab=new';
    case 'correction':
      return '/people';
    case 'welcome':
      return '/welcome';
    default:
      return null;
  }
}

export async function listNotifications(user) {
  return { items: await feed(await getDatabase(), user, Date.now()) };
}

export async function readNotifications(user, keys) {
  if (
    !Array.isArray(keys) ||
    !keys.length ||
    keys.length > pageSize ||
    keys.some((key) => typeof key !== 'string' || !key.length || key.length > 240)
  ) {
    throw new AuthError(422, 'INVALID_NOTIFICATION', 'Некорректный запрос.');
  }
  return runTransaction(async (db) => {
    const items = await feed(db, user, Date.now());
    const selected = items.filter((item) => !item.read && keys.includes(item.key));
    if (selected.length) {
      await db
        .prepare(
          `INSERT INTO auth_notification_reads(user_id,event_key)
        VALUES ${selected.map(() => '(?,?)').join(',')} ON CONFLICT(user_id,event_key) DO NOTHING`,
        )
        .run(...selected.flatMap((item) => [user.id, item.key]));
      for (const item of selected) item.read = true;
    }
    return { items };
  });
}
