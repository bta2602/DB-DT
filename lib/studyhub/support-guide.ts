import type { Role } from './api-contract';
import type { Locale } from './i18n';

type Words = [ru: string, kk: string, en: string];
type Topic = { roles: Role[]; path: string; words: string; title: Words; answer: Words };
const everyone: Role[] = ['student', 'teacher', 'dean', 'admin'];
const staff: Role[] = ['teacher', 'dean', 'admin'];
const topics: Topic[] = [
  {
    roles: ['admin'],
    path: '/people',
    words:
      'пользоват создать групп зачисл студента тірке топ студент group enrollment roster create account user',
    title: [
      'Как зачислить студента в группу?',
      'Студентті топқа қалай қосамын?',
      'How do I assign a student to a group?',
    ],
    answer: [
      'Откройте «Пользователи и группы». Найдите студента и в форме редактирования укажите его группу. Для новой группы укажите специальность, год поступления, язык и основание поступления.',
      '«Пайдаланушылар мен топтар» бөлімінде студентті тауып, өңдеу формасында тобын таңдаңыз. Жаңа топқа мамандықты, қабылдау жылын, тілді және қабылдау негізін көрсетіңіз.',
      'Open Users and groups, find the student and choose their group in the edit form. For a new group, specify the program, intake year, language and admission track.',
    ],
  },
  {
    roles: ['admin', 'dean'],
    path: '/schedule',
    words: 'назначить занятие аудитори кабинет тағайын аудитория book classroom lecture',
    title: [
      'Как назначить аудиторию для занятия?',
      'Сабаққа аудиторияны қалай таңдаймын?',
      'How do I assign a classroom?',
    ],
    answer: [
      'В расписании нажмите «Добавить занятие». Для лекции или практики выберите дату и время. Администратор выбирает корпус и доступную аудиторию. Для декана корпус уже определён его школой. Для СРСП достаточно связанной практики.',
      'Кестеде «Сабақ қосу» түймесін басыңыз. Дәріс немесе практикаға күн мен уақытты таңдаңыз. Әкімші корпус пен бос аудиторияны таңдайды, деканның корпусы мектебі бойынша белгіленген. СОӨЖ үшін практика таңдалады.',
      'In Schedule choose Add class. Select a date and time for a lecture or practice. Administrators choose a building and room, while the dean’s school determines their building. For independent study select the linked practice.',
    ],
  },
  {
    roles: ['student'],
    path: '/documents',
    words:
      'справ документ транскрип ведомост общежити мобильност pdf анықт құжат жатақхана ұтқырлық transcript certificate document dormitory mobility',
    title: ['Как получить справку?', 'Анықтаманы қалай аламын?', 'How do I get a certificate?'],
    answer: [
      'В разделе «Справки» выберите вид документа, язык и, если нужно, семестр. Нажмите «Сформировать справку», чтобы увидеть QR-код, скачать PDF или распечатать документ. Чтобы скачать справку повторно, откройте вкладку «История выдачи». Там можно выбрать вид справки, язык и период выдачи.',
      '«Анықтамалар» бөлімінде құжаттың түрін, тілін және қажет болса семестрді таңдаңыз. «Анықтаманы дайындау» батырмасын басқанда QR-коды бар құжат ашылады. Оны басып шығаруға немесе PDF ретінде жүктеуге болады. Анықтаманы қайта жүктеу үшін «Берілген құжаттар» бөлімінен оны түрі, тілі немесе берілген күні бойынша табыңыз.',
      'In Certificates, select the document type, language and, if needed, semester. Select Generate document to see the QR code, download the PDF or print. To download a certificate again, open Issue history and filter by type, language or date of issue.',
    ],
  },
  {
    roles: ['student'],
    path: '/subjects?tools=grades',
    words: 'прогноз калькул балл оценк формул болжам есепт баға forecast calculator score grade',
    title: [
      'Как посчитать итоговую оценку?',
      'Қорытынды бағаны қалай есептеймін?',
      'How do I estimate my grade?',
    ],
    answer: [
      'Откройте «Калькулятор и прогноз». Введите Р1, Р2 и экзамен, чтобы проверить сценарий. Формула — 30% Р1, 30% Р2 и 40% экзамена. Кнопка прогноза ниже использует выставленные баллы по предмету.',
      '«Калькулятор және болжам» бөлімінде Р1, Р2 және емтихан балдарын енгізіңіз. Р1 мен Р2 әрқайсысы 30%, емтихан 40% құрайды. Төмендегі болжам пән бойынша қойылған балдарды пайдаланады.',
      'Open Calculator and forecast. Enter R1, R2 and the exam score to try a scenario. R1 and R2 each weigh 30%, the exam 40%. The forecast below uses the marks recorded for the subject.',
    ],
  },
  {
    roles: ['student'],
    path: '/tasks',
    words: 'задан файл сдавать сдать тапсы файл task submit attach homework',
    title: ['Как сдать работу?', 'Жұмысты қалай тапсырамын?', 'How do I submit work?'],
    answer: [
      'В разделе «Задания» откройте нужную работу. Прочитайте условия, скачайте вложение преподавателя, если оно есть, и отправьте свой файл в карточке задания.',
      '«Тапсырмалар» бөлімінде жұмысты ашыңыз. Шартын оқып, оқытушының тіркемесі болса жүктеп алыңыз, содан кейін өз файлыңызды жіберіңіз.',
      'Open Tasks and select the assignment. Read its instructions, download the instructor’s attachment if present, then upload your file in the assignment.',
    ],
  },
  {
    roles: ['teacher', 'dean'],
    path: '/journal',
    words: 'журнал недел лекци практик срсп апт бағ журнал week journal lecture grade',
    title: [
      'Как заполнить журнал за неделю?',
      'Апталық журналды қалай толтырамын?',
      'How do I use the weekly journal?',
    ],
    answer: [
      'Откройте «Журнал», выберите группу и предмет. Выберите неделю над таблицей стрелками, из списка или по номеру. Найдите студента в левом столбце и нужный вид занятия. Для давних недель сначала оформите запрос на изменение.',
      'Журналда топ пен пәнді таңдаңыз. Кестенің үстінде аптаны көрсеткімен, тізімнен немесе нөмірмен таңдаңыз. Сол жақтан студентті, содан кейін сабақ түрін табыңыз. Ескі бағаны өзгертуге рұқсат сұраңыз.',
      'Open Journal, choose the group and subject, then select a week using the arrows, list or week number. Find the student on the left and the lesson type across the top. Request approval first for older marks.',
    ],
  },
  {
    roles: ['teacher', 'dean'],
    path: '/assignments',
    words: 'задан прикреп файл публикац тапсыр тірке тапсырма publish assign attach deadline',
    title: [
      'Как опубликовать задание с файлом?',
      'Файлмен тапсырманы қалай жариялаймын?',
      'How do I attach a file to an assignment?',
    ],
    answer: [
      'В «Мои задания» нажмите «Создать задание». Выберите группу, предмет, практику или СРСП и дату занятия. Укажите название, условия и срок, прикрепите файл и опубликуйте.',
      '«Менің тапсырмаларым» бөлімінде тапсырма жасаңыз. Топты, пәнді, практиканы немесе СОӨЖ-ді және күнді таңдаңыз. Атауын, шартын және мерзімін енгізіп, файлды тіркеп жариялаңыз.',
      'Open My assignments and create an assignment. Choose the group, subject, practice or independent study, and a class date. Enter the title, instructions and deadline, attach your file, then publish.',
    ],
  },
  {
    roles: staff,
    path: '/grade-requests',
    words:
      'разреш соглас одобр прошл заявк рұқсат өтінім бекіт approval permission request historical change',
    title: [
      'Как согласовать изменение оценки?',
      'Бағаны өзгертуге рұқсатты қалай аламын?',
      'How do grade change approvals work?',
    ],
    answer: [
      'Оценки текущей и предыдущей недели можно менять в журнале. Для более ранней оценки отправьте запрос декану своей школы или администратору. После одобрения откройте «Запросы на изменение оценок», нажмите «Изменить оценку» в своей заявке и сохраните исправление. Разрешение действует на одно сохранение.',
      'Ағымдағы және өткен аптаның бағаларын журналда өзгерте аласыз. Бұрынғы бағаны өзгерту үшін мектебіңіздің деканына немесе әкімшіге өтінім беріңіз. Мақұлданған соң «Бағаны өзгерту өтінімдері» бөлімінде өз өтініміңізді ашып, «Бағаны өзгерту» түймесін басыңыз. Рұқсат бір түзетуді сақтауға беріледі.',
      'You can edit marks for this week and the previous week in the journal. For an older mark, request approval from your school dean or an administrator. Once approved, open Grade change requests, select Change grade on your request and save the correction. Each approval allows one save.',
    ],
  },
  {
    roles: ['admin', 'dean', 'teacher'],
    path: '/statistics',
    words: 'статист групп отчёт отчет көрсеткіш топ statistic report overview',
    title: [
      'Где посмотреть статистику групп?',
      'Топ статистикасын қайдан көремін?',
      'Where are the group statistics?',
    ],
    answer: [
      'Откройте «Статистика» и выберите «По группам» или «По преподавателям». Преподаватель видит свои назначения, декан — свою школу и свои занятия, администратор — весь университет.',
      '«Статистика» бөлімінде топтар немесе оқытушылар бойынша көріністі таңдаңыз. Оқытушы өз сабақтарын, декан мектебі мен өз сабақтарын, әкімші бүкіл университетті көреді.',
      'Open Statistics, then choose By group or By instructor. Instructors see their own teaching, deans their school and teaching, and administrators the whole university.',
    ],
  },
  {
    roles: everyone,
    path: '/schedule',
    words:
      'распис корпус адрес аудитори навигатор маршрут карт 2гис кесте мекенжай ғимарат schedule building room address map week',
    title: [
      'Как найти корпус занятия?',
      'Сабақ өтетін корпусты қалай табамын?',
      'How do I find the class building?',
    ],
    answer: [
      'В расписании выберите день или неделю и откройте занятие. Если в списке больше двух пар, нажмите «Ещё занятий». Рядом с адресом корпуса нажмите «Открыть в 2ГИС» и подтвердите переход. СРСП можно найти в журнале.',
      'Кестеден күнді немесе аптаны таңдап, сабақты ашыңыз. Тізімде екіден көп сабақ болса, «Басқа сабақтар» түймесін басыңыз. Мекенжай жанындағы «2GIS-те ашу» түймесін басып, өтуді растаңыз. ОСӨЖ журналда көрсетіледі.',
      'Open the day or week in Schedule and select a class. When a day lists more than two classes, choose More classes. Choose Open in 2GIS next to the building address and confirm. Guided independent study is listed in the gradebook.',
    ],
  },
  {
    roles: everyone,
    path: '/profile',
    words:
      'профил язык выход имя фамил отчеств рожден исправлен тем тіл профиль шығу туған profile name birth correction language logout theme',
    title: [
      'Как изменить профиль или язык?',
      'Профильді немесе тілді қалай өзгертемін?',
      'How do I change my profile or language?',
    ],
    answer: [
      'Нажмите на аватар справа вверху. Чтобы исправить ФИО или дату рождения, откройте запрос на изменение личных данных и укажите правильные значения. Решение администратора появится в профиле. Ниже можно выбрать язык и тему или выйти из аккаунта.',
      'Жоғарғы оң жақтағы аватарды басыңыз. Аты-жөніңізді немесе туған күніңізді түзету үшін жеке деректерді өзгертуге өтініш беріп, дұрыс мәліметтерді енгізіңіз. Әкімшінің шешімі профильде көрсетіледі. Төменде тіл мен тақырыпты таңдауға немесе аккаунттан шығуға болады.',
      'Select your avatar in the top-right corner. To correct your name or date of birth, open the personal details request and enter the correct values. The administrator’s decision appears in your profile. Language, theme and sign-out controls are below.',
    ],
  },
  {
    roles: everyone,
    path: '/profile',
    words: 'фото фотограф аватар сурет фотосурет photo portrait upload picture avatar',
    title: [
      'Как поставить своё фото профиля?',
      'Профильге фотомды қалай қоямын?',
      'How do I upload my profile photo?',
    ],
    answer: [
      'Откройте «Мой профиль» и нажмите карандаш на аватаре. Выберите фото, настройте масштаб и передвиньте снимок в рамке. Примените кадр, проверьте миниатюру и нажмите «Сохранить».',
      '«Менің профилім» бөлімін ашып, аватардағы қарындашты басыңыз. Фотосуретті таңдап, масштабын реттеңіз және кадр ішіне орналастырыңыз. Кадрды қолданып, шағын суретті тексеріңіз де, «Сақтау» түймесін басыңыз.',
      'Open My profile and select the pencil on your avatar. Choose a photo, adjust the zoom and drag the image into position. Apply the crop, check the preview and select Save.',
    ],
  },
  {
    roles: everyone,
    path: '/schedule',
    words:
      'расписани календар недел день ежеднев күнтізбе күндік апталық кесте daily weekly timetable calendar view',
    title: [
      'Как посмотреть пары на другой день?',
      'Басқа күннің сабақтарын қалай көремін?',
      'How do I see classes on another day?',
    ],
    answer: [
      'Откройте «Расписание» и переключитесь на день или неделю. Стрелками рядом с датой перейдите к нужному периоду. Нажмите на занятие, чтобы увидеть подробности.',
      '«Кестені» ашып, күн немесе апта көрінісін таңдаңыз. Күннің жанындағы көрсеткілермен қажетті кезеңге өтіңіз. Сабақ туралы толық ақпаратты көру үшін оны басыңыз.',
      'Open Schedule and choose the day or week view. Use the arrows next to the date to reach the period you need. Select a class to see its details.',
    ],
  },
  {
    roles: ['student'],
    path: '/subjects',
    words:
      'материал методич скачать пән материал жүктеу оқу материалы handout course materials download',
    title: [
      'Где скачать материалы по предмету?',
      'Пән материалдарын қайдан жүктеймін?',
      'Where can I download course materials?',
    ],
    answer: [
      'Откройте «Журнал (ЖТУ)», выберите предмет и вкладку «Материалы». Нажмите на название файла, чтобы скачать его. Здесь появляются файлы, которые преподаватель добавил к предмету.',
      'Журналды ашып, пәнді және «Материалдар» қойындысын таңдаңыз. Файлды жүктеу үшін атауын басыңыз. Бұл жерде оқытушы пәнге қосқан файлдар көрсетіледі.',
      'Open the grade journal and choose the subject. On the Materials tab, select a file name to download it. This tab lists the files your instructor added to that subject.',
    ],
  },
  {
    roles: ['teacher', 'dean'],
    path: '/review',
    words:
      'доработк вернут проверк реценз пікір пысықтау түзету revision feedback review return submission',
    title: [
      'Как вернуть работу на доработку?',
      'Жұмысты түзетуге қалай қайтарамын?',
      'How do I return work for revision?',
    ],
    answer: [
      'Откройте «Проверка работ» и выберите сдачу студента. В поле комментария опишите, что нужно исправить. Нажмите «Вернуть на доработку», чтобы студент получил ваше замечание.',
      '«Жұмыстарды тексеру» бөлімінде студенттің жіберген жұмысын ашыңыз. Түсініктеме өрісіне нені түзету керегін жазыңыз. Жұмысты студентке ескертпемен бірге түзетуге қайтарыңыз.',
      'Open the review queue and choose a student submission. In the comment field, describe what needs to change. Select Return for revision to send the feedback to the student.',
    ],
  },
  {
    roles: ['admin'],
    path: '/rooms',
    words:
      'свободн занятост вместимост этаж корпус бос қабат сыйымдылығы free occupancy capacity floor rooms',
    title: [
      'Как найти свободную аудиторию в корпусе?',
      'Корпустан бос аудиторияны қалай табамын?',
      'How do I find a free room in a building?',
    ],
    answer: [
      'В разделе «Аудитории» выберите корпус. Укажите «Свободна» в фильтре занятости. Сверьте этаж и вместимость подходящих помещений в таблице.',
      '«Аудиториялар» бөлімінен корпусты таңдаңыз. Бос аудиторияларды көру үшін бос орын сүзгісін қолданыңыз. Кестеден бөлмелердің қабаты мен сыйымдылығын тексеріңіз.',
      'Open Rooms and choose the building. In the occupancy filter, select free rooms. Use the table to compare the floor and capacity of the available rooms.',
    ],
  },
];
export function supportGuide(role: Role, locale: Locale, awaitingGroup = false) {
  const index = { ru: 0, kk: 1, en: 2 }[locale];
  return topics
    .filter((item) => item.roles.includes(role) && (!awaitingGroup || item.path !== '/documents'))
    .map((item) => ({
      path: item.path,
      title: item.title[index],
      answer: item.answer[index],
      words: item.words,
    }));
}
export function helpMatch(role: Role, locale: Locale, text: string) {
  const normalized = text.toLocaleLowerCase(locale);
  return supportGuide(role, locale)
    .map((topic) => ({
      topic,
      rank:
        topic.words.split(' ').filter((word) => normalized.includes(word)).length +
        (normalized === topic.title.toLocaleLowerCase(locale) ? 10 : 0),
    }))
    .sort((a, b) => b.rank - a.rank)[0];
}
