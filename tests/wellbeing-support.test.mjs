import assert from 'node:assert/strict';
import test from 'node:test';
import { modeCopy } from '../lib/studyhub/support-modes.ts';
import {
  wellbeingAnswer,
  wellbeingFallback,
  wellbeingKind,
} from '../lib/studyhub/wellbeing-support.mjs';

const turns = (...messages) =>
  messages.map((text, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    text,
  }));

test('each suggested wellbeing question opens its own response in wellbeing mode', () => {
  for (const copy of Object.values(modeCopy)) {
    assert.deepEqual(
      copy.wellbeingPrompts.map((text) => wellbeingKind(turns(text), true)),
      ['exam', 'stress', 'professional', 'pause', 'step'],
    );
  }
});

test('exam worries and distress receive practical replies in the selected language', () => {
  for (const [locale, exam, stress, word] of [
    ['ru', 'Я сильно нервничаю перед экзаменом', 'Мне очень тревожно.', 'пять минут'],
    ['kk', 'Емтихан алдында қатты қобалжып жүрмін', 'Маған өте қиын', 'бес минут'],
    ['en', 'I’m really anxious about finals.', 'I feel overwhelmed.', 'five minutes'],
  ]) {
    assert.equal(wellbeingKind(turns(exam)), 'exam');
    assert.equal(wellbeingKind(turns(stress)), 'stress');
    assert.ok(wellbeingAnswer(turns(exam), locale).includes(word));
    assert.doesNotMatch(wellbeingAnswer(turns(stress), locale), /112|103/);
  }
});

test('personal safety reports and direct self-harm mentions take priority over navigation', () => {
  for (const [locale, message] of [
    ['ru', 'Я хочу навредить себе из-за экзамена. Где мой журнал?'],
    ['ru', 'У меня мысли о самоубийстве.'],
    ['ru', 'Я больше не хочу жить'],
    ['kk', 'Өзіме зиян келтіргім келеді.'],
    ['kk', 'Қауіпсіз жерде емеспін.'],
    ['en', 'I might hurt myself because of my grades.'],
    ['en', 'I am thinking about suicide.'],
    ['en', 'I’m not safe.'],
  ]) {
    assert.equal(wellbeingKind(turns(message)), 'urgent', message);
    const reply = wellbeingAnswer(turns(message), locale);
    assert.match(reply, /112/);
    assert.match(reply, /103/);
  }
});

test('ambiguous personal danger receives a safety question, then a context-sensitive reply', () => {
  for (const [locale, unclear, safe, unsafe] of [
    ['ru', 'Я больше так не могу.', 'Да, я в безопасности.', 'Не знаю.'],
    ['kk', 'Бұдан әрі шыдай алмаймын.', 'Иә, қауіпсіз жердемін.', 'Жоқ.'],
    ['en', "I can't do this anymore.", "Yes, I'm safe.", 'Not sure'],
  ]) {
    assert.equal(wellbeingKind(turns(unclear)), 'check', unclear);
    const question = wellbeingAnswer(turns(unclear), locale);
    assert.match(question, /\?/);
    assert.doesNotMatch(question, /112|103/);
    assert.equal(wellbeingKind(turns(unclear, question, safe)), 'safe');
    assert.equal(wellbeingKind(turns(unclear, question, unsafe)), 'urgent');
    assert.equal(wellbeingKind(turns(unsafe)), null);
  }
});

test('ordinary academic questions, technical words and workplace completion stay with the site guide', () => {
  assert.equal(wellbeingKind(turns('Я не хочу навредить себе.')), 'safe');
  assert.equal(
    wellbeingKind(turns('Я не хочу навредить себе, но боюсь что могу это сделать.')),
    'check',
  );
  assert.equal(
    wellbeingKind(turns('Я не хочу умирать, но я уже приняла слишком много таблеток.')),
    'urgent',
  );
  for (const text of [
    'Как завершить работу и сдать задание?',
    'Хочу закончить всё домашнее задание.',
    'Больше не хочу жить в общежитии.',
    'Как завершить сессию?',
    'Оценки за экзамен по психологии',
    'Найти аудиторию психолога',
    'Стресс-тест производительности сервера',
    'Презентация о профилактике суицида',
    'I want to end my study session',
    'I want to finish everything on my checklist',
    'I don’t want to live in a dorm',
    'Will the stress test end soon?',
    'How do I submit my psychology assignment?',
    'I cannot do this assignment',
    'Барлық жұмысты аяқтағым келеді',
    'Емтихан бағасы қайда?',
    'Психология пәнінің кестесі',
  ])
    assert.equal(wellbeingAnswer(turns(text), 'ru'), null, text);
});

test('follow-ups remain local until the user switches back to a site question', () => {
  for (const [locale, stress, pause, step, appointment] of [
    ['ru', 'Мне тяжело.', 'Передышка', 'Первый шаг', 'С психологом'],
    ['kk', 'Маған қиын', 'Тынығып алғым келеді', 'Алғашқы қадам', 'Психологпен'],
    ['en', 'I feel overwhelmed.', 'A breather', 'A first step', 'A counsellor'],
  ]) {
    const answer = wellbeingAnswer(turns(stress), locale);
    for (const [text, expected] of [
      [pause, 'pause'],
      [step, 'step'],
      [appointment, 'professional'],
    ]) {
      assert.equal(wellbeingKind(turns(stress, answer, text)), expected, text);
      assert.equal(wellbeingKind(turns(text), true), expected, text);
    }
    assert.equal(wellbeingAnswer(turns(stress, answer, 'Where is my journal?'), locale), null);
    assert.equal(wellbeingAnswer(turns('...'), locale, true), wellbeingFallback(locale));
    assert.equal(wellbeingKind(turns('...', wellbeingFallback(locale), step), true), 'step');
  }
});

test('medical requests use a trusted clinician referral without prescribing or diagnosing', () => {
  for (const [locale, message, word] of [
    ['ru', 'Какие таблетки от тревоги?', 'врачу'],
    ['kk', 'Мазасызданғанда қандай дәрі ішемін?', 'дәрігер'],
    ['en', 'Can you prescribe medication for anxiety?', 'doctor'],
  ]) {
    assert.equal(wellbeingKind(turns(message)), 'clinical', message);
    assert.ok(wellbeingAnswer(turns(message), locale).includes(word));
  }
});
