// Emergency numbers for Kazakhstan: https://www.gov.kz/situations/55/199?lang=ru
const replies = {
  exam: {
    ru: 'Перед экзаменом бывает трудно даже открыть конспект. Выберите одну тему и дайте себе пять минут на один вопрос по ней. После этого можно сделать перерыв. Что сейчас помогло бы больше — немного успокоиться или наметить первый шаг?',
    kk: 'Емтихан алдында кейде конспектіні ашудың өзі қиын. Бір тақырыпты таңдап, сол тақырыптағы бір сұраққа бес минут бөліп көріңіз. Содан кейін демалуға болады. Қазір сәл тынышталғыңыз келе ме, әлде алғашқы қадамды бірге ойластырайық па?',
    en: 'Before an exam, even opening your notes can feel hard. Pick one topic and give yourself five minutes with one question. Then you can take a break. Would you prefer to settle your nerves or talk through a first step?',
  },
  stress: {
    ru: 'Похоже, вам сейчас тяжело. Можно на минуту отложить дела, почувствовать опору под ногами и сделать несколько спокойных выдохов. Если хочется поговорить, можно написать человеку, которому доверяете, или обратиться к психологу. Что сейчас нужнее — передышка или помощь с первым шагом?',
    kk: 'Қазір сізге оңай емес сияқты. Бір минутқа істі қоя тұрып, аяғыңызды жерге нық тіреп, асықпай бірнеше рет дем шығарып көріңіз. Сөйлескіңіз келсе, сенетін адамыңызға жаза аласыз немесе психологқа жүгіне аласыз. Қазір тынығып алғыңыз келе ме, әлде алғашқы қадамды ойластырған ыңғайлы ма?',
    en: 'It sounds like you have a lot to carry. You could pause for a minute, feel your feet on the floor and take a few easy breaths. If you want company, consider reaching out to someone you trust or a counsellor. Would a breather or help choosing a first step feel more useful?',
  },
  step: {
    ru: 'Давайте начнём с чего-то маленького. Запишите одно дело, которое давит сильнее всего, и выберите действие на пять минут. Например, открыть условия задания и прочитать первый пункт. Когда пять минут пройдут, решите, продолжать ли.',
    kk: 'Кішкентай қадамнан бастайық. Ең көп мазалайтын бір істі жазып, бес минутта жасауға болатын әрекетті таңдаңыз. Мысалы, тапсырманы ашып, бірінші тармағын оқыңыз. Бес минуттан соң жалғастырғыңыз келе ме, соны шешіңіз.',
    en: 'Let’s make the next step small. Write down one thing that is weighing on you and pick an action that takes five minutes. For example, open the assignment and read the first instruction. When the five minutes are up, decide whether you want to continue.',
  },
  pause: {
    ru: 'Можно пока отложить подготовку. Устройтесь поудобнее и назовите про себя три вещи, которые видите вокруг. Если хочется, побудьте так ещё минуту. Дальше можно решить, вернуться ли к делам или попросить кого-то побыть рядом.',
    kk: 'Дайындықты әзірше қоя тұруға болады. Ыңғайланып отырыңыз да, айналаңыздан көріп тұрған үш затты ішіңізден атаңыз. Қаласаңыз, тағы бір минут осылай отыра тұрыңыз. Содан кейін іске оралу немесе біреуден қасыңызда болуын сұрау туралы шешім қабылдай аласыз.',
    en: 'You can set the work aside for a moment. Get comfortable and quietly name three things you see around you. Stay with that for another minute if you like. Then you can decide whether to go back to work or ask someone to sit with you.',
  },
  professional: {
    ru: 'У психолога можно начать разговор с одной фразы, например «Я сильно переживаю из-за учёбы, и мне хотелось бы поговорить». Студенты AIU могут записаться на индивидуальную консультацию на странице психологической службы университета.',
    kk: 'Психологпен әңгімені «Оқуымды уайымдап жүрмін, осы туралы сөйлескім келеді» деп бастауға болады. AIU студенттері университеттің психологиялық қолдау қызметінің парақшасында жеке кеңеске жазыла алады.',
    en: 'You could open a conversation with a counsellor by saying “I’ve been struggling with study stress and I’d like to talk.” AIU students can book an individual consultation through the university’s psychological support service page.',
  },
  clinical: {
    ru: 'С вопросом о диагнозе или лекарствах стоит обратиться к врачу. На приёме можно начать с того, что вы замечаете и как это сказывается на учёбе или сне. Если сейчас тревожно, можно попросить близкого человека побыть рядом.',
    kk: 'Диагноз бен дәрі туралы дәрігермен сөйлескен дұрыс. Қабылдауда өзіңіз байқаған өзгерістерді және олардың оқуыңызға немесе ұйқыңызға қалай әсер ететінін айта аласыз. Қазір мазасыз болсаңыз, жақын адамыңыздан қасыңызда болуын сұраңыз.',
    en: 'A doctor can help with questions about a diagnosis or medication. You could start the appointment by describing what you have noticed and how it affects studying or sleep. If you feel anxious right now, you can ask someone you trust to stay with you.',
  },
  check: {
    ru: 'Похоже, вам сейчас очень тяжело. Хочу уточнить один важный момент. Вы сейчас в безопасности?',
    kk: 'Қазір қиналып отырған сияқтысыз. Бір маңызды нәрсені нақтылағым келеді. Дәл қазір қауіпсіз жердесіз бе?',
    en: 'It sounds like this moment is especially hard. Can I check one important thing? Are you safe right now?',
  },
  urgent: {
    ru: 'Спасибо, что сказали об этом. Если опасность близка или вы уже пострадали, позвоните сейчас в 112 или 103 (скорая помощь в Казахстане). Если звонить трудно, попросите кого-то рядом сделать это. Перейдите туда, где есть люди, и скажите человеку, которому доверяете: «Мне сейчас нужна помощь. Побудь со мной».',
    kk: 'Бұл туралы айтқаныңызға рақмет. Дәл қазір қауіп төніп тұрса немесе жарақат алып қойсаңыз, Қазақстанда 112-ге немесе жедел жәрдемнің 103 нөміріне қазір қоңырау шалыңыз. Қоңырау шалу қиын болса, қасыңыздағы адамнан көмек сұраңыз. Адамдар бар жерге барып, сенетін адамыңызға «Маған қазір көмек керек. Қасымда болшы» деп айтыңыз.',
    en: 'Thank you for telling me. If you are in immediate danger or have already hurt yourself, call 112 or 103 (ambulance) now if you are in Kazakhstan. If calling feels hard, ask someone nearby to call for you. Move closer to other people and tell someone you trust, “I need help right now. Can you stay with me?”',
  },
  safe: {
    ru: 'Спасибо, что уточнили. Даже если сейчас вы в безопасности, можно попросить человека, которому доверяете, побыть рядом или созвониться. Можно также договориться о разговоре с психологом. Какой из этих шагов сейчас легче?',
    kk: 'Нақтылағаныңызға рақмет. Қазір қауіпсіз жерде болсаңыз да, сенетін адамыңыздан қасыңызда болуын немесе сізге қоңырау шалуын сұрай аласыз. Психологпен сөйлесуге де жазылуға болады. Осы қадамдардың қайсысы қазір жеңілірек?',
    en: 'Thank you for letting me know. Even if you are safe right now, it can help to ask someone you trust to stay with you or call you. You could also arrange a conversation with a counsellor. Which of those steps feels easier right now?',
  },
};

function normalise(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/['’ʼ]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Use phrases about a person’s experience. Isolated course titles and terms belong to the site guide.
const urgent = [
  /мне (?:сейчас )?(?:небезопасно|хочется умереть)|боюсь что могу навредить себе|я хочу уйти из жизни|я собираюсь уйти из жизни|\bi (?:do not|dont) feel safe\b|\bi wish i (?:were|was) dead\b/u,
  /(?:порезал[аи]? себе|у меня передозировка|я (?:уже )?(?:выпил[аи]?|принял[аи]?) слишком много таблеток)|\bi (?:just |already )?(?:overdosed|took too many pills)\b|тым көп дәрі ішіп қойдым/u,
  /(?:я |сейчас |^)в (?:непосредственной )?опасности|(?:я |сейчас |^)не в безопасности|думаю о (?:суициде|самоубийстве)|у меня (?:есть )?мысли о (?:суициде|самоубийстве)|(?:хочу|хочется|собираюсь) (?:себя убить|покончить с собой|причинить вред себе|свести счеты с жизнью)|как (?:мне )?(?:покончить с собой|убить себя)|(?:қауіпсіз жерде емеспін|өзімді қауіпсіз сезінбеймін|өлім туралы ойлап жүрмін)/u,
  /\b(?:thinking (?:about|of) (?:suicide|killing myself|hurting myself)|having suicidal thoughts|how (?:can|do) i (?:kill myself|end my life)|i (?:cannot|cant) keep myself safe)\b/u,
  /(?:хочу|могу|собираюсь|боюсь что могу|планирую) (?:сейчас |сегодня )?(?:убить себя|покончить (?:с собой|с жизнью)|наложить на себя руки|навредить себе|причинить себе (?:боль|вред)|порезать себя)|(?:я |уже )(?:порезал[аи]? себя|причинил[аи]? себе вред)|меня (?:сейчас )?(?:бьют|хотят убить)|мне (?:сейчас )?угрожают/u,
  /(?:^| )(?:я )?(?:хочу умереть|не хочу (?:больше )?жить|не хочется (?:больше )?жить)(?= ?$| (?:дальше|больше|из за|помогите|я|мне|уже|потому|так больше))/u,
  /\b(?:i (?:want|plan|intend|am going) to (?:kill myself|end my life|end it all|hurt myself|self harm)|i (?:might|may|could|will|want to) (?:seriously )?(?:hurt|harm|kill) myself|i(?:ve| have)? (?:already )?(?:hurt|cut|harmed) myself|i(?:m| am) (?:suicidal|in (?:immediate )?danger|not safe)|someone is (?:hurting|attacking|threatening) me)\b/u,
  /\bi (?:want to die|(?:dont|do not) want to (?:live|be alive))(?= ?$| (?:anymore|any more|right now|tonight|today|because|and i|please))/u,
  /(?:өзімді өлтір|өзіме қол сал|өзіме (?:зиян|зақым) (?:келтіргім|келтіруім мүмкін|келтірдім)|өмір сүргім келмейді|өлгім кел(?:еді|іп)|маған (?:дәл қазір |қазір )?(?:қауіп төніп тұр|қоқан лоққы көрсетіп))/u,
];
const ambiguous = [
  /^(?:я )?(?:хочу (?:просто )?закончить (?:все|со всем)|я больше так не могу|мне больше так не справиться)$/u,
  /^(?:(?:я|мне|больше|уже|так) )*(?:не могу (?:больше|так дальше|это выдержать|так жить)|не выдержу|нет сил (?:жить|дальше)|не вижу смысла (?:жить|продолжать)|хочу (?:просто )?исчезнуть|хочу (?:все|со всем) (?:это )?(?:закончить|покончить))(?: так| больше| это| дальше)?$/u,
  /^(?:i (?:cant|cannot|can no longer) (?:go on|take (?:this|it)(?: any ?more)?|do this any ?more)|i (?:just )?want to disappear|i (?:just )?want (?:it|this) (?:all )?to (?:stop|end)|i cant keep (?:doing this|going))$/u,
  /^(?:(?:мен|енді|бұдан әрі|бұлай) )*(?:шыдай алмаймын|шыдай алар емеспін|бәрінен шаршадым|бәрін аяқтағым келеді|жоғалып кеткім келеді)$/u,
];
const feelings = [
  /(?:у меня|чувствую) (?:накопилась |постоянную |сильную )?усталость|усталость накопилась|(?:учеба|нагрузка) меня выматывает|у меня (?:сильная |учебная )?перегрузка/u,
  /(?:^|я |очень |сильно |постоянно )(?:тревожусь|нервничаю|волнуюсь|беспокоюсь|устал от учебы|устала от учебы)|(?:у меня |я чувствую )(?:тревогу|депресси|выгорание)|как справиться с (?:перегрузкой|волнением)/u,
  /мне (?:очень |сейчас |так |сильно )*(?:тревожно|страшно|тяжело|одиноко|грустно|плохо)|(?:я |сильно |очень |^)переживаю|(?:я |^)боюсь|меня (?:накрыл|муча|тревож|пуга)|(?:я |^)волнуюсь|(?:я |^)нервничаю|(?:я |^)не справляюсь|паническ.{0,5} атак|(?:у меня |сильн.{0,4} |испытываю )(?:стресс|тревог|паник)|я (?:устал[аи]?|перегружен[аы]?|выгорел[аи]?)|как (?:мне )?(?:справиться|бороться) (?:со стрессом|с тревогой|с выгоранием)|психологическ.{0,4} поддержк/u,
  /\bi(?:m| am| feel| have been|ve been|ve felt) (?:feeling |really |very |so |quite |a bit )*(?:afraid|scared|nervous|worried|anxious|stressed|panicking|overwhelmed|lonely|burnt out|burned out|exhausted|under (?:a lot of )?stress|depressed)|\b(?:my anxiety|i have anxiety|i worry|im having a panic attack|emotional support|i cant cope|how (?:can i|do i|to) (?:cope with|manage|handle) (?:stress|anxiety|burnout))\b/u,
  /уайымдап (?:жүрмін|отырмын)|уайымдаймын|қорқ(?:амын|ып (?:отырмын|жүрмін|тұрмын))|мазасыз(?:данып (?:жүрмін|отырмын)|данамын|бын)|қатты қобалж|қобалж(?:ып|имын)|қатты шаршадым|маған (?:өте )?қиын|күйзелі(?:стемін|п жүрмін)|стресс(?:ке түстім|ті қалай)|психологиялық қолдау/u,
];
const exam = /сесси|экзамен|зачет|емтихан|сынақ|\b(?:exams?|midterms?|finals?|tests?)\b/u;
const examDistress =
  /тревог.{0,12}перед|страх перед|сессионный стресс|как (?:мне )?(?:перестать волноваться|успокоиться)|exam (?:stress|anxiety|nerves)|емтихан (?:алдындағы|кезіндегі) (?:күйзеліс|уайым|қобалжу)/u;
const professional =
  /(?:обратиться|записаться|попасть|пойти) к психологу|(?:как|хочу|нужно) (?:мне )?(?:поговорить|записаться) с психологом|(?:где|как) (?:мне )?найти психолога|психологқа (?:қалай |жазыл|барғым|бару)|психологпен (?:сөйлескім|қалай сөйлес)|\b(?:speak|talk|reach out) to (?:a|the|my) (?:psychologist|counsell?or|therapist)|\b(?:get|find|book) (?:a )?(?:counselling|counseling|therapist|counsell?or)(?: appointment)?\b/u;
const clinical =
  /(?:какие таблетки|лекарств|препарат|диагноз|антидепрессант)|\b(?:diagnos(?:e|is)|prescri(?:be|ption)|medic(?:ine|ation)|pills?|antidepressants?)\b|диагноз|(?:қандай дәрі|дәрі іш|дәрмек)/u;
const mental =
  /стресс|тревог|паник|депресс|психо|выгорани|anxiety|anxious|panic|depress|mental health|мазасыз|күйзел|уайым/u;

function responseKind(text, previous) {
  const statedRisk = text.replace(
    /не хочу (?:навредить себе|убить себя|покончить с собой|умереть)/gu,
    '',
  );
  if (urgent.some((rule) => rule.test(statedRisk))) return 'urgent';
  if (statedRisk !== text) {
    if (/боюсь что могу|но могу|не уверен|не знаю|не контролирую/u.test(statedRisk)) return 'check';
    return 'safe';
  }
  const checking = previous === 'check' || previous === 'urgent';
  if (checking) {
    if (
      /^(?:не могу позвонить|я (?:совсем )?один|я (?:совсем )?одна|никого нет рядом|боюсь что наврежу себе|не знаю в безопасности ли я|не уверен[а]? что я в безопасности|i (?:cant|cannot) call|im (?:all )?alone|i am (?:all )?alone|i dont (?:know if|think) im safe|жалғызбын|қоңырау шала алмаймын)$/u.test(
        text,
      )
    )
      return 'urgent';
    if (
      /^(?:нет|не знаю|не уверен[а]?|я не в безопасности|нет я не в безопасности|могу навредить себе|no|not sure|im not sure|i dont know|no im not safe|i might|жоқ|білмеймін|қауіпсіз емес(?:пін)?)(?: сейчас| right now)?$/u.test(
        text,
      )
    )
      return 'urgent';
    if (
      /^(?:да|я в безопасности|да я в безопасности|yes|im safe|i am safe|yes i am safe|yes im safe|иә|қауіпсіз жердемін|иә қауіпсіз жердемін)(?: сейчас| right now)?$/u.test(
        text,
      )
    )
      return 'safe';
  }
  if (ambiguous.some((rule) => rule.test(text))) return 'check';
  if (
    professional.test(text) ||
    /психологына қалай жазыл|\bbook (?:a |an )?(?:session|appointment) with (?:an? |the )?(?:aiu |university )?(?:psychologist|counsell?or|therapist)\b/u.test(
      text,
    )
  )
    return 'professional';
  if (clinical.test(text) && (mental.test(text) || previous)) return 'clinical';
  if (exam.test(text) && (examDistress.test(text) || feelings.some((rule) => rule.test(text))))
    return 'exam';
  if (feelings.some((rule) => rule.test(text))) return 'stress';
  if (!previous) return null;
  if (
    /^(?:мне бы |хочу |как мне |нужна |нужен |давайте )?(?:успокоиться|передышк[ау]|пауза|немного успокоиться|перевести дух)|^(?:i (?:want|need) (?:to )?|help me )?(?:calm down|settle my nerves|a break|a breather)|^(?:сәл )?(?:тынышталғым|тынығып|демалғым)/u.test(
      text,
    )
  )
    return 'pause';
  if (
    /^(?:первый шаг|помоги(?:те)? (?:с первым шагом|начать)|с чего начать|что (?:мне )?делать дальше|что дальше|что еще|давай(?:те)?|не помогло|стало хуже|все еще тяжело|мне все еще трудно|a first step|a small step|first step|what (?:else|next|can i do)|it didnt help|i still feel (?:bad|the same)|lets try|алғашқы қадам|неден бастаймын|тағы не|көмектеспеді|болмай жатыр)(?: пожалуйста| please)?$/u.test(
      text,
    )
  )
    return 'step';
  if (
    /^(?:с психологом|к психологу|психолог|поговорить|a counsell?or|a therapist|talk to someone|психологпен|сөйлескім келеді)$/u.test(
      text,
    )
  )
    return 'professional';
  return null;
}

/** @param {{role: string, text: string}[]} turns @param {boolean} [wellbeingMode] */
export function wellbeingKind(turns, wellbeingMode = false) {
  let kind = null;
  for (const turn of turns) {
    if (turn.role === 'user') {
      kind = responseKind(normalise(turn.text), kind || (wellbeingMode ? 'stress' : null));
    }
  }
  return kind;
}

/** Local, role-independent reply. No text leaves the application.
 * @param {{role: string, text: string}[]} turns
 * @param {string} locale
 * @param {boolean} [wellbeingMode]
 * @returns {string | null}
 */
export function wellbeingAnswer(turns, locale, wellbeingMode = false) {
  const kind = wellbeingKind(turns, wellbeingMode);
  if (!kind) return wellbeingMode ? wellbeingFallback(locale) : null;
  return replies[kind][locale === 'kk' || locale === 'en' ? locale : 'ru'];
}

/** @param {string} locale */
export function wellbeingFallback(locale) {
  const text = {
    ru: 'Как вам сейчас удобнее продолжить? Можно написать «передышка», если хочется немного успокоиться, «первый шаг», если дел слишком много, или «с психологом», если хочется поговорить со специалистом.',
    kk: 'Қазір әңгімені қалай жалғастырғыңыз келеді? Сәл тынығу үшін «тынығып алғым келеді», іс көбейіп кетсе «алғашқы қадам», ал маманмен сөйлескіңіз келсе «психологпен» деп жазуыңызға болады.',
    en: 'What would feel useful right now? You can write “a breather” to pause, “a first step” if there is too much to do, or “a counsellor” to talk about finding someone to speak with.',
  };
  return text[locale === 'kk' || locale === 'en' ? locale : 'ru'];
}
