-- Apply inside the experiment seed transaction. Preserve room IDs used by lessons.
INSERT INTO school_buildings(id, name, address) VALUES
  ('aiu-building-7', 'Учебный корпус №7', 'Астана, ул. Жиембет жырау, 2')
ON CONFLICT(id) DO UPDATE SET name=excluded.name, address=excluded.address;

-- The legacy IT building used number 6 for the address now catalogued as number 7.
UPDATE school_room_buildings SET building_id='aiu-building-7'
WHERE building_id='aiu-building-6' AND EXISTS (
  SELECT 1 FROM school_buildings WHERE id='aiu-building-6' AND address LIKE '%Жиембет%'
);
UPDATE school_faculty_buildings SET building_id='aiu-building-7'
WHERE building_id='aiu-building-6' AND EXISTS (
  SELECT 1 FROM school_buildings WHERE id='aiu-building-6' AND address LIKE '%Жиембет%'
);

INSERT INTO school_buildings(id,name,address) VALUES
  ('aiu-building-1','Учебный корпус №1','Астана, пр. Кабанбай батыра, 8'),
  ('aiu-building-2','Учебный корпус №2','Астана, пр. Кабанбай батыра, 8'),
  ('aiu-building-4','Учебный корпус №4','Астана, ул. Мухтар Ауэзова, 46/1'),
  ('aiu-building-5','Учебный корпус №5','Астана, ул. Коргалжын 13д'),
  ('aiu-building-6','Учебный корпус №6','Астана, ул. Коргалжын 13б'),
  ('aiu-building-8','Учебный корпус №8','Астана, ул. Сыганак, 5а')
ON CONFLICT(id) DO UPDATE SET name=excluded.name,address=excluded.address;

WITH labels AS (
  SELECT r.id, 'Ауд. ' || r.number || ' · ' || b.name || ' · ' ||
    replace(b.address,'Астана, ','') AS new_name
  FROM school_rooms r JOIN school_room_buildings rb ON rb.room_id=r.id
  JOIN school_buildings b ON b.id=rb.building_id
  WHERE r.number IS NOT NULL AND r.name LIKE 'Ауд. % · %'
)
UPDATE school_rooms r SET name=l.new_name,name_key=lower(l.new_name),version=r.version+1
FROM labels l WHERE r.id=l.id AND r.name<>l.new_name;

-- Demo rooms in buildings previously absent from the directory.
WITH rooms(id,bn,number,capacity,kind) AS (VALUES
  ('aiu-demo-room-1-101',1,'101',60,'lecture'), ('aiu-demo-room-1-202',1,'202',35,'ordinary'),
  ('aiu-demo-room-6-101',6,'101',60,'lecture'), ('aiu-demo-room-6-202',6,'202',35,'ordinary'),
  ('aiu-demo-room-8-101',8,'101',60,'lecture'), ('aiu-demo-room-8-202',8,'202',35,'ordinary'),
  ('aiu-demo-room-2-sport',2,'С1',50,'ordinary')
), labeled AS (
  SELECT r.*, (CASE WHEN r.number='С1' THEN 'Спортивный зал' ELSE 'Ауд. '||r.number END)
    ||' · '||b.name||' · '||replace(b.address,'Астана, ','') AS label
  FROM rooms r JOIN school_buildings b ON b.id='aiu-building-'||r.bn
)
INSERT INTO school_rooms(id,name,name_key,number,floor,capacity,type)
SELECT id,label,lower(label),number,CASE WHEN number='202' THEN 2 ELSE 1 END,capacity,kind
FROM labeled ON CONFLICT(id) DO NOTHING;
INSERT INTO school_room_buildings(room_id,building_id)
SELECT r.id,'aiu-building-'||split_part(r.id,'-',4) FROM school_rooms r WHERE
r.id IN ('aiu-demo-room-1-101','aiu-demo-room-1-202','aiu-demo-room-6-101','aiu-demo-room-6-202',
'aiu-demo-room-8-101','aiu-demo-room-8-202','aiu-demo-room-2-sport')
ON CONFLICT(room_id) DO NOTHING;

-- The source fixture only had autumn plans. Continue its courses into the spring
-- for demo groups that have no spring plan, preserving any plans created by staff.
INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester)
SELECT fall.group_id,fall.subject_id,fall.academic_year,2 FROM school_group_subjects fall
WHERE fall.academic_year=2026 AND fall.semester=1 AND NOT EXISTS (
  SELECT 1 FROM school_group_subjects spring WHERE spring.group_id=fall.group_id
    AND spring.academic_year=fall.academic_year AND spring.semester=2
) ON CONFLICT DO NOTHING;
INSERT INTO school_subjects(id,name,name_key) VALUES ('aiu-demo-pe','Физическая культура','физическая культура')
ON CONFLICT(name_key) DO NOTHING;
INSERT INTO school_group_subjects(group_id,subject_id,academic_year,semester)
SELECT g.id,s.id,2026,2 FROM school_groups g CROSS JOIN school_subjects s
WHERE g.intake_year IN (2025,2026) AND s.name_key='физическая культура'
AND EXISTS (SELECT 1 FROM school_group_subjects gs WHERE gs.group_id=g.id AND gs.academic_year=2026)
ON CONFLICT DO NOTHING;

-- Shared courses keep the same home building regardless of the student's school.
-- Prefer the most frequently timetabled building; consult curricula for new courses.
CREATE TABLE IF NOT EXISTS school_subject_buildings (
  subject_id TEXT PRIMARY KEY REFERENCES school_subjects(id) ON DELETE CASCADE,
  building_id TEXT NOT NULL REFERENCES school_buildings(id)
);
WITH choices AS (
  SELECT s.id AS subject_id, b.id AS building_id, 0 AS priority, 1 AS uses
  FROM school_subjects s JOIN school_buildings b ON
    (s.name_key='физическая культура' AND b.id='aiu-building-2') OR
    (s.name_key='базы данных' AND b.id='aiu-building-7')
  UNION ALL
  SELECT l.subject_id,rb.building_id,1,COUNT(*)
  FROM school_lessons l JOIN school_room_buildings rb ON rb.room_id=l.room_id
  WHERE l.archived_at IS NULL AND l.status='scheduled' GROUP BY l.subject_id,rb.building_id
  UNION ALL
  SELECT gs.subject_id,fb.building_id,2,COUNT(DISTINCT g.id)
  FROM school_group_subjects gs JOIN school_groups g ON g.id=gs.group_id
  JOIN school_programs p ON p.code=g.program
  JOIN school_faculty_buildings fb ON fb.faculty_id=p.faculty_id GROUP BY gs.subject_id,fb.building_id
), ranked AS (
  SELECT *,row_number() OVER (PARTITION BY subject_id ORDER BY priority,uses DESC,building_id) AS rank
  FROM choices
)
INSERT INTO school_subject_buildings(subject_id,building_id)
SELECT subject_id,building_id FROM ranked WHERE rank=1 ON CONFLICT(subject_id) DO NOTHING;

-- AIU lists the accelerated computer engineering program under a separate code.
-- https://aiu.kz/programs/bachelor/141?lang=ru
INSERT INTO school_program_track_codes(program_code,admission_track,official_code)
SELECT code,'college','6B06104' FROM school_programs WHERE code='VTIPO' AND official_code='6B06101'
ON CONFLICT(program_code,admission_track) DO UPDATE SET official_code=excluded.official_code;
