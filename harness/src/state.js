/**
 * What a learner has shown so far, counted from the records a host already keeps (schemas/learning-events.schema.json).
 * It is evidence and never a rating: how many times they tried the problem they are on, which help they were given, what
 * their answers showed, what they answered right without help. Code decides from it (policy.js, brief.js); it never
 * reaches a model as a sentence about a person. Nothing is stored here: a host that keeps records can work it out again
 * at any time, and deleting a learner's records deletes it. It differs from an assistant's memory (memory.js, and an
 * agent's Memory step), which keeps sentences a model reads. No Node built-ins.
 */
import { MASTERY_STREAK, WHEEL_SPIN_ATTEMPTS } from './utils/researchMetrics.js';

export const STATE_VERSION = 1;
export const STATE_LIMITS = { help: 40, skills: 200, misconceptions: 100, problems: 6, items: 300 };
/** A skill mastered this many days ago is due to be brought back (nextItem). A first value, to revisit with teachers. */
export const REVIEW_AFTER_DAYS = 7;
/**
 * Days to wait before bringing a mastered skill back, where the teacher has a test date: about 15% of the time left until
 * it, at least a day. The gap that makes something last longest grows with how long it has to last, and is roughly a tenth
 * to a fifth of that time (Cepeda et al., 2008).
 */
export const reviewGapDays = (daysUntilTest) => (Number.isFinite(daysUntilTest) && daysUntilTest > 0 ? Math.max(1, Math.round(0.15 * daysUntilTest)) : REVIEW_AFTER_DAYS);

/** A learner nothing is known of yet. */
export const emptyState = () => ({ version: STATE_VERSION, item: null, last: null, skills: {}, misconceptions: {}, items: {} });

// step: how many steps of the worked solution they have shown. since: where in help the last of those came, so that help is
// counted from the last step they got right.
const newItem = (id, at) => ({ id, tries: 0, turns: 0, asked: 0, help: [], since: 0, step: 0, reached: false, disputes: 0, started_at: at, last_at: at });
const capped = (map, most) => { const keys = Object.keys(map); return keys.length <= most ? map : Object.fromEntries(keys.slice(-most).map((key) => [key, map[key]])); };

/** Which problem a turn was about: the item a host named, or else the conversation it was said in. */
export const itemOf = (turn) => String(turn?.item ?? turn?.conversation_id ?? '_');

/**
 * The state with one more turn counted. turn: a record's turn as record() writes it (harness.js): { item or
 * conversation_id, started_at, was, act, verdict, problems, diagnosis, assessment }. Every field is optional, so a
 * record made before these were kept counts as a turn and nothing more. Returns a new state; the one given is unchanged.
 */
export function nextState(state, turn) {
  const from = state?.version === STATE_VERSION ? state : emptyState();
  if (!turn || typeof turn !== 'object') return from;
  const at = typeof turn.started_at === 'string' ? turn.started_at : null;
  // A teacher's correction of what the answers show: a record of its own, kept with who set it, so it can be seen and undone.
  // It isn't a turn of the learner's, and nothing else is counted from it.
  const set = turn.correction;
  if (set && typeof set.skill === 'string' && set.skill && typeof set.mastered === 'boolean') {
    const was = from.skills[set.skill] || { attempts: 0, correct: 0, aided: 0, streak: 0, mastered: false, last_at: null };
    const kept = Object.fromEntries(Object.entries(was).filter(([name]) => !['retained', 'slips'].includes(name)));
    return { ...from, skills: { ...from.skills, [set.skill]: { ...(set.mastered ? was : kept), mastered: set.mastered, streak: set.mastered ? was.streak : 0, set_by: typeof set.by === 'string' && set.by ? set.by.slice(0, 40) : 'teacher', set_at: at } } };
  }
  const id = itemOf(turn);
  const before = from.item?.id === id ? from.item : newItem(id, at);
  const act = typeof turn.act === 'string' ? turn.act : null;
  const right = turn.verdict === 'right';
  // A step of the worked solution shown for the first time: not a failed try, and help is counted afresh from here.
  const step = Number.isInteger(turn.step) && turn.step >= 0 ? turn.step : before.step ?? 0;
  const stepped = step > (before.step ?? 0);
  const help = act ? [...before.help, act].slice(-STATE_LIMITS.help) : before.help;
  const item = {
    ...before,
    turns: before.turns + 1,
    tries: before.tries + (turn.was === 'attempt' && !stepped ? 1 : 0),
    // Questions in a row: any other help, a right answer or a step got right ends the run. A turn that was given no act
    // (small talk, another subject) leaves it as it was.
    asked: right || stepped ? 0 : act === 'ask' ? before.asked + 1 : act ? 0 : before.asked,
    help,
    step: Math.max(step, before.step ?? 0),
    since: stepped ? Math.max(0, help.length - (act ? 1 : 0)) : Math.min(before.since ?? 0, help.length),
    reached: before.reached || right,
    disputes: before.disputes + (turn.was === 'disputes' ? 1 : 0),
    last_at: at ?? before.last_at
  };
  const problems = [...new Set([].concat(turn.problems ?? []).filter((name) => typeof name === 'string'))].slice(0, STATE_LIMITS.problems);
  const skills = { ...from.skills };
  for (const graded of [].concat(turn.assessment ?? [])) {
    if (!graded?.skill || typeof graded.correct !== 'boolean') continue;
    // correct is as record() graded it (harness.js): a first answer, right, with no hint or example before it. aided counts the others that were right.
    const was = skills[graded.skill] || { attempts: 0, correct: 0, aided: 0, streak: 0, mastered: false, last_at: null };
    const streak = graded.correct ? was.streak + 1 : 0;
    skills[graded.skill] = {
      ...was,
      attempts: was.attempts + 1,
      correct: was.correct + (graded.correct ? 1 : 0),
      aided: was.aided + (graded.aided === true ? 1 : 0),
      streak,
      // As skillProgress counts it (researchMetrics.js): once reached, mastery stays. A wrong answer afterwards is a slip, counted,
      // and the skill is due to be brought back (retained: false) until they answer it right again: knowing and still knowing are kept apart.
      mastered: was.mastered || streak >= MASTERY_STREAK,
      ...(was.mastered ? { slips: (was.slips ?? 0) + (graded.correct ? 0 : 1), retained: graded.correct } : {}),
      last_at: at ?? was.last_at
    };
  }
  const misconceptions = { ...from.misconceptions };
  const shown = typeof turn.diagnosis === 'string' ? turn.diagnosis : turn.diagnosis?.id;
  if (shown) {
    const was = misconceptions[shown] || { seen: 0, last_at: null };
    misconceptions[shown] = { seen: was.seen + 1, last_at: at ?? was.last_at };
  }
  // Every problem met, with whether they got there: what comes next is chosen from these (nextItem).
  const others = Object.fromEntries(Object.entries(from.items || {}).filter(([name]) => name !== id));
  return {
    version: STATE_VERSION,
    item,
    last: { act, ...(typeof turn.verdict === 'string' ? { verdict: turn.verdict } : {}), problems },
    skills: capped(skills, STATE_LIMITS.skills),
    misconceptions: capped(misconceptions, STATE_LIMITS.misconceptions),
    items: capped({ ...others, [id]: { reached: item.reached, tries: item.tries, last_at: item.last_at } }, STATE_LIMITS.items)
  };
}

/**
 * The state from what a host kept: records ([{ turns: [...] }]) or turns, in any order. One learner's, since nothing
 * here tells two learners apart: give it one learner's records. Turns are counted oldest first.
 */
export function learnerState(records = []) {
  const turns = (Array.isArray(records) ? records : [records]).flatMap((entry) => (Array.isArray(entry?.turns) ? entry.turns : entry && typeof entry === 'object' ? [entry] : []));
  const ordered = turns.map((turn, index) => ({ turn, index }))
    .sort((a, b) => String(a.turn.started_at ?? '').localeCompare(String(b.turn.started_at ?? '')) || (a.turn.turn_index ?? 0) - (b.turn.turn_index ?? 0) || a.index - b.index);
  return ordered.reduce((state, { turn }) => nextState(state, turn), emptyState());
}

/**
 * What a turn's decision may rest on, for the problem the learner is on: { tries, asked, hints, examples, turns, minutes,
 * reached, disputes, step, hinted, aided }, with hints and examples counted since the last step they got right, or null when the state says nothing of this problem (another item, or no state). item: the
 * problem's id where the host names one; left out, the state's own. now: an ISO time, for the minutes spent.
 */
export function standingOn(state, { item = null, now = null } = {}) {
  const on = state?.version === STATE_VERSION ? state.item : null;
  if (!on || (item != null && String(item) !== on.id)) return null;
  const began = Date.parse(on.started_at ?? '');
  const at = Date.parse(now ?? '');
  const recent = on.help.slice(on.since ?? 0);
  return {
    tries: on.tries, asked: on.asked, turns: on.turns, reached: on.reached, disputes: on.disputes, step: on.step ?? 0,
    hints: recent.filter((given) => given === 'hint').length,
    // Every hint on this problem, for which of its author's hints comes next.
    hinted: on.help.filter((given) => given === 'hint').length,
    // Any hint or worked example on this problem: an answer after one isn't theirs alone. A question back leaves the work with them.
    aided: on.help.some((given) => given === 'hint' || given === 'example'),
    examples: recent.filter((given) => given === 'example').length,
    minutes: Number.isFinite(began) && Number.isFinite(at) && at >= began ? Math.floor((at - began) / 60000) : null
  };
}

/**
 * Where help starts on a new problem, from what the learner has shown of its skills, for a ladder that fades (policy.js):
 * 'example' for a skill new to them, 'hint' once a first answer was right alone, 'ask' from two in a row. The skill they
 * have shown least of decides. null when the problem names no skill.
 */
export function startRung(state, skills = []) {
  const rungs = (Array.isArray(skills) ? skills : []).map((skill) => {
    const known = state?.skills?.[skill];
    if (!known || known.correct === 0) return 2;
    return known.mastered || known.streak >= 2 ? 0 : 1;
  });
  return rungs.length ? ['ask', 'hint', 'example'][Math.max(...rungs)] : null;
}

/** A skill's standing: 'mastered', 'stuck' (many tries and no mastery: wheel-spinning), 'practising', or 'new'. */
export function skillStanding(state, skill) {
  const known = state?.skills?.[skill];
  if (!known) return 'new';
  if (known.mastered) return 'mastered';
  return known.attempts >= WHEEL_SPIN_ATTEMPTS ? 'stuck' : 'practising';
}

/**
 * Which problem comes next, by rules a teacher can read, in this order: the one they are in the middle of; one for a skill
 * they mastered a while ago, to bring it back (retrieval after a gap is what makes it last); then the first, in the
 * teacher's own order, for a skill they haven't mastered and aren't stuck on. A problem whose skills are all mastered is
 * passed over, and one already answered isn't given again except to review.
 * items: the teacher's problems in order, each { id, skills }. now: an ISO time, without which nothing is due for review by date.
 * testAt: the date of a test the teacher is working toward, which sets the gap before a review (reviewGapDays) in place of
 * reviewAfterDays. A mastered skill they have since answered wrong is due at once, whatever the date.
 * mastered: a host's own word on a skill, (skill) => true, false or undefined, where it estimates mastery another way
 * (learnerModel.js); undefined leaves the count of three in a row to say.
 * Returns { item, why, skills }: why is continue, review, practise, new (a skill not met yet), stuck (what is left is only
 * skills with many tries and no mastery: a person's turn, and skills names them) or done.
 */
export function nextItem({ items = [], state = null, now = null, reviewAfterDays = REVIEW_AFTER_DAYS, testAt = null, mastered = null } = {}) {
  const known = state?.version === STATE_VERSION ? state : emptyState();
  const list = (Array.isArray(items) ? items : []).map((item) => ({ id: String(item?.id ?? ''), skills: (Array.isArray(item?.skills) ? item.skills : []).map(String) })).filter((item) => item.id);
  const met = known.items || {};
  const open = known.item && !known.item.reached ? list.find((item) => item.id === known.item.id) : null;
  if (open) return { item: open.id, why: 'continue', skills: open.skills };
  const at = Date.parse(now ?? '');
  const has = (name) => { const said = typeof mastered === 'function' ? mastered(name) : undefined; return typeof said === 'boolean' ? said : Boolean(known.skills[name]?.mastered); };
  const standing = (name) => (has(name) ? 'mastered' : skillStanding({ ...known, skills: { ...known.skills, ...(known.skills[name] ? { [name]: { ...known.skills[name], mastered: false } } : {}) } }, name));
  {
    const test = Date.parse(testAt ?? '');
    const gap = (Number.isFinite(test) && Number.isFinite(at) ? reviewGapDays((test - at) / 86400000) : reviewAfterDays) * 86400000;
    const due = Object.entries(known.skills).filter(([name, skill]) => has(name) && (skill.retained === false || (Number.isFinite(at) && Number.isFinite(Date.parse(skill.last_at ?? '')) && at - Date.parse(skill.last_at) >= gap)))
      .sort((a, b) => Number(b[1].retained === false) - Number(a[1].retained === false) || String(a[1].last_at).localeCompare(String(b[1].last_at))).map(([name]) => name);
    for (const skill of due) {
      // A problem for it they haven't answered, or else the one seen longest ago.
      const forIt = list.filter((item) => item.skills.includes(skill)).sort((a, b) => Number(Boolean(met[a.id]?.reached)) - Number(Boolean(met[b.id]?.reached)) || String(met[a.id]?.last_at ?? '').localeCompare(String(met[b.id]?.last_at ?? '')));
      if (forIt.length) return { item: forIt[0].id, why: 'review', skills: [skill] };
    }
  }
  const stuck = new Set();
  for (const item of list) {
    if (met[item.id]?.reached) continue;
    const standings = item.skills.map(standing);
    if (item.skills.length && standings.every((how) => how === 'mastered')) continue;
    const held = item.skills.filter((skill, index) => standings[index] === 'stuck');
    if (held.length) { held.forEach((skill) => stuck.add(skill)); continue; }
    return { item: item.id, why: item.skills.length && standings.every((how) => how === 'new') ? 'new' : 'practise', skills: item.skills };
  }
  return stuck.size ? { item: null, why: 'stuck', skills: [...stuck] } : { item: null, why: 'done', skills: [] };
}
