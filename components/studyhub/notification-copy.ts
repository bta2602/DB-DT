export const notificationCopy = {
  ru: {
    title: 'Уведомления',
    unread: 'Непрочитано',
    mark: 'Отметить прочитанным',
    markAll: 'Прочитать все',
    recent: 'Последние уведомления',
    loading: 'Загрузка…',
    empty: 'Пока нет уведомлений',
    retry: 'Повторить',
    open: 'Открыть',
    failure: 'Не удалось загрузить уведомления.',
    announcement: 'Объявление',
    enrolled: 'Вам назначена группа',
    assignment: 'Новое задание',
    reviewed: 'Работа проверена',
    revision: 'Работа возвращена на доработку',
    deadline: 'Приближается срок сдачи',
    submission: 'Работа ожидает проверки',
    approved: 'Изменение оценки одобрено',
    denied: 'Запрос на изменение оценки отклонён',
    permission: 'Запрос на изменение оценки',
    registration: 'Новый студент ожидает назначения группы',
    correction: 'Запрос на исправление данных',
    welcome: 'Регистрация завершена',
    welcomeDetail: 'Пока вам назначают группу, можно познакомиться с университетом.',
  },
  kk: {
    title: 'Хабарландырулар',
    unread: 'Оқылмаған',
    mark: 'Оқылды деп белгілеу',
    markAll: 'Барлығын оқылды деп белгілеу',
    recent: 'Соңғы хабарландырулар',
    loading: 'Жүктелуде…',
    empty: 'Әзірше хабарландыру жоқ',
    retry: 'Қайталау',
    open: 'Ашу',
    failure: 'Хабарландыруларды жүктеу мүмкін болмады.',
    announcement: 'Хабарландыру',
    enrolled: 'Сізге топ тағайындалды',
    assignment: 'Жаңа тапсырма',
    reviewed: 'Жұмыс тексерілді',
    revision: 'Жұмыс толықтыруға қайтарылды',
    deadline: 'Тапсыру мерзімі жақындап қалды',
    submission: 'Жұмыс тексеруді күтуде',
    approved: 'Бағаны өзгерту мақұлданды',
    denied: 'Бағаны өзгерту өтініші қабылданбады',
    permission: 'Бағаны өзгерту өтініші',
    registration: 'Жаңа студент топқа бөлінуді күтуде',
    correction: 'Деректерді түзету өтініші',
    welcome: 'Тіркеу аяқталды',
    welcomeDetail: 'Топ тағайындалғанша университетпен таныса аласыз.',
  },
  en: {
    title: 'Notifications',
    unread: 'Unread',
    mark: 'Mark as read',
    markAll: 'Mark all as read',
    recent: 'Recent notifications',
    loading: 'Loading…',
    empty: 'No notifications yet',
    retry: 'Retry',
    open: 'Open',
    failure: 'Could not load notifications.',
    announcement: 'Announcement',
    enrolled: 'You have been assigned to a group',
    assignment: 'New assignment',
    reviewed: 'Assignment reviewed',
    revision: 'Work returned for revision',
    deadline: 'Upcoming deadline',
    submission: 'Submission awaiting review',
    approved: 'Grade change approved',
    denied: 'Grade change request declined',
    permission: 'Grade change request',
    registration: 'New student awaiting a group',
    correction: 'Profile correction request',
    welcome: 'Registration complete',
    welcomeDetail: 'Explore the university while you wait for your group assignment.',
  },
} as const;

export type NotificationKind =
  | 'announcement'
  | 'assignment'
  | 'reviewed'
  | 'revision'
  | 'deadline'
  | 'submission'
  | 'approved'
  | 'denied'
  | 'permission'
  | 'registration'
  | 'correction'
  | 'welcome'
  | 'enrolled';
