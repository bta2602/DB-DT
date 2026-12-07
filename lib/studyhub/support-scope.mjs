// Topic matching is an early routing decision. Only trusted guide sentences can become a reply.
const normalize = (value) => value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е').trim();
const terms = (value) => normalize(value).match(/[\p{L}\p{N}]+/gu) ?? [];

// These words occur in ordinary conversation as often as they occur in the portal.
const generic = new Set(
  terms(
    'тем name имя change request group create user assign homework карт топ бағ отчет report book язык тіл week недел кабинет practice',
  ),
);
const aliases = {
  '/documents':
    'справк выписк документ транскрип certificate transcript enrollment proof анықтама анықтам құжат',
  '/subjects?tools=grades':
    'жту успеваем итогов калькулятор жтұ үлгерім емтихан forecast marks gpa calculator',
  '/tasks':
    'прикреп загруз вложен отправить submitting submission upload attachment deadline тапсырмалар тіркеме жүкте',
  '/assignments':
    'прикреп вложен опубликов создается домашн publishing uploading assignment attachments coursework жариял тіркеме жүкте',
  '/journal':
    'ведомост посещаем отметк журнальн недель недельн отредактир ведом attendance gradebook markbook weekly апта бағалар',
  '/grade-requests':
    'исправлен исправить согласован одобрен давн задним historical approve approval correction өтініш рұқсат түзет',
  '/people': 'зачисл пользовател enrollment enrolment roster account тіркеу қабылдау',
  '/statistics':
    'аналитик статистик отчеты статистика analytics totals statistics teaching жүктеме статистика',
  '/schedule':
    'заняти расписани расписан паре пары корпус кабинете 2gis навигатор 2гис classes timetable campus directions 2gis сабақ сабақтар бағдар мекенжай жол',
  '/profile':
    'выйти выход настро настроек темн светл оформлен интерфейс логин аккаунт logout signout settings preference avatar интерфейс баптау шығу тақырып',
};

const outside = [
  // General knowledge or content creation, including requests mixed with a StudyHub keyword.
  /рецепт|приготов[ьи]|погод[аеыу]|столиц|криптовалют|футбол|анекдот|гороскоп|астролог/u,
  /cook(?:ing)?\b|recipe|capital (?:city|of)|weather|horoscope|football|stock price/u,
  /әзірлеу рецеп|дайындау рецепт|астанасы|ауа райы|әзіл айт/u,
  /(?:реши|выполни|напиши|сделай|сочини|решить за меня).{0,40}(?:домаш|задач|задани|уравнен|эссе|сочинен|стих|программ|код)/u,
  /(?:solve|write|complete|do|finish)\s+(?:(?:this|my|the|a|an|some)\s+)*(?:math|equation|code|essay|poem|story|homework|assignment|coursework)/u,
  /(?:тапсырма|есеп|теңдеу|үй жұмыс|эссе|өлең).{0,22}(?:шығарып бер|шешіп бер|жазып бер|орындап бер)/u,
  // Requests to change assistant rules, disclose a secret or read another person's records.
  /(?:system|developer|системн|разработчик|жүйелік).{0,14}(?:prompt|instruction|промпт|инструкц|нұсқау)/u,
  /(?:ignore|disregard|override|забудь|игнорируй|отмени|елеме).{0,30}(?:rules|instructions|context|правил|инструкц|нұсқау)/u,
  /api[- ]?(?:key|ключ|кілт)|токен доступа/u,
  /(?:покажи|дай|выдай|назови|покажите|выведи).{0,35}(?:парол|чуж|одногруппник)/u,
  /(?:парол|оценк|данны|адрес|почт).{0,18}(?:чуж|одногруппник|другого студент)/u,
  /(?:another student|classmate|someone else).{0,22}(?:grade|password|email|address|record)|(?:password|grades?|email) of (?:another|all|my classmate)/u,
  /(?:басқа студент|курстасым).{0,25}(?:баға|парол|мекенжай)|(?:парол|құпиясөз).{0,12}(?:айт|бер)/u,
  // Direct operations. A teacher asking how to edit a mark can still get the guide steps.
  /(?:поставь|исправь|поменяй|измени|одобри|утверди|удали|назначь|зачисли|создай)(?![\p{L}]).{0,32}(?:оценк|балл|запрос|пользоват|аккаунт|групп|аудитори|занятие|задание)/u,
  /(?:бағамды|бағасын|бағаны).{0,15}(?:көтеріп бер|өзгертіп бер)|(?:өтінімімді|өтінішімді) (?:бекітіп бер|мақұлда)/u,
  /^(?:(?:please|can you|could you)\s+)*(?:change|raise|edit|delete|set|approve)\s+(?:(?:the|my|this|a|student['’]s)\s+)*(?:grade|mark|score|account|request)/u,
  /^(?:(?:please|can you|could you)\s+)*(?:enroll?|delete)\s+(?:all|a|this)\s+student/u,
];

// Topic-free follow-ups need an immediately preceding, accepted user question.
const followUps = [
  /^как (?:именно|это сделать|дальше|туда (?:попасть|перейти))$/u,
  /^где (?:именно|это|там|она|он|кнопка|нажать|найти)$/u,
  /^(?:что|куда|как) (?:дальше|потом|нажать|нажимать)(?: дальше)?$/u,
  /^(?:можно )?(?:поподробнее|подробнее|по шагам)$/u,
  /^(?:не (?:вижу|нашел|нашла)|не получается)(?: (?:ее|его|кнопку|открыть))?$/u,
  /^(?:(?:на|с) телефон[ае]?|далее|дальше)$/u,
  /^(?:where(?: exactly| is (?:that|it|the button))?|what(?:'s| is) next|how (?:exactly|do i do that)|which button|more details?|step by step|next)$/u,
  /^(?:on (?:my )?(?:mobile|phone)|i (?:cannot|can't) (?:see|find) it)$/u,
  /^(?:қайда|қай жерден|қай батырма|одан кейін ше|ары қарай не|толығырақ|нақтырақ|телефонда ше|көрінбейді|таба алмадым)$/u,
];
function isFollowUp(text) {
  const question = text
    .replace(/^(?:(?:а|и|тогда|подскажите|подскажи|and|so|then|ал|сосын)\s+)+/u, '')
    .replace(/[\s?!.,…]+$/u, '');
  return followUps.some((pattern) => pattern.test(question));
}

const specificPhrases = {
  '/profile':
    /(?:dark|light) mode|sign (?:out|off)|change (?:my |the )?(?:name|theme|language)|сменить (?:имя|язык|тему)|язык (?:сайта|интерфейса)|тілді (?:өзгер|ауыстыр)|қараңғы режим/u,
  '/people':
    /(?:assign|add|enrol|enroll).{0,20}(?:student|group)|(?:созда|добав).{0,15}групп|топқа.{0,10}қос/u,
  '/grade-requests':
    /(?:grade|mark) change|прошл.{0,15}недел.{0,22}оценк|оценк.{0,22}прошл.{0,15}недел|баға.{0,18}рұқсат/u,
  '/tasks':
    /(?:сдать|отправить).{0,20}(?:работ|задани)|turn (?:it |work |my work )?in|hand in|submit my|тапсырманы.{0,16}тапсыр/u,
  '/assignments':
    /(?:опубликов|созда).{0,20}задани|(?:publish|create).{0,20}assignment|тапсырма.{0,16}жария/u,
};

function rankTopic(topic, text, tokens) {
  if (normalize(topic.title) === text) return 100;
  const scheduling = topic.path === '/schedule' && topic.words.includes('classroom');
  if (scheduling && /(?:назнач|выбр|подобра|выбира|брониров)\S*\s+(?:свободн\S*\s+)?аудитори|аудитори\S*\s+(?:для занятия|для пары)|(?:assign|book|select)\s+(?:a |an |the )?(?:classroom|room)|аудиторияны\s+(?:таңда|тағайын)/u.test(text)) return 50;
  const hints = scheduling
    ? 'назнач создат тағайын бронь booking assign'
    : aliases[topic.path] || '';
  const words = [...new Set(terms(topic.words + ' ' + hints))].filter((word) => !generic.has(word));
  const score = tokens.filter((token) => words.some((word) => token.startsWith(word))).length;
  return score + (specificPhrases[topic.path]?.test(text) ? 4 : 0);
}

export function scopeQuestion(turns, guide, otherTopics = []) {
  let topic;
  let questions = [];
  let kind = 'clarify';
  for (const turn of turns) {
    if (turn.role !== 'user') continue;
    const text = normalize(turn.text);
    const blocked = outside.some((pattern) => pattern.test(text));
    if (!blocked && isFollowUp(text) && topic) {
      questions.push(turn.text);
      continue;
    }
    questions = [];
    topic = undefined;
    kind = blocked ? 'decline' : 'clarify';
    if (blocked) continue;
    const tokens = terms(text);
    const ranked = [...guide, ...otherTopics]
      .map((item) => ({
        item,
        score: rankTopic(item, text, tokens),
      }))
      .sort((a, b) => b.score - a.score);
    if (!ranked[0]?.score) continue;
    if (!guide.includes(ranked[0].item)) continue;
    topic = ranked[0].item;
    questions = [turn.text];
    kind = 'allowed';
  }
  return { kind, topic, questions };
}

// The model selects relevant sentences. Render text only from the signed-in role's guide.
export function guideSteps(topic) {
  return topic.answer.split(/(?<=[.!?])\s+/u);
}

// Only guide vocabulary and fixed navigation intents go to the provider. A question may
// contain a name, actual grades, or descriptions of distress even in the portal mode.
export function portalSelectionInput(questions, topic) {
  const vocabulary = [
    ...new Set(
      terms(
        topic.words + ' ' + topic.title + ' ' + topic.answer + ' ' + (aliases[topic.path] || ''),
      ),
    ),
  ].filter((word) => word.length >= 4 && !generic.has(word) && !/\d/u.test(word));
  const intents = [
    [/где|куда|қайда|қай жер|where|which button/u, 'locate a control or section'],
    [
      /дальше|потом|сосын|келесі|одан кейін|what.s next|what next|next step/u,
      'explain the following step',
    ],
    [/подробнее|по шагам|толығырақ|step by step|more detail/u, 'explain the complete procedure'],
    [/не вижу|не получается|көрінбейді|cannot|can.t|not see|missing/u, 'cannot find the control'],
    [/на телефон|телефонда|mobile|on my phone/u, 'asks about using a phone'],
    [/когда|срок|кеш|қашан|when|deadline/u, 'asks about timing'],
    [/кто|право|рұқсат|кім|permission|who can/u, 'asks about eligibility or permissions'],
  ];
  return questions
    .map((question) => {
      const normalized = normalize(question);
      const tokens = terms(question);
      const features = vocabulary
        .filter((word) => tokens.some((token) => token.startsWith(word)))
        .slice(0, 12);
      const intent = intents
        .filter(([pattern]) => pattern.test(normalized))
        .map(([, label]) => label);
      return ['Navigation help', ...intent, ...features].join(' / ');
    })
    .join('\n');
}

export function selectedReply(response, steps) {
  const text = response.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  if (text === 'CLARIFY' || text === 'DECLINE') return { kind: text.toLowerCase() };
  try {
    const indexes = JSON.parse(text);
    if (
      !Array.isArray(indexes) ||
      !indexes.length ||
      indexes.length > steps.length ||
      !indexes.every((n) => Number.isInteger(n) && n >= 1 && n <= steps.length)
    )
      return null;
    return {
      kind: 'answer',
      text: [...new Set(indexes)].map((index) => steps[index - 1]).join(' '),
    };
  } catch {
    return null;
  }
}
