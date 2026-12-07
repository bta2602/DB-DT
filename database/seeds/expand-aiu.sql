-- Build parallel teaching allocations from the verified, conflict-free AIU term.
-- Independent instructors and rooms allow each new cohort to use the source timetable.
INSERT INTO auth_users(id,email,role,name,family_name,given_name,patronymic,password_hash,created_at)
SELECT id,email,role,name,family_name,given_name,patronymic,password_hash,1787529600000
FROM expanded_people WHERE role='teacher';

UPDATE school_groups g SET name=f.name,name_key=lower(f.name),version=g.version+1
FROM (
  SELECT g.id,
    CASE g.program WHEN 'DS' THEN 'DS' WHEN 'FIN' THEN 'ФИН' WHEN 'GEO' THEN 'ГЕО' WHEN 'GD' THEN 'ГД' END
    ||'-'||right(g.intake_year::text,2)|| CASE g.language WHEN 'kk' THEN 'А' WHEN 'ru' THEN 'Б' END AS name
  FROM school_groups g WHERE g.id IN (SELECT source FROM expanded_groups)
) f WHERE f.id=g.id AND g.name IS DISTINCT FROM f.name;

INSERT INTO school_groups(id,name,name_key,course,curator_id,program,intake_year,language,admission_track)
SELECT e.id,e.name,lower(e.name),2026-e.year+1,'x'||e.wave||'-'||g.curator_id,g.program,e.year,g.language,e.track
FROM expanded_groups e JOIN school_groups g ON g.id=e.source;

INSERT INTO auth_users(id,email,role,name,family_name,given_name,patronymic,password_hash,group_id,created_at)
SELECT id,email,role,name,family_name,given_name,patronymic,password_hash,group_id,1787529600000
FROM expanded_people WHERE role='student';

CREATE TEMP TABLE expanded_rooms ON COMMIT DROP AS
SELECT DISTINCT m.*, ('Ауд. '||m.number||' · '||b.name||' · '||replace(b.address,'Астана, ','')) name
FROM (
  SELECT e.wave,'x'||e.wave||'-'||r.id id,r.id source,rb.building_id,r.type,
    1+(e.template-1)%3 floor,
    ((1+(e.template-1)%3)*100+(substring(b.id from '[0-9]+$'))::int*10+
      3+(e.template-1)%2+3*(e.wave-1))::text number
  FROM expanded_groups e JOIN school_lessons l ON l.group_id=e.source
  JOIN school_rooms r ON r.id=l.room_id JOIN school_room_buildings rb ON rb.room_id=r.id
  JOIN school_buildings b ON b.id=rb.building_id
  WHERE l.archived_at IS NULL AND l.id LIKE 'aiu26-%'
) m JOIN school_buildings b ON b.id=m.building_id;

INSERT INTO school_rooms(id,name,name_key,number,floor,type,capacity)
SELECT id,name,lower(name),number,floor,type,28 FROM expanded_rooms;
INSERT INTO school_room_buildings(room_id,building_id)
SELECT id,building_id FROM expanded_rooms;

INSERT INTO school_teacher_subjects(teacher_id,subject_id)
SELECT p.id,t.subject_id FROM expanded_people p JOIN school_teacher_subjects t
ON t.teacher_id=substring(p.id from 4) WHERE p.role='teacher';
INSERT INTO school_teacher_languages(teacher_id,language)
SELECT p.id,t.language FROM expanded_people p JOIN school_teacher_languages t
ON t.teacher_id=substring(p.id from 4) WHERE p.role='teacher';
INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester)
SELECT e.id,c.subject_id,c.academic_year,c.semester FROM expanded_groups e JOIN school_group_subjects c
ON c.group_id=e.source WHERE c.academic_year=2026 AND c.semester=1;
INSERT INTO school_teaching_assignments(teacher_id,group_id,subject_id)
SELECT 'x'||e.wave||'-'||a.teacher_id,e.id,a.subject_id
FROM expanded_groups e JOIN school_teaching_assignments a ON a.group_id=e.source;

CREATE TEMP TABLE expanded_lessons ON COMMIT DROP AS
SELECT 'x'||e.wave||'-'||l.id id,e.id group_id,l.subject_id,'x'||e.wave||'-'||l.teacher_id teacher_id,
  CASE WHEN l.room_id IS NOT NULL THEN 'x'||e.wave||'-'||l.room_id END room_id,l.starts_at,l.ends_at,l.kind,l.status,l.note,
  CASE WHEN l.practice_id IS NOT NULL THEN 'x'||e.wave||'-'||l.practice_id END practice_id,l.slot_id,l.academic_year,l.semester
FROM expanded_groups e JOIN school_lessons l ON l.group_id=e.source
WHERE l.archived_at IS NULL AND l.id LIKE 'aiu26-%';
INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,note,practice_id,slot_id,academic_year,semester)
SELECT id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,note,practice_id,slot_id,academic_year,semester
FROM expanded_lessons WHERE kind<>'srsp';
INSERT INTO school_lessons(id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,note,practice_id,slot_id,academic_year,semester)
SELECT id,group_id,subject_id,teacher_id,room_id,starts_at,ends_at,kind,status,note,practice_id,slot_id,academic_year,semester
FROM expanded_lessons WHERE kind='srsp';

CREATE TEMP TABLE expanded_work ON COMMIT DROP AS
SELECT w.*, CASE WHEN week%2=0 THEN 'practice' ELSE 'srsp' END AS type,
  CASE WHEN week%2=0 THEN practice_id ELSE srsp_id END AS lesson_id
FROM (
  SELECT 'x'||e.wave||'-'||a.id id,e.id group_id,e.name group_name,a.subject_id,'x'||e.wave||'-'||a.teacher_id teacher_id,
    a.title,a.description,a.steps_json,a.due_at,p.ends_at,'x'||e.wave||'-'||p.id practice_id,'x'||e.wave||'-'||l.id srsp_id,
    row_number() OVER (PARTITION BY e.id,a.subject_id ORDER BY p.starts_at)::int week
  FROM expanded_groups e JOIN school_assignments a ON a.group_id=e.source
  JOIN school_lessons l ON l.id=a.lesson_id AND l.kind='srsp' JOIN school_lessons p ON p.id=l.practice_id
  WHERE a.id LIKE 'aiu-task-%' AND l.archived_at IS NULL AND p.archived_at IS NULL
) w;
INSERT INTO school_assignments(id,subject_id,group_id,teacher_id,title,type,description,steps_json,due_at,lesson_id)
SELECT id,subject_id,group_id,teacher_id,title,type,description,steps_json,due_at,lesson_id FROM expanded_work;

CREATE TEMP TABLE completed_controls ON COMMIT DROP AS
SELECT l.id,l.group_id,l.subject_id,l.kind,coalesce(l.ends_at,p.ends_at)::timestamptz completed
FROM expanded_lessons l LEFT JOIN expanded_lessons p ON p.id=l.practice_id
WHERE l.status='scheduled' AND coalesce(l.ends_at,p.ends_at)::timestamptz<='2026-12-05T23:59:59+05:00';
INSERT INTO school_attendance(lesson_id,student_id,status)
SELECT l.id,u.id,CASE WHEN mod(hashtextextended(l.id||u.id,812)&2147483647,47)=0 THEN 'late' ELSE 'present' END
FROM completed_controls l JOIN expanded_people u ON u.group_id=l.group_id WHERE l.kind<>'srsp';

-- A reviewed submission supplies the mark for its selected practice or SRSP. Only
-- the other sessions get a separate grade, so every completed control has one mark.
INSERT INTO school_grades(lesson_id,student_id,status,grade)
SELECT l.id,u.id,'graded',
  55+mod(hashtextextended(u.id||l.subject_id,41)&2147483647,28)::int+
     mod(hashtextextended(l.id||u.id,27)&2147483647,18)::int
FROM completed_controls l JOIN expanded_people u ON u.group_id=l.group_id
WHERE NOT EXISTS (SELECT 1 FROM expanded_work a WHERE a.lesson_id=l.id);
