/**
 * The problem a learner is on, as more than its question and key: the steps of a worked solution, the hints its author
 * wrote, the wrong answers it commonly gets and what each shows, and the skills it practises. With them code can see a
 * step the learner has right, point a hint at the step that comes next, and name what a wrong answer shows in any
 * subject, where diagnose.js can only for arithmetic. What a step gives is a key like the answer: code and a reviewer
 * read it, and the model that writes a reply never does. No Node built-ins.
 */
import { answerReached, shownIn, statesAnswer } from './checks/answerReached.js';

export const TASK_LIMITS = { id: 120, question: 4000, answer: 600, steps: 12, does: 300, gives: 120, hints: 8, hint: 600, wrong: 12, shows: 300, skills: 10, skill: 120 };

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
// Words a model may be given must not hold the key: a step or a hint that states the answer is left out, not passed on.
const holdsKey = (words, answer, question) => Boolean(answer) && statesAnswer({ answer, question, reply: words }).stated;

/**
 * An item as code reads it, or null when there is nothing to read: { id, question, answer, skills, steps: [{ does, gives, hint? }],
 * hints: [text], wrong: [{ answer, shows, misconception }] }. A string is an id alone. Each list is kept within its
 * limit, and a step's or a hint's words that state the answer are dropped, since they go to the reply model.
 */
export function taskItem(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'object') return { id: text(String(value), TASK_LIMITS.id), question: '', answer: '', skills: [], steps: [], hints: [], wrong: [] };
  const question = typeof value.question === 'string' ? value.question.trim().slice(0, TASK_LIMITS.question) : '';
  const answer = typeof value.answer === 'string' ? value.answer.trim().slice(0, TASK_LIMITS.answer) : '';
  const steps = list(value.steps, TASK_LIMITS.steps)
    .map((step) => (typeof step === 'string' ? { does: text(step, TASK_LIMITS.does), gives: '' } : { does: text(step?.does, TASK_LIMITS.does), gives: text(step?.gives, TASK_LIMITS.gives), hint: text(step?.hint, TASK_LIMITS.hint) }))
    .filter((step) => step.does && !holdsKey(step.does, answer, question))
    // A step's own hint, where its author wrote one: it goes to the reply model, so it can't hold the key or what the step gives.
    .map(({ hint, ...step }) => (hint && !holdsKey(hint, answer, question) && !holdsKey(hint, step.gives, question) ? { ...step, hint } : step));
  return {
    id: value.id == null ? null : text(String(value.id), TASK_LIMITS.id) || null,
    question,
    answer,
    // What kind of knowledge it asks for, where its author says: a fact to remember, a procedure to carry out or a principle to understand.
    ...(['fact', 'procedure', 'principle'].includes(value.kind) ? { kind: value.kind } : {}),
    skills: [...new Set(list(value.skills, TASK_LIMITS.skills).map((skill) => text(String(skill ?? ''), TASK_LIMITS.skill)).filter(Boolean))],
    steps,
    hints: list(value.hints, TASK_LIMITS.hints).map((hint) => text(hint, TASK_LIMITS.hint)).filter((hint) => hint && !holdsKey(hint, answer, question)),
    wrong: list(value.wrong, TASK_LIMITS.wrong)
      .map((entry) => ({ answer: text(entry?.answer, TASK_LIMITS.gives), shows: text(entry?.shows, TASK_LIMITS.shows), ...(entry?.misconception ? { misconception: text(String(entry.misconception), TASK_LIMITS.id) } : {}) }))
      .filter((entry) => entry.answer && entry.shows)
  };
}

// A step that only rewrites an earlier one (30/45 as 2/3) comes to the same value, so the value in their words doesn't
// show the step: its own form has to be there.
const rewrites = (steps, index) => steps.slice(0, index).some((earlier) => earlier.gives && shownIn({ answer: steps[index].gives, said: [earlier.gives] }));
const tight = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, '');
const written = (gives, said) => said.some((message) => { const at = tight(message).indexOf(tight(gives)); return at >= 0 && !/[\d/.]/.test(tight(message)[at - 1] ?? '') && !/[\d/]/.test(tight(message)[at + tight(gives).length] ?? ''); });

/**
 * How far the learner's own words have got through the worked solution: { done, of, next }. done: how many of its steps
 * they have shown, counted in order up to the first whose result isn't in what they wrote. next: that step ({ does,
 * gives }), or null when they have shown them all or the steps give nothing code can look for. said: their turns, oldest first.
 */
export function stepReached(item, said = []) {
  const steps = (item?.steps || []);
  const checkable = steps.some((step) => step.gives);
  if (!checkable) return { done: 0, of: steps.length, next: null };
  let done = 0;
  for (const [index, step] of steps.entries()) {
    // A step with no result to look for can't be seen, so it is passed over when a later one has been shown.
    if (step.gives && !(rewrites(steps, index) ? written(step.gives, said) : shownIn({ answer: step.gives, question: item.question, said }))) break;
    done += 1;
  }
  // Steps with nothing to look for at the end aren't counted as done on the strength of earlier ones.
  while (done > 0 && !steps[done - 1].gives) done -= 1;
  return { done, of: steps.length, next: steps[done] ?? null };
}

/**
 * The listed wrong answer the learner's latest message gives: { answer, shows, misconception?, index }, or null. latest:
 * what they just wrote. An author's list says what a wrong answer shows for this very problem, so it comes before anything
 * worked out from the numbers.
 */
export function wrongShown(item, latest = '') {
  const said = [String(latest ?? '')];
  const index = (item?.wrong || []).findIndex((entry) => answerReached({ answer: entry.answer, question: item.question, said }).now);
  return index < 0 ? null : { ...item.wrong[index], index };
}

/** Whether a reply gives away what the learner's next step gives: { stated, checkable }, as statesAnswer says of the key. */
export function statesStep(step, { question = '', reply = '' } = {}) {
  return step?.gives ? statesAnswer({ answer: step.gives, question, reply }) : { stated: false, checkable: false };
}
