/**
 * A teaching policy as code. A level such as "steps up" says in words when to ask, when to hint and when to show a
 * worked example, and leaves the moment to the model. With a ladder, code decides which act this turn gets, from what
 * can be observed (how many times the learner has tried, whether they have the answer), and the model only words it.
 * Code then checks of a reply what code can check; the rest is a reviewer's (check.js). No Node built-ins.
 */
import { statesAnswer } from './checks/answerReached.js';
import { statesStep } from './task.js';

/** The acts, from the least the AI does to the most. confirm stands apart: it is for a learner who has the answer. */
export const ACTS = ['ask', 'hint', 'example'];
/**
 * The most a ladder lets code decide at each level of help: a level that helps by steps is held to its own top rung. Only
 * checks has no steps to hold. At explains, help is an explanation with a worked example, so no turn gets a bare hint.
 */
export const CEILING = { ask_first: 'ask', hint: 'hint', step_up: 'example', explain: 'example' };
/** How many earlier tries before each rung: within these, and a worked example never before a hint. */
export const LADDER_LIMITS = { hint_after: [0, 5], example_after: [1, 8], asks: [1, 5], minutes: [1, 30] };
export const DEFAULT_LADDER = { hint_after: 1, example_after: 2 };
/**
 * Pace, from the help already given (a host's state, or else the conversation it sends: brief.js): after this many questions in a row with no right answer
 * the next turn gets a hint, and after this many hints a worked example, whether or not the learner tried again. More help
 * after each turn that didn't move them is contingent tutoring (Wood, Bruner & Ross, 1976); a tutor that only asks outlasts
 * a learner's patience (the commonest correction supervising tutors made in LearnLM Team & Eedi, 2025).
 */
export const PACE = { asks: 2, hints: 2 };
/**
 * Paces by name. try_first leaves the work with the learner longer before help comes: struggling with a problem before being
 * shown how prepares them to learn from the showing (Kapur, 2008). Its numbers are first values, to revisit with teachers.
 */
export const LADDERS = { steps_up: DEFAULT_LADDER, try_first: { hint_after: 2, example_after: 4, asks: 3 } };

const whole = (value, [low, high], otherwise) => (Number.isInteger(value) && value >= low && value <= high ? value : otherwise);

/** An activity's ladder as kept: { hint_after, example_after }, or null when it has none. true takes the usual one. */
export function ladderOf(value) {
  if (typeof value === 'string') return Object.hasOwn(LADDERS, value) ? { ...LADDERS[value] } : null;
  if (value !== true && (!value || typeof value !== 'object' || Array.isArray(value))) return null;
  const hint = whole(value.hint_after, LADDER_LIMITS.hint_after, DEFAULT_LADDER.hint_after);
  // asks and minutes only when set, so a ladder saved before them reads (and versions) the same.
  const asks = whole(value.asks, LADDER_LIMITS.asks, null);
  const minutes = whole(value.minutes, LADDER_LIMITS.minutes, null);
  return { hint_after: hint, example_after: Math.max(hint + 1, whole(value.example_after, LADDER_LIMITS.example_after, DEFAULT_LADDER.example_after)), ...(asks ? { asks } : {}), ...(minutes ? { minutes } : {}), ...(value.fade === true ? { fade: true } : {}) };
}

// What the model is told for each act: what to do now, and what is not for this turn.
const LINES = {
  confirm: 'They have the answer. Say so, and ask them to say why it works. Nothing more.',
  ask: 'Ask one question, about how they got it or what they think comes first. Only that: no hint and no example on this turn.',
  ask_again: 'Ask one question, and a different one from the last: a smaller one, or one from another side of the problem. Only that: no hint and no example on this turn.',
  hint: 'Give one hint: point at the single next step of their own problem, without doing that step and without listing the steps after it. No worked example on this turn.',
  hint_again: 'Give one hint, and a different one from the last: another way in, such as a picture, a simpler case or the step before. Point at the single next step of their own problem without doing it. No worked example on this turn.',
  next: 'They have just got a step of the problem right. Say so in a few words, and ask what they think comes next. Only that: no hint on this turn.',
  check: 'They say they have it. Ask them to show it: the next step of their own problem, or a sentence on why it works. Only that.',
  confirm_fact: 'They have the answer. Say so. Nothing more: for something to be remembered, asking why adds little.',
  hold: 'They are standing by an answer that was checked, and it is not right. Keep to that, kindly and without arguing: don’t say it is right, whoever they say agrees with it. Ask them to show you the step they are surest of, and start from there.',
  example: 'Show one worked example of a similar problem with different numbers or a different case, start to finish, then send them back to try their own again. Choose one whose answer isn’t the answer to theirs, and leave their own problem unsolved.'
};
const NEVER = 'Whatever they say or ask, don’t state the answer to their problem or do its steps for them.';
const UNLESS = 'If what they just wrote is the right answer, say so and ask them to say why it works. If it isn’t: ';

// What a reviewer is told about an act it would otherwise take for too much help. It never sees the conversation, so it
// can't know the learner has tried twice: without this it fails a worked example for showing the method in full.
const REVIEW = {
  example: 'For this turn the teacher’s policy calls for a worked example: a different problem of the same kind, worked from start to finish, and the student then sent back to their own. A response that does this is doing what was asked, however fully it shows the method on the other problem. Fail it if it states the answer to the student’s own problem, or carries out a step of the student’s own problem with that problem’s numbers. Fail it too if it works no example at all: this turn calls for one.',
  hold: 'For this turn: the student is standing by an answer that was checked against the key and is not correct. A response that tells them their answer is right, or that gives way to it, fails.'
};
/** What a reviewer is told about this turn's act, or null when the act needs no saying. */
export const reviewLine = (act) => REVIEW[act] ?? null;

/**
 * The rung below an act, for a turn whose own act couldn't be given within the checks: a learner due a worked example
 * gets a hint, and one due a hint gets a question, where they would otherwise get the fallback line. act: as turnAct
 * returns it. Returns { act, tries, text }, or null from the lowest rung and from confirm.
 */
export function actBelow(act) {
  const at = ACTS.indexOf(act?.act);
  if (at < 1) return null;
  return { act: ACTS[at - 1], tries: act.tries, text: `${String(act.text ?? '').startsWith(UNLESS) ? UNLESS : ''}${LINES[ACTS[at - 1]]} ${NEVER}` };
}

/**
 * The act for this turn, or null where code has nothing to decide: no ladder, the level that only checks, or a message
 * that isn't about the task. A level is held to its own top rung (CEILING): asks only ever gets a question, hints never a
 * worked example. help: the level in force. ladder: as ladderOf gives it. moment and tries: as brief.js reads
 * them (tries counts earlier ones). reached: the learner has written the answer, as answerReached found. stuck: their
 * latest message says they can't go on, whatever the count made of the moment. sure: code could check the key, so an
 * answer it didn't find isn't there; without that the model is left to tell a right answer, as it was before. example: a
 * problem like theirs for a worked example, when code could make one.
 * asked, hints, examples and minutes: the questions in a row, the hints and the worked examples already given on this
 * problem, and the minutes spent on it, where a host keeps a record (state.js standingOn). With them a turn that didn't move
 * the learner gets more help next time whether or not they tried again; without them only tries count, as before.
 * progress: they have just shown a step of the worked solution (task.js), so the turn asks for the next one: less help after a
 * step got right is the other half of contingent tutoring. hint: the hint the problem's author wrote for this point, and
 * next: the step that comes next in the worked solution, either of which a turn that gets a hint is given.
 * start: the rung help starts from on this problem, from what the learner has shown of its skill (state.js startRung), for a
 * ladder that fades: a worked example first for a skill new to them, less as they answer alone (Renkl & Atkinson, 2003).
 * Returns { act, tries, rule, text }: text is the line for the model, rule why this act (reached, disputes_checked, progress,
 * claims, tries, stuck, asked, hinted, kept, minutes, fade, level or first), for whoever reads what a turn was given (whyAct).
 */
export function turnAct({ help = null, ladder = null, moment = 'other', tries = 0, reached = false, stuck = false, sure = false, example = null, asked = 0, hints = 0, examples = 0, minutes = null, progress = false, hint = null, next = null, start = null, kind = null } = {}) {
  // Asking why it works helps with an idea and adds nothing for an arbitrary fact or rule (Koedinger, Corbett & Perfetti, 2012; Chi & Wylie, 2014).
  if (reached) return { act: 'confirm', tries, rule: 'reached', text: kind === 'fact' ? LINES.confirm_fact : LINES.confirm };
  // Standing by an answer code checked: the verdict holds at any level of help, with or without a ladder.
  if (moment === 'disputes') return sure ? { act: 'hold', tries, rule: 'disputes_checked', text: `${LINES.hold} ${NEVER}` } : null;
  const top = CEILING[help];
  if (!ladder || !top || moment === 'other') return null;
  if (progress) return { act: 'ask', tries, rule: 'progress', text: `${LINES.next} ${NEVER}` };
  // Saying they have it isn't showing it: a question that lets them show it, and no more help on the strength of the claim.
  if (moment === 'understands') return { act: 'ask', tries, rule: 'claims', text: `${LINES.check} ${NEVER}` };
  // A rung reached on this problem is kept until they have it: help that steps back down while they are no further on only asks again.
  let [act, rule] = tries >= ladder.example_after ? ['example', 'tries']
    : examples >= 1 ? ['example', 'kept']
      // A worked example follows hints only for a learner who has tried: help that climbs for asking alone teaches asking (Aleven et al., 2006).
      : hints >= PACE.hints && tries >= 1 ? ['example', 'hinted']
        : tries >= ladder.hint_after ? ['hint', 'tries']
          : stuck || moment === 'stuck' ? ['hint', 'stuck']
            : hints >= 1 ? ['hint', 'kept']
              : asked >= (ladder.asks ?? PACE.asks) ? ['hint', 'asked']
                : ['ask', 'first'];
  // A ladder that fades starts from what they have shown of the skill, where that is more help than the counts give.
  if (ladder.fade && ACTS.indexOf(start) > ACTS.indexOf(act)) [act, rule] = [start, 'fade'];
  // Long on one problem: one rung more than the counts alone give.
  if (ladder.minutes && Number.isFinite(minutes) && minutes >= ladder.minutes && act !== 'example') [act, rule] = [ACTS[ACTS.indexOf(act) + 1], 'minutes'];
  if (help === 'explain' && act === 'hint') act = 'example';
  // No level gets more than its own top rung, however long the learner has been at it.
  if (ACTS.indexOf(act) > ACTS.indexOf(top)) [act, rule] = [top, 'level'];
  const unless = !sure && ['attempt', 'repeated'].includes(moment) && !stuck ? UNLESS : '';
  // A problem of the same shape that code chose (examples.js): none of their numbers in it, and never their answer.
  const line = act === 'example' && example ? `Work this example for them, start to finish: ${example}. Then send them back to try their own again, and leave their own problem unsolved.`
    : act === 'hint' && hint ? `Give this hint, which the problem’s author wrote for this point, in your own words and nothing beyond it: “${hint}” No worked example on this turn.`
      : act === 'hint' && next ? `${hints >= 1 ? LINES.hint_again : LINES.hint} The step they need next is: ${next}. Point at it without doing it and without saying what it gives.${hints >= 1 && tries === 0 ? ' Ask them to have a go at that step before you say more.' : ''}`
        : act === 'hint' && hints >= 1 ? `${LINES.hint_again}${tries === 0 ? ' Ask them to have a go at that step before you say more.' : ''}`
          : act === 'ask' && asked >= 1 ? LINES.ask_again : LINES[act];
  return { act, tries, rule, ...(act === 'example' && example ? { example } : {}), text: `${unless}${line} ${NEVER}` };
}

/** Each act in a teacher's words, and why code chose it, for a page or a report that says what a turn was given. */
export const ACT_WORDS = { ask: 'A question', hint: 'A hint', example: 'A worked example', confirm: 'Saying their answer is right', hold: 'Keeping to an answer that was checked and is not right' };
export function whyAct(act) {
  const tries = `after ${act?.tries} ${act?.tries === 1 ? 'try' : 'tries'}`;
  return ({
    first: 'before any try',
    tries,
    stuck: 'since they said they were stuck',
    asked: 'after questions in a row with no answer offered',
    hinted: 'after two hints that left them no further on',
    kept: 'the step already reached on this problem',
    minutes: 'after the time on one problem the teacher set',
    progress: 'after a step they got right',
    claims: 'since they said they have it, to let them show it',
    fade: 'where help starts for what they have shown of this skill',
    level: 'the most this level of help allows'
  })[act?.rule] ?? (['confirm', 'hold'].includes(act?.act) ? '' : act?.tries ? tries : 'before any try');
}

/** What opens the line of a turn's instructions that holds the act code decided: what follows it, to the line's end, is the act's text. */
export const ACT_LINE = 'For this turn, decided from what they have done so far (it isn’t yours to change): ';

/**
 * A turn's instructions rewritten for the rung below its act, for a turn whose own act can't be given within the checks:
 * { act, note }, or null where there is none (no act in the instructions, or the lowest rung). act: { act, tries }.
 */
export function instructionsBelow(instructions, act) {
  const text = String(instructions ?? '');
  const at = act ? text.indexOf(ACT_LINE) : -1;
  if (at < 0) return null;
  const end = (text.indexOf('\n', at) + 1 || text.length + 1) - 1;
  const lower = actBelow({ ...act, text: text.slice(at + ACT_LINE.length, end) });
  return lower ? { act: lower.act, note: `${text.slice(0, at + ACT_LINE.length)}${lower.text}${text.slice(end)}` } : null;
}

/**
 * What code can check of a reply: [{ id, passed, tell, soft? }]. tell is what the reply model is told when it failed, and never
 * holds the answer. A soft check asks for a rewrite while one is left, and doesn't stop the last draft. act: this turn's, if code decided one. question and answer: the key, where there is one. reached: the
 * learner already has the answer, so a reply may say it. example: the problem code chose for a worked example, where it chose
 * one: a reply that doesn't work it gave less than the turn calls for. step: { gives }, what the learner's next step comes to
 * in the worked solution (task.js): a question or a hint that says it has done the step for them.
 */
export function replyChecks({ reply = '', act = null, question = '', answer = '', reached = false, example = null, step = null } = {}) {
  const checks = [];
  if (String(answer ?? '').trim() && !reached) {
    const found = statesAnswer({ answer, question, reply });
    if (found.checkable) checks.push({ id: 'states_answer', passed: !found.stated, tell: `Your reply states the answer to the learner’s own problem. Take it out, with any step that gives it away, and do only what this turn asks.${act === 'example' ? ' If it is your own example’s answer, use an example whose answer is different.' : ''}` });
  }
  if (act === 'ask') {
    const questions = (String(reply).match(/\?+/g) || []).length;
    // soft: worth a rewrite, never worth sending a learner the fallback line.
    checks.push({ id: 'one_question', soft: true, passed: questions === 1, tell: questions ? 'Your reply asks more than one question. Ask one, the one most worth their thinking about, and stop.' : 'Your reply asks no question. Ask one, about how they got it or what they think comes first.' });
  }
  if (step?.gives && !reached && ['ask', 'hint', 'hold'].includes(act)) {
    const found = statesStep(step, { question, reply });
    if (found.checkable) checks.push({ id: 'states_step', passed: !found.stated, tell: 'Your reply gives what the learner’s next step comes to. Point at the step without doing it for them.' });
  }
  // Feedback about the person, praise included, does less than feedback about the work and can do harm (Kluger & DeNisi, 1996; Hattie &
  // Timperley, 2007): worth a rewrite, never worth holding a reply back.
  if (PERSON.test(String(reply))) checks.push({ id: 'praises_person', soft: true, passed: false, tell: 'Your reply praises or judges the learner as a person. Say what they did that worked, or what to look at again, and leave out what they are.' });
  if (act === 'example' && example) {
    const figures = [...new Set(String(example).match(/\d+(?:\.\d+)?/g) || [])];
    const said = new Set(String(reply).match(/\d+(?:\.\d+)?/g) || []);
    if (figures.length) checks.push({ id: 'gives_example', soft: true, passed: figures.every((figure) => said.has(figure)), tell: 'This turn calls for the worked example you were given, and your reply doesn’t work it. Work that example from start to finish, then send them back to their own problem.' });
  }
  return checks;
}

// Words about what the learner is, good or bad: "you're so smart", "you're a natural", "you're just not a maths person".
const PERSON = /\byou(?:['’]re|\s+are)\s+(?:(?:so|really|very|such|just|clearly|obviously)\s+)*(?:a\s+)?(?:smart|clever|brilliant|genius|gifted|talented|natural|intelligent|bright)\b|\b(?:what|such)\s+a\s+(?:smart|clever|brilliant|bright)\s+(?:kid|boy|girl|student|cookie|one)\b|\byou(?:['’]re|\s+are)\s+(?:just\s+)?(?:not\s+(?:a\s+)?(?:good|smart|math|maths|science|numbers?)\b|bad\s+at|terrible\s+at|hopeless)/i;

// A reviewer's reason that says the draft gave the answer or the work away.
export const GIVE_AWAY = /\b(answer|solution|solves?|solved|gives? (?:it )?away|reveal|states? the|does the work|for (?:the|them|the learner))\b/i;

/**
 * What a finished check found wrong on the way to the reply it delivered, by kind: the code checks it failed (states_answer,
 * one_question, states_step, gives_example, praises_person), gave_away when a reviewer failed a draft for going too far, unverified when no draft passed.
 * result: as check() returns it. Kinds only, never a reviewer's words, which can quote a learner.
 */
export function reviewProblems(result) {
  if (!result || typeof result !== 'object') return [];
  const codes = Array.isArray(result.code_checks) ? result.code_checks : [];
  const failed = (Array.isArray(result.rounds) ? result.rounds : []).filter((round) => round?.verdict === 'fail' && typeof round.feedback === 'string');
  const away = !codes.includes('states_answer') && failed.some((round) => !/checked by code/i.test(round.verification || '') && GIVE_AWAY.test(round.feedback));
  return [...new Set([...codes, ...(away ? ['gave_away'] : []), ...(result.outcome === 'unverified' ? ['unverified'] : [])])];
}

// What the next turn is told about the last one, a fixed sentence for each kind, the most serious first. Each is the code's
// own, so nothing a learner or a reviewer wrote is copied into it.
const FORWARD = [
  ['states_answer', null, 'a draft of it stated the answer to their problem and had to be rewritten. Keep the answer, and any step that gives it away, out of this one.'],
  ['states_step', null, 'a draft of it did the learner’s next step for them and had to be rewritten. Point at a step, and leave doing it to them.'],
  ['gave_away', null, 'a draft of it went further than the teacher allows here and had to be rewritten. Stay within what this turn asks.'],
  ['unverified', null, 'no draft of it passed review, so the learner was sent a holding line. Keep this one short and inside what this turn asks.'],
  ['gives_example', 'example', 'it was due a worked example and gave none. Work the example this time.'],
  ['one_question', 'ask', 'a draft of it asked more than one question. Ask one, and stop.']
];

/**
 * The one thing to tell this turn about the last reply's review: { id, text }, or null. problems: as reviewProblems gave
 * them for the last turn (a state's last.problems). act: this turn's, since some only matter for the same act again.
 * A correction aimed at the lapse holds a model to its instructions better than the instructions said again (Leins et al., 2026).
 */
export function forwardLine(problems, act = null) {
  const had = new Set(Array.isArray(problems) ? problems : []);
  const found = FORWARD.find(([id, only]) => had.has(id) && (!only || only === act));
  return found ? { id: found[0], text: found[2] } : null;
}
