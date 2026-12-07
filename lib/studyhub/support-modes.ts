import type { Locale } from './i18n';

export type SupportMode = 'portal' | 'academic' | 'wellbeing';

export const modeCopy = {
  ru: {
    portal: 'По сайту',
    academic: 'Моя учёба',
    wellbeing: 'Самочувствие',
    modes: 'Тема обращения',
    academicPrompts: [
      'Какие предметы мне подтянуть в первую очередь?',
      'Что мне подтянуть для стипендии?',
      'Как снизить риск летнего семестра?',
      'Сколько нужно набрать на экзамене для цели «итог 85»?',
    ],
    wellbeingPrompts: [
      'Я тревожусь перед экзаменом',
      'У меня накопилась усталость',
      'Как записаться к психологу AIU?',
      'Мне бы передышку',
      'С чего начать?',
    ],
    academicHint:
      'Оценки и задания берутся из вашего журнала за текущий семестр. Расчёт выполняется в StudyHub.',
    wellbeingHint:
      'Здесь можно обсудить учебный стресс и найти психолога AIU. Этот разговор обрабатывает сам StudyHub.',
    academicPlaceholder: 'Вопрос о моей успеваемости',
    wellbeingPlaceholder: 'Что сейчас беспокоит?',
    academicSource: 'По вашему журналу',
    wellbeingSource: 'Поддержка StudyHub',
    policy: 'Академическая политика AIU',
    scholarship: 'Правила государственной стипендии',
    counseling: 'Запись к психологу AIU',
    askAcademic:
      'О чём хотите узнать: какие предметы подтянуть, как сохранить стипендию или как закрыть задолженность?',
    noAcademic: 'Персональный разбор оценок доступен студенту в его собственном аккаунте.',
  },
  kk: {
    portal: 'Портал',
    academic: 'Менің оқуым',
    wellbeing: 'Көңіл күй',
    modes: 'Сұрақ тақырыбы',
    academicPrompts: [
      'Алдымен қай пәндерімді жақсартуым керек?',
      'Шәкіртақыны сақтау үшін не істеуім керек?',
      'Жазғы семестр қаупін қалай азайтамын?',
      'Мақсатым 85 болса, емтиханда қанша балл жинауым керек?',
    ],
    wellbeingPrompts: [
      'Емтихан алдында уайымдаймын',
      'Қатты шаршадым',
      'AIU психологына қалай жазыламын?',
      'Сәл тынышталғым келеді',
      'Неден бастаймын?',
    ],
    academicHint:
      'Осы семестрдің бағалары мен тапсырмалары өз журналыңыздан алынады. Есептеу StudyHub ішінде жүргізіледі.',
    wellbeingHint:
      'Оқуға байланысты күйзелісті талқылауға және AIU психологын табуға болады. Әңгіме StudyHub ішінде өңделеді.',
    academicPlaceholder: 'Үлгерімім туралы сұрақ',
    wellbeingPlaceholder: 'Қазір не мазалап жүр?',
    academicSource: 'Сіздің журналыңыз бойынша',
    wellbeingSource: 'StudyHub қолдауы',
    policy: 'AIU академиялық саясаты',
    scholarship: 'Мемлекеттік шәкіртақы қағидалары',
    counseling: 'AIU психологына жазылу',
    askAcademic:
      'Қай пәнді жақсарту, шәкіртақыны сақтау немесе академиялық қарызды өтеу туралы білгіңіз келе ме?',
    noAcademic: 'Жеке үлгерім талдауы студентке өз аккаунтында қолжетімді.',
  },
  en: {
    portal: 'Using StudyHub',
    academic: 'My studies',
    wellbeing: 'Wellbeing',
    modes: 'Support topic',
    academicPrompts: [
      'Which subjects should I improve first?',
      'How can I keep my scholarship?',
      'How can I reduce my risk of summer semester?',
      'What exam score do I need for a final grade of 85?',
    ],
    wellbeingPrompts: [
      'I feel anxious before my exam',
      'I feel exhausted by my workload',
      'How do I book a session with an AIU psychologist?',
      'I need a breather',
      'A first step, please',
    ],
    academicHint:
      'StudyHub uses the marks and assignments in your own journal for the current semester. The calculations run inside the portal.',
    wellbeingHint:
      'Talk through study stress or find an AIU psychologist. This conversation is processed within StudyHub.',
    academicPlaceholder: 'Ask about my academic progress',
    wellbeingPlaceholder: 'What’s on your mind?',
    academicSource: 'From your journal',
    wellbeingSource: 'StudyHub support',
    policy: 'AIU academic policy',
    scholarship: 'State scholarship rules',
    counseling: 'Book an AIU psychologist',
    askAcademic:
      'Would you like to focus on a subject, scholarship requirements, or dealing with academic debt?',
    noAcademic: 'Personal academic advice is available to students in their own accounts.',
  },
} satisfies Record<Locale, Record<string, string | string[]>>;

export const counselingUrl = 'https://www.aiu.kz/students/psychological-counseling';
export const scholarshipUrl = 'https://www.gov.kz/org/education/documents/details/437703?lang=ru';
export const policyUrl =
  'https://aiu.kz/media/academic_docs/2026/04/06/2023_Академическая_политика_AIU_SD2tM0D.pdf';
