import type { Locale } from './i18n';

const translations: Record<string, { kk: string; en: string }> = {
  'Алгоритмы и структуры данных': {
    kk: 'Алгоритмдер және деректер құрылымдары',
    en: 'Algorithms and Data Structures',
  },
  'Анализ временных рядов': { kk: 'Уақыттық қатарларды талдау', en: 'Time Series Analysis' },
  'Анализ требований к информационным системам': {
    kk: 'Ақпараттық жүйелерге қойылатын талаптарды талдау',
    en: 'Requirements Analysis for Information Systems',
  },
  'Архитектура вычислительных систем': {
    kk: 'Есептеу жүйелерінің архитектурасы',
    en: 'Computer Systems Architecture',
  },
  'Архитектурная графика': { kk: 'Сәулеттік графика', en: 'Architectural Graphics' },
  'Базы данных': { kk: 'Деректер базасы', en: 'Databases' },
  'Банковское дело': { kk: 'Банк ісі', en: 'Banking' },
  'Бухгалтерский учёт': { kk: 'Бухгалтерлік есеп', en: 'Accounting' },
  'Бюджетирование и управленческий учёт': {
    kk: 'Бюджеттеу және басқарушылық есеп',
    en: 'Budgeting and Management Accounting',
  },
  'Визуализация и анализ экспериментов': {
    kk: 'Эксперименттерді визуализациялау және талдау',
    en: 'Visualization and Analysis of Experiments',
  },
  'Визуальная навигация': { kk: 'Көрнекі навигация', en: 'Visual Wayfinding' },
  'Водные ресурсы и водосбережение': {
    kk: 'Су ресурстары және суды үнемдеу',
    en: 'Water Resources and Conservation',
  },
  'Встраиваемые системы': { kk: 'Кірістірілген жүйелер', en: 'Embedded Systems' },
  'Географические информационные системы': {
    kk: 'Географиялық ақпараттық жүйелер',
    en: 'Geographic Information Systems',
  },
  'Геодезические измерения': { kk: 'Геодезиялық өлшеулер', en: 'Geodetic Measurements' },
  'Городская экология': { kk: 'Қала экологиясы', en: 'Urban Ecology' },
  'Дистанционное зондирование Земли': {
    kk: 'Жерді қашықтан зондтау',
    en: 'Remote Sensing of the Earth',
  },
  'Допечатная подготовка': { kk: 'Баспаға дейінгі дайындық', en: 'Prepress Production' },
  'Инженерия данных': { kk: 'Деректер инженериясы', en: 'Data Engineering' },
  'Интеграция корпоративных приложений': {
    kk: 'Корпоративтік қолданбаларды біріктіру',
    en: 'Enterprise Application Integration',
  },
  'Информационная графика': { kk: 'Ақпараттық графика', en: 'Information Graphics' },
  'Исследование цифровой аудитории': {
    kk: 'Цифрлық аудиторияны зерттеу',
    en: 'Digital Audience Research',
  },
  'Казначейство и денежные потоки': {
    kk: 'Қазынашылық және ақша ағындары',
    en: 'Treasury and Cash Flows',
  },
  'Картографический дизайн': { kk: 'Картографиялық дизайн', en: 'Cartographic Design' },
  Картография: { kk: 'Картография', en: 'Cartography' },
  'Контент и коммуникации бренда': {
    kk: 'Бренд контенті және коммуникациялары',
    en: 'Brand Content and Communications',
  },
  'Корпоративные финансы': { kk: 'Корпоративтік қаржы', en: 'Corporate Finance' },
  'Макетирование архитектурной среды': {
    kk: 'Сәулеттік ортаның макетін жасау',
    en: 'Model Making for Architectural Environments',
  },
  'Маркетинговая аналитика': { kk: 'Маркетингтік аналитика', en: 'Marketing Analytics' },
  'Машинное обучение с учителем': {
    kk: 'Мұғаліммен машиналық оқыту',
    en: 'Supervised Machine Learning',
  },
  Медиапланирование: { kk: 'Медиажоспарлау', en: 'Media Planning' },
  'Моделирование бизнес-процессов': {
    kk: 'Бизнес-процестерді модельдеу',
    en: 'Business Process Modeling',
  },
  'Мониторинг окружающей среды': {
    kk: 'Қоршаған орта мониторингі',
    en: 'Environmental Monitoring',
  },
  'Обработка и интерпретация спутниковых снимков': {
    kk: 'Жерсеріктік суреттерді өңдеу және түсіндіру',
    en: 'Satellite Image Processing and Interpretation',
  },
  'Операционные системы': { kk: 'Операциялық жүйелер', en: 'Operating Systems' },
  'Основы композиции': { kk: 'Композиция негіздері', en: 'Fundamentals of Composition' },
  'Открытые архитектурные пространства': {
    kk: 'Ашық сәулеттік кеңістіктер',
    en: 'Open Architectural Spaces',
  },
  'Оценка инвестиционных проектов': {
    kk: 'Инвестициялық жобаларды бағалау',
    en: 'Investment Project Appraisal',
  },
  'Программирование на Python': { kk: 'Python тілінде бағдарламалау', en: 'Python Programming' },
  'Проектирование визуальной идентичности': {
    kk: 'Визуалды сәйкестікті жобалау',
    en: 'Visual Identity Design',
  },
  'Проектирование общественных интерьеров': {
    kk: 'Қоғамдық кеңістіктердің интерьерін жобалау',
    en: 'Interior Design for Public Spaces',
  },
  'Проектирование реляционных моделей': {
    kk: 'Реляциялық модельдерді жобалау',
    en: 'Relational Model Design',
  },
  'Пространственная статистика': { kk: 'Кеңістіктік статистика', en: 'Spatial Statistics' },
  'Пространственный анализ': { kk: 'Кеңістіктік талдау', en: 'Spatial Analysis' },
  'Статистика для анализа данных': {
    kk: 'Деректерді талдауға арналған статистика',
    en: 'Statistics for Data Analysis',
  },
  'Тестирование программных модулей': {
    kk: 'Бағдарламалық модульдерді тестілеу',
    en: 'Software Module Testing',
  },
  Типографика: { kk: 'Типографика', en: 'Typography' },
  'Типографические системы': { kk: 'Типографикалық жүйелер', en: 'Typographic Systems' },
  'Управление отходами': { kk: 'Қалдықтарды басқару', en: 'Waste Management' },
  'Финансовое планирование предприятия': {
    kk: 'Кәсіпорындағы қаржылық жоспарлау',
    en: 'Financial Planning for Enterprises',
  },
  'Финансовый анализ': { kk: 'Қаржылық талдау', en: 'Financial Analysis' },
  'Цифровая иллюстрация': { kk: 'Цифрлық иллюстрация', en: 'Digital Illustration' },
};

export function recordSubjectName(name: string, language: Locale): string {
  if (language === 'ru' || !Object.hasOwn(translations, name)) return name;
  return translations[name][language];
}
