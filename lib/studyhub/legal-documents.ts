import type { Locale } from './i18n';

export const legalPaths = {
  privacy: '/privacy',
  terms: '/terms',
  cookies: '/cookies',
  contacts: '/contacts',
} as const;
export type LegalPage = keyof typeof legalPaths;
export const projectMail = 'bolatovy07@gmail.com';

type Section = [title: string, text: string];
type LegalCopy = {
  titles: Record<LegalPage, string>;
  nav: string;
  home: string;
  revision: string;
  delete: string;
  law: string;
  privacy: Section[];
  terms: Section[];
  cookies: Section[];
  team: string;
  teamText: string;
  university: string;
  universityName: string;
  legalName: string;
  address: string;
  street: string;
  bin: string;
  registry: string;
  callCentre: string;
  website: string;
  email: string;
  source: string;
};

export const legalCopy: Record<Locale, LegalCopy> = {
  ru: {
    titles: {
      privacy: 'Политика конфиденциальности',
      terms: 'Условия использования',
      cookies: 'Файлы cookie',
      contacts: 'Контакты и реквизиты',
    },
    nav: 'Документы и контакты',
    home: 'В StudyHub',
    revision: 'Редакция от',
    delete: 'Запросить удаление данных в профиле',
    law: 'Закон РК «О персональных данных и их защите»',
    privacy: [
      [
        'Кто отвечает за этот сайт',
        'Экспериментальную версию StudyHub ведёт студенческая команда DB-DT. Для регистрации и проверки функций используйте демонстрационные данные. По вопросам обработки данных обращайтесь напрямую к команде.',
      ],
      [
        'Что мы обрабатываем и зачем',
        'Имя, фамилия, отчество (если указано), дата рождения, электронная почта и хеш пароля нужны для работы аккаунта. Сервер фиксирует время регистрации и версии документов, отмеченных пользователем. По желанию можно добавить фотографию профиля.',
      ],
      [
        'Кто видит учебные данные',
        'Роль и группа определяют доступ к расписанию, работам, вложениям, посещаемости и оценкам. Студент видит свою успеваемость. Преподаватели, деканы и администраторы получают доступ в пределах своих полномочий. Дата рождения отображается владельцу в личном профиле.',
      ],
      [
        'Справки с QR-кодом',
        'Когда вы формируете справку, StudyHub сохраняет её текст в вашей истории выдачи и создаёт индивидуальную ссылку. Справку можно повторно скачать из истории. Любой, кому вы передадите PDF, ссылку или QR-код, сможет прочитать эту копию без входа. При удалении аккаунта его сохранённые справки удаляются, и ссылки перестают открываться.',
      ],
      [
        'Где хранятся данные',
        'Netlify обслуживает сайт и обрабатывает технические данные веб-запросов. Аккаунты, учебные записи и загруженные файлы экспериментальной копии хранятся в Neon в регионе Франкфурт, Германия. Обработка за пределами Казахстана входит в устройство этой копии.',
      ],
      [
        'Что получает ИИ',
        'StudyHub сохраняет последние 50 вопросов и ответов Айны отдельно для каждого ролевого профиля, включая разговоры об успеваемости и самочувствии. Вы можете удалить эту историю кнопкой «Очистить диалог». Для продолжения разговора используются два предыдущих вопроса и ответа. Для подсказок по навигации в Google Gemini могут передаваться роль, язык, тема и признаки вопроса из словаря справки. Академические рекомендации и ответы о самочувствии обрабатываются средствами приложения. Для составления расписания Gemini получает численные показатели вариантов и выбранный приоритет.',
      ],
      [
        'Как долго остаются записи',
        'Учётная запись, файлы и журнал сохраняются между входами. Выход завершает сессию. При запросе удаления команда проверяет, какие данные относятся к аккаунту, какие можно удалить и есть ли основания для дальнейшего хранения. Администратор видит имя и почту заявителя, дату и статус обращения. Его письменный ответ доступен в вашем профиле.',
      ],
      [
        'Доступ, исправление и удаление',
        'В профиле можно сменить фотографию, запросить исправление ФИО или даты рождения и подать запрос на удаление. При исправлении администратор видит текущие и предложенные данные. После одобрения изменения применяются ко всем ролевым профилям аккаунта. Запрос и решение сохраняются в истории обращений. Чтобы узнать, какие сведения хранятся, исправить другие данные, отозвать согласие или обратиться без входа, напишите команде с адреса регистрации. Достаточно указать аккаунт и суть обращения. Пароль и копии документов для первого сообщения не нужны.',
      ],
    ],
    terms: [
      [
        'Назначение сервиса',
        'StudyHub — учебный проект DB-DT для демонстрации электронного журнала. Расписание, оценки, прогнозы и сформированные справки в этой копии предназначены для проверки функций. За официальными сведениями и документами обращайтесь в университет.',
      ],
      [
        'Регистрация и доступ',
        'Для регистрации укажите данные учебного профиля, ознакомьтесь с политикой конфиденциальности и примите эти условия. До назначения группы новому студенту доступна страница знакомства с университетом. Пользуйтесь выданной вам ролью и храните пароль в тайне.',
      ],
      [
        'Работы и файлы',
        'Загружайте материалы, которыми вправе делиться с участниками своей группы или курса. Используйте демонстрационные примеры. Не размещайте чужие персональные сведения, пароли, удостоверения личности или вредоносные файлы.',
      ],
      [
        'Журнал, прогноз и ИИ',
        'Автор изменения отвечает за введённые сведения. Перед сохранением проверяйте оценки и состав учебной группы. Прогноз помогает планировать учёбу, а черновик расписания публикуется после подтверждения. Решения о стипендии, допуске и пересдаче принимает университет.',
      ],
      [
        'Вопросы и прекращение использования',
        'О технической ошибке или спорной записи можно сообщить команде. Чтобы прекратить использование и запросить удаление персональных данных, воспользуйтесь формой в профиле или электронной почтой.',
      ],
    ],
    cookies: [
      [
        'Сеанс и выбор настроек',
        'studyhub_session связывает браузер с гостевой или авторизованной сессией и помогает защищать действия на сайте. Гостевой сеанс действует до часа, после входа — до 30 дней. Cookie studyhub_cookie_choice хранит ваш выбор до 365 дней.',
      ],
      [
        'Настройки по желанию',
        'С вашего разрешения studyhub_locale и studyhub_theme сохраняют язык и оформление до 365 дней. В локальном хранилище браузера могут оставаться фильтры, выбранная подгруппа и черновики проверок. Эти данные остаются на этом устройстве до очистки или отключения сохранения.',
      ],
      [
        'Как изменить выбор',
        'Можно оставить только необходимые файлы или разрешить сохранение настроек. Отказ сохраняет доступ к сайту. Выбор можно изменить в любой момент кнопкой ниже. Приложение не устанавливает рекламные cookie и не подключает счётчики посещаемости.',
      ],
    ],
    team: 'Команда проекта',
    teamText:
      'DB-DT — студенческая команда без образования юридического лица. Регистрацию, работу экспериментального сайта и обращения по персональным данным ведёт команда.',
    university: 'Справочные реквизиты университета',
    universityName: 'ТОО «Международный университет Астана»',
    legalName: 'Организация',
    address: 'Адрес',
    street: 'Казахстан, Астана, проспект Кабанбай батыра, 8',
    bin: 'БИН',
    registry: 'Канцелярия',
    callCentre: 'Кол-центр',
    website: 'Официальный сайт',
    email: 'Электронная почта',
    source: 'Реквизиты на официальном сайте AIU',
  },
  kk: {
    titles: {
      privacy: 'Құпиялылық саясаты',
      terms: 'Пайдалану шарттары',
      cookies: 'Cookie файлдары',
      contacts: 'Байланыс және деректемелер',
    },
    nav: 'Құжаттар және байланыс',
    home: 'StudyHub жүйесіне',
    revision: 'Редакция күні',
    delete: 'Профильден деректерді жоюды сұрау',
    law: 'ҚР «Дербес деректер және оларды қорғау туралы» заңы',
    privacy: [
      [
        'Сайтты кім жүргізеді',
        'StudyHub-тың тәжірибелік нұсқасын DB-DT студенттік командасы жүргізеді. Тіркелу және мүмкіндіктерді тексеру үшін үлгі деректерді пайдаланыңыз. Деректер туралы сұрақтарды командаға тікелей жолдаңыз.',
      ],
      [
        'Қандай деректер және не үшін қажет',
        'Аккаунт үшін аты-жөніңіз, әкеңіздің аты (көрсетілсе), туған күніңіз, электрондық поштаңыз және құпиясөз хеші сақталады. Сервер тіркелу уақытын және сіз белгілеген құжаттардың нұсқаларын тіркейді. Профильге фото қосу өз еркіңізде.',
      ],
      [
        'Оқу жазбаларын кім көреді',
        'Рөл мен топ сабақ кестесіне, жұмыстарға, тіркемелерге, қатысу мен бағаларға қолжетімділікті анықтайды. Студент өзінің үлгерімін көреді. Оқытушылар, декандар мен әкімшілерге өз өкілеттігіне сай қолжетімділік беріледі. Туған күн жеке профильде оның иесіне көрсетіледі.',
      ],
      [
        'QR-коды бар анықтамалар',
        'Анықтаманы дайындаған кезде StudyHub оның мәтінін сіздің берілген құжаттар тарихыңызда сақтап, жеке сілтеме жасайды. Анықтаманы тарихтан қайта жүктеуге болады. Сіз PDF файлын, сілтемені немесе QR-кодты берген кез келген адам көшірмені жүйеге кірмей оқи алады. Аккаунт жойылғанда, оған тиесілі анықтамалардың көшірмелері де жойылады және сілтемелер ашылмайды.',
      ],
      [
        'Деректер қайда сақталады',
        'Сайт Netlify платформасында жұмыс істейді. Ол веб-сұраулардың техникалық деректерін өңдейді. Тәжірибелік нұсқаның аккаунттары, оқу жазбалары және жүктелген файлдары Германияның Франкфурт өңіріндегі Neon базасында сақталады. Деректер Қазақстаннан тыс жерде өңделеді.',
      ],
      [
        'Жасанды интеллектке не беріледі',
        'StudyHub оқу үлгерімі мен көңіл күй туралы әңгімелерді қоса, Айнаға қойылған соңғы 50 сұрақ пен жауапты әр рөлдік профиль үшін бөлек сақтайды. «Диалогты тазалау» түймесімен тарихты жоюға болады. Әңгімені жалғастырғанда алдыңғы екі сұрақ пен жауап ескеріледі. Сайт бойынша көмек үшін Google Gemini жүйесіне рөл, тіл, тақырып және анықтамалық сөздіктен алынған сұрақ белгілері берілуі мүмкін. Оқу және көңіл күй туралы кеңестерді қолданба өңдейді. Кесте жасау кезінде Gemini нұсқалардың сандық көрсеткіштері мен таңдаған басымдығыңызды алады.',
      ],
      [
        'Сақтау мерзімі',
        'Аккаунт, файлдар мен журнал жүйеден шыққаннан кейін де сақталады. Жүйеден шығу сеансты аяқтайды. Жою туралы өтініш түскенде команда аккаунт деректерін, қайсысын жоюға болатынын және әрі қарай сақтауға негіз бар-жоғын тексереді. Әкімші өтініш иесінің аты-жөнін, поштасын, өтініш күні мен мәртебесін көреді. Оның жазбаша жауабы профиліңізде көрсетіледі.',
      ],
      [
        'Қарау, түзету және жою',
        'Профильде фотосуретті өзгерте аласыз, аты-жөніңізді немесе туған күніңізді түзетуге және деректерді жоюға өтініш бере аласыз. Түзету өтінішінде әкімші қазіргі және ұсынылған деректерді көреді. Өтініш мақұлданғанда өзгерістер аккаунттың барлық рөлдік профильдеріне енгізіледі. Өтініш пен шешім өтініштер тарихында сақталады. Қандай деректер сақталатынын білу, басқа мәліметті түзету, келісімді қайтарып алу немесе жүйеге кірмей өтініш беру үшін тіркелген поштаңыздан командаға жазыңыз. Аккаунтыңыз бен өтініштің мәнін көрсетіңіз. Алғашқы хатта құпиясөзді немесе құжат көшірмесін жіберудің қажеті жоқ.',
      ],
    ],
    terms: [
      [
        'Сервистің мақсаты',
        'StudyHub — электрондық журналды көрсетуге арналған DB-DT оқу жобасы. Осы нұсқадағы кесте, бағалар, болжамдар мен анықтамалар жүйені тексеруге арналған. Ресми мәліметтер мен құжаттар үшін университетке хабарласыңыз.',
      ],
      [
        'Тіркелу және кіру',
        'Оқу профилінің деректерін енгізіп, құпиялылық саясатымен танысыңыз және пайдалану шарттарын қабылдаңыз. Топ тағайындалғанша жаңа студент университетпен танысу бетін пайдаланады. Өзіңізге берілген рөлмен жұмыс істеп, құпиясөзді құпия ұстаңыз.',
      ],
      [
        'Жұмыстар мен файлдар',
        'Топқа немесе курсқа беруге құқығыңыз бар материалдарды жүктеңіз. Үлгі деректерді пайдаланыңыз. Өзгенің жеке мәліметін, құпиясөздерді, жеке куәліктерді немесе зиянды файлдарды жарияламаңыз.',
      ],
      [
        'Журнал, болжам және ЖИ',
        'Мәлімет енгізген адам оны тексереді. Сақтар алдында бағалар мен топ құрамын қарап шығыңыз. Болжам оқуды жоспарлауға көмектеседі, ал кесте жобасы растағаннан кейін жарияланады. Стипендия, емтиханға жіберу және қайта тапсыру туралы шешімді университет қабылдайды.',
      ],
      [
        'Өтініштер және пайдалануды тоқтату',
        'Техникалық қате немесе даулы жазба туралы командаға хабарлаңыз. Жүйені пайдалануды тоқтатып, деректерді жоюға өтініш беру үшін профильдегі нысанды немесе электрондық поштаны пайдаланыңыз.',
      ],
    ],
    cookies: [
      [
        'Сеанс пен таңдау',
        'studyhub_session браузерді қонақ немесе пайдаланушы сеансымен байланыстырып, сайттағы әрекеттерді қорғауға көмектеседі. Қонақ сеансы бір сағатқа дейін, жүйеге кіргеннен кейінгі сеанс 30 күнге дейін жарамды. studyhub_cookie_choice таңдауыңызды 365 күнге дейін сақтайды.',
      ],
      [
        'Қосымша баптаулар',
        'Рұқсатыңызбен studyhub_locale және studyhub_theme тіл мен көріністі 365 күнге дейін сақтайды. Браузердің жергілікті қоймасында сүзгілер, таңдалған шағын топ және тексеру жазбаларының нобайлары сақталуы мүмкін. Олар сақтау өшірілгенше немесе қойма тазаланғанша осы құрылғыда қалады.',
      ],
      [
        'Таңдауды өзгерту',
        'Тек қажетті файлдарды қалдыруға немесе баптауларды сақтауға рұқсат беруге болады. Бас тартсаңыз да, сайт қолжетімді. Таңдауыңызды төмендегі түйме арқылы кез келген уақытта өзгерте аласыз. Қолданба жарнамалық cookie файлдарын немесе келушілер есептегіштерін қолданбайды.',
      ],
    ],
    team: 'Жоба командасы',
    teamText:
      'DB-DT — заңды тұлға құрмаған студенттік команда. Эксперименттік сайт жұмысын, тіркелуді және дербес деректер туралы өтініштерді осы команда жүргізеді.',
    university: 'Университеттің анықтамалық деректемелері',
    universityName: '«Астана халықаралық университеті» ЖШС',
    legalName: 'Ұйым',
    address: 'Мекенжай',
    street: 'Қазақстан, Астана, Қабанбай батыр даңғылы, 8',
    bin: 'БСН',
    registry: 'Кеңсе',
    callCentre: 'Байланыс орталығы',
    website: 'Ресми сайт',
    email: 'Электрондық пошта',
    source: 'AIU ресми сайтындағы деректемелер',
  },
  en: {
    titles: {
      privacy: 'Privacy policy',
      terms: 'Terms of use',
      cookies: 'Cookies',
      contacts: 'Contacts and organisation details',
    },
    nav: 'Documents and contacts',
    home: 'Go to StudyHub',
    revision: 'Version dated',
    delete: 'Request data deletion in your profile',
    law: 'Kazakhstan Law on Personal Data and their Protection',
    privacy: [
      [
        'Who runs this site',
        'The DB-DT student team runs this experimental version of StudyHub. Use sample information when registering or trying its features. Contact the team directly with questions about your data.',
      ],
      [
        'What we collect and why',
        'The account uses your name, patronymic if provided, date of birth, email address and a password hash. The server records the time of registration and the versions of the documents you acknowledged. Adding a profile photo is optional.',
      ],
      [
        'Who can see academic records',
        'Your role and group determine access to timetables, coursework, attachments, attendance and marks. Students see their own results. Teachers, deans and administrators have access within their assigned responsibilities. Your birth date is shown to you in your personal profile.',
      ],
      [
        'Documents with QR codes',
        'When you generate a document, StudyHub saves its text in your issue history and creates an individual link. You can download the same document again from your history. Anyone you share the PDF, link or QR code with can read that copy without signing in. Deleting the account removes its saved documents and disables their links.',
      ],
      [
        'Where records are held',
        'Netlify hosts the site and processes technical data from web requests. Neon stores the experimental accounts, academic records and uploaded files in Frankfurt, Germany. This deployment processes data outside Kazakhstan.',
      ],
      [
        'What is sent to AI',
        'StudyHub stores the latest 50 questions and replies for each role profile, including discussions about grades and wellbeing. Use “Clear conversation” to delete this history. Aina uses the two preceding exchanges for context. For navigation help, Google Gemini may receive your role, interface language, topic and matching terms from the help guide. The application handles academic advice and wellbeing replies itself. For timetable drafts, Gemini receives aggregate scores for the options and the selected priority.',
      ],
      [
        'How long records are kept',
        'Your account, files and journal persist between visits. Signing out ends the session. When you request deletion, the team reviews which records belong to the account, which can be erased and whether any must be retained. The administrator sees the requester’s name and email, the request date and its status. You can read the written response in your profile.',
      ],
      [
        'Access, correction and deletion',
        'In your profile you can change your photo, request a correction to your name or date of birth, or request deletion. For corrections, an administrator sees your current and proposed details. Approval updates all role profiles linked to your account. Your request history records the proposed change and the decision. To ask what we hold, correct other data, withdraw consent or contact us without signing in, email the team from your registered address. Identify the account and explain your request. Please leave passwords and identity documents out of the initial email.',
      ],
    ],
    terms: [
      [
        'Purpose',
        'StudyHub is a DB-DT student project demonstrating an academic journal. Timetables, marks, forecasts and certificates in this copy are for testing the features. Contact the university for official records and documents.',
      ],
      [
        'Registration and access',
        'Enter your demonstration profile details, read the privacy policy and accept these terms when registering. New students can explore the university welcome page until they are assigned a group. Use the role assigned to you and keep your password private.',
      ],
      [
        'Coursework and files',
        'Upload materials you have permission to share with the relevant group or course. Use sample information. Do not upload other people’s personal data, passwords, identity documents or malicious files.',
      ],
      [
        'Marks, predictions and AI',
        'Check the information you enter, including marks and group membership, before saving. Forecasts help with study planning. Timetable drafts require confirmation before publication. The university decides eligibility for scholarships, examinations and resits.',
      ],
      [
        'Questions and leaving the service',
        'Contact the team about technical problems or disputed records. To stop using the site and request erasure of your personal data, use the form in your profile or email the team.',
      ],
    ],
    cookies: [
      [
        'Session and cookie choices',
        'studyhub_session connects your browser to a guest or signed-in session and helps protect actions you take on the site. A guest session lasts up to one hour. A signed-in session lasts up to 30 days. studyhub_cookie_choice remembers your choice for up to 365 days.',
      ],
      [
        'Optional preferences',
        'With your permission, studyhub_locale and studyhub_theme remember language and appearance for up to 365 days. Filters, your selected subgroup and draft reviews can be kept in browser local storage. They remain on this device until you clear them or turn off preference storage.',
      ],
      [
        'Changing your choice',
        'Keep only necessary cookies or allow preference storage. You can use the site with either choice. You can change your choice at any time using the button below. The application does not set advertising cookies or use visitor analytics.',
      ],
    ],
    team: 'Project team',
    teamText:
      'DB-DT is a student team without a registered legal entity. The team runs this experimental site and handles registration and personal data requests.',
    university: 'University details for reference',
    universityName: 'Astana International University LLP',
    legalName: 'Organisation',
    address: 'Address',
    street: '8 Kabanbay Batyr Avenue, Astana, Kazakhstan',
    bin: 'Business identification number',
    registry: 'University office',
    callCentre: 'Call centre',
    website: 'Official website',
    email: 'Email',
    source: 'Organisation details on the official AIU site',
  },
};
