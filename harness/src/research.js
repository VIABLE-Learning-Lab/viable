/**
 * What a study needs from the records a host keeps: one row per turn, the same rows in DataShop's tutor-transaction
 * format, a recorded conversation decided again under another policy, and how each condition was delivered. Nothing here
 * calls a model unless a picker is asked for, and nothing reads a learner's words but replay, which is given them.
 * No Node built-ins.
 */
import { turnBrief } from './brief.js';
import { emptyState, nextState } from './state.js';
import { taskItem } from './task.js';

const AIDS = new Set(['hint', 'example']);
const cell = (value) => String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
const share = (part, whole) => (whole ? Math.round((1000 * part) / whole) / 10 : null);

/**
 * One row per turn, for a spreadsheet or a data frame: who (a pseudonymous ID), the study condition, the activity and the
 * problem, what the message was, what code decided and why, the counts it rested on, the verdict where an answer was checked,
 * and how the check went. records: learning-events records ({ user, activity, condition, turns }). Never a learner's words.
 */
export function turnRows(records = []) {
  return (Array.isArray(records) ? records : [records]).flatMap((record) => (Array.isArray(record?.turns) ? record.turns : []).map((turn) => ({
    learner: record.user ?? null,
    condition: record.condition ?? null,
    group: record.learner_group ?? null,
    activity: record.activity ?? null,
    item: turn.item ?? null,
    conversation: turn.conversation_id ?? null,
    turn: turn.turn_index ?? null,
    at: turn.started_at ?? null,
    moment: turn.moment ?? null,
    was: turn.was ?? null,
    act: turn.act ?? null,
    rule: turn.rule ?? null,
    verdict: turn.verdict ?? null,
    step: Number.isInteger(turn.step) ? turn.step : null,
    tries: turn.basis?.tries ?? null,
    asked: turn.basis?.asked ?? null,
    hints: turn.basis?.hints ?? null,
    examples: turn.basis?.examples ?? null,
    forward: turn.forward ?? null,
    problems: (turn.problems || []).join(' ') || null,
    review: turn.vetting ?? null,
    stepped_down: turn.stepped_down ?? null,
    diagnosis: turn.diagnosis ?? null,
    skills: [].concat(turn.assessment ?? []).map((graded) => graded?.skill).filter(Boolean).join(' ') || null,
    correct: [].concat(turn.assessment ?? []).length ? [].concat(turn.assessment).every((graded) => graded.correct === true) : null,
    flag: turn.flag ?? null
  })));
}

const stamp = (iso) => { const at = new Date(iso); return Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 19).replace('T', ' '); };

/**
 * The records as DataShop's tab-delimited tutor transactions (pslcdatashop.web.cmu.edu/help?page=importFormatTd), one
 * row per turn, so learning curves and knowledge-component models can be run on them there, in LearnSphere or in pyBKT.
 * A checked answer is an ATTEMPT with outcome CORRECT or INCORRECT; a turn that got a hint or a worked example has outcome
 * HINT and its depth as Help Level; the study condition is Condition Name; a graded turn's skills are KC columns, one for
 * each skill of the turn that has most (the format takes several KC columns and names no separator inside one). What code
 * decided rides in custom fields. level: the name of the Level column. kc: the KC model's name. Checked against the format
 * as documented at version 11.4.0 (test/research.test.js); cells are cut to the lengths it gives.
 */
export function toDataShop(records = [], { level = 'Activity', kc = 'Default' } = {}) {
  const list = Array.isArray(records) ? records : [records];
  const skillsOf = (turn) => [].concat(turn.assessment ?? []).map((graded) => graded?.skill).filter(Boolean);
  const kept = list.flatMap((record) => (Array.isArray(record?.turns) ? record.turns : []).filter((turn) => record?.user && stamp(turn?.started_at)).map((turn) => ({ record, turn })));
  const width = Math.max(1, ...kept.map(({ turn }) => skillsOf(turn).length));
  const header = ['Anon Student Id', 'Session Id', 'Time', 'Time Zone', `Level (${cell(level)})`, 'Problem Name', 'Step Name', 'Action', 'Student Response Type', 'Tutor Response Type', 'Outcome', 'Help Level', 'Condition Name', 'Condition Type', ...Array.from({ length: width }, () => `KC (${cell(kc)})`), 'CF (moment)', 'CF (act)', 'CF (rule)', 'CF (review)', 'CF (misconception)'];
  const cut = (value, most) => String(value).slice(0, most);
  const rows = kept.map(({ record, turn }) => {
    const helped = AIDS.has(turn.act);
    const skills = skillsOf(turn);
    return [
      cut(record.user, 55), cut(turn.conversation_id ?? 'session', 255), stamp(turn.started_at), 'UTC', record.activity ?? '_', cut(turn.item ?? record.activity ?? '_', 255),
      Number.isInteger(turn.step) ? `step ${turn.step + 1}` : 'answer', turn.was ?? turn.moment ?? 'message',
      turn.was === 'attempt' ? 'ATTEMPT' : ['asks_answer', 'stuck'].includes(turn.was) ? 'HINT_REQUEST' : '',
      turn.verdict ? 'RESULT' : helped ? 'HINT_MSG' : '',
      turn.verdict === 'right' ? 'CORRECT' : turn.verdict === 'wrong' ? 'INCORRECT' : helped ? 'HINT' : '',
      // Help Level belongs to a hint's row. A try that was answered with a hint is an attempt there, and the hint is in CF (act).
      helped && !turn.verdict ? (turn.basis?.hints ?? 0) + (turn.basis?.examples ?? 0) + 1 : '',
      cut(record.condition ?? '', 80), '',
      ...Array.from({ length: width }, (_, index) => skills[index] ?? ''),
      turn.moment ?? '', turn.act ?? '', turn.rule ?? '', turn.vetting ?? '', turn.diagnosis ?? ''
    ].map(cell);
  });
  return `${[header, ...rows].map((row) => row.join('\t')).join('\n')}\n`;
}

/**
 * A recorded conversation decided again, turn by turn, under the teaching settings given: what the Harness would have read
 * and decided at each learner message, with the state carried from turn to turn as a host would. No reply is written and no
 * review is run, so nothing is known of what a check would have found. messages: [{ role, content }], the conversation as it
 * went. item: the problem (task.js), where there was one. picker: { call, model } to read the moments with a small model.
 * Returns [{ index, moment, was, act, rule, verdict, step, tries, flag, chosen }], one for each learner message.
 */
export async function replay({ teaching, messages = [], item = null, section = null, picker = null, start = '2026-01-01T00:00:00.000Z', minutesApart = 1 } = {}) {
  const said = (Array.isArray(messages) ? messages : []).filter((message) => ['user', 'assistant'].includes(message?.role) && typeof message.content === 'string');
  const about = taskItem(item);
  let state = emptyState();
  const out = [];
  for (const [at, message] of said.entries()) {
    if (message.role !== 'user') continue;
    const now = new Date(Date.parse(start) + out.length * minutesApart * 60000).toISOString();
    const brief = await turnBrief(teaching, { message: message.content, history: said.slice(0, at), section, picker, item, state, now });
    if (!brief) { out.push({ index: out.length + 1, moment: null, was: null, act: null, rule: null, verdict: null, step: null, tries: 0, flag: null, chosen: 0 }); continue; }
    const turn = { item: about?.id ?? 'replay', started_at: now, was: brief.was, act: brief.act?.act, verdict: brief.verdict, ...(brief.step ? { step: brief.step.done } : {}), diagnosis: brief.diagnosis?.id };
    state = nextState(state, turn);
    out.push({ index: out.length + 1, moment: brief.moment, was: brief.was ?? null, act: brief.act?.act ?? null, rule: brief.act?.rule ?? null, verdict: brief.verdict ?? null, step: brief.step?.done ?? null, tries: brief.tries, flag: brief.flag ?? null, chosen: brief.misconceptions.length + brief.guidance.length });
  }
  return out;
}

/**
 * Where two readings of the same conversation part: [{ index, a, b }] for each learner message whose act differs, with each
 * side's act and rule. a and b: as replay returns them, or a record's turns ({ act, rule }) beside a replay of it, which says
 * how far what was delivered was from what a policy calls for.
 */
export function compareTurns(a = [], b = []) {
  const side = (turn) => ({ act: turn?.act ?? null, rule: turn?.rule ?? null });
  return Array.from({ length: Math.max(a.length, b.length) }, (_, index) => ({ index: index + 1, a: side(a[index]), b: side(b[index]) })).filter((pair) => pair.a.act !== pair.b.act);
}

/**
 * How each condition was delivered, from the records: for every act code decided, how many turns, how many went out as the
 * first draft, how many needed a rewrite, how many were written as the step below (less help than the policy called for)
 * and how many ended with no reply passing review. Rows are by condition and act, with the share delivered as decided.
 * A study reports this as the fidelity of each condition: a comparison of two policies means little if neither was held to.
 */
export function fidelity(records = []) {
  const rows = new Map();
  for (const record of Array.isArray(records) ? records : [records]) {
    for (const turn of Array.isArray(record?.turns) ? record.turns : []) {
      if (!turn?.act) continue;
      const key = `${record.condition ?? ''}\n${turn.act}`;
      const row = rows.get(key) || { condition: record.condition ?? null, act: turn.act, turns: 0, first_draft: 0, rewritten: 0, stepped_down: 0, unverified: 0, unchecked: 0 };
      row.turns += 1;
      if (turn.vetting == null) row.unchecked += 1;
      else if (turn.vetting !== 'passed') row.unverified += 1;
      else if (turn.stepped_down) row.stepped_down += 1;
      else if ((turn.problems || []).length || (turn.code_checks || []).length) row.rewritten += 1;
      else row.first_draft += 1;
      rows.set(key, row);
    }
  }
  return [...rows.values()].map((row) => ({ ...row, as_decided: share(row.first_draft + row.rewritten, row.turns - row.unchecked) }))
    .sort((x, y) => String(x.condition ?? '').localeCompare(String(y.condition ?? '')) || x.act.localeCompare(y.act));
}

/**
 * Each learner's score before and after, from records marked with a role: [{ learner, condition, pre, post, gain,
 * normalized }]. A record with role 'pre' or 'post' holds graded answers (questions.answer events, or graded turns); the
 * score is the share right. normalized is the gain as a share of what was left to gain (Hake, 1998), null from a full
 * score before. Learners with only one of the two are left out. It says what the scores were, never why they moved.
 */
export function prePost(records = []) {
  const byLearner = new Map();
  for (const record of Array.isArray(records) ? records : [records]) {
    if (!record?.user || !['pre', 'post'].includes(record.role)) continue;
    const graded = [
      ...(record.events || []).filter((event) => event?.type === 'questions.answer' && typeof event.data?.correct === 'boolean').map((event) => event.data.correct),
      ...(record.turns || []).flatMap((turn) => [].concat(turn?.assessment ?? []).filter((item) => typeof item?.correct === 'boolean').map((item) => item.correct))
    ];
    if (!graded.length) continue;
    const learner = byLearner.get(record.user) || { learner: record.user, condition: record.condition ?? null, pre: null, post: null };
    const seen = learner[`${record.role}_n`] || { right: 0, of: 0 };
    learner[`${record.role}_n`] = { right: seen.right + graded.filter(Boolean).length, of: seen.of + graded.length };
    if (record.condition) learner.condition = record.condition;
    byLearner.set(record.user, learner);
  }
  const round = (value) => Math.round(value * 1000) / 1000;
  return [...byLearner.values()].filter((learner) => learner.pre_n && learner.post_n).map(({ pre_n: before, post_n: after, ...learner }) => {
    const pre = before.right / before.of;
    const post = after.right / after.of;
    return { ...learner, pre: round(pre), post: round(post), gain: round(post - pre), normalized: pre < 1 ? round((post - pre) / (1 - pre)) : null };
  });
}

/**
 * One row for each graded first answer, in the shape knowledge-tracing tools read: order_id, user_id, skill_name and correct
 * are pyBKT's own column names, and the rest follow ASSISTments' public data, whose columns are what made it so widely
 * reused. correct is 1 only for a first answer with no hint or worked example before it, the way ASSISTments and DataShop
 * score a first attempt; aided says when help came first. opportunity counts a learner's answers at a skill from 1. A problem
 * that practises several skills gives a row for each. records: learning-events records; rows come out in time order.
 */
export function attemptRows(records = []) {
  const graded = (Array.isArray(records) ? records : [records]).flatMap((record) => (Array.isArray(record?.turns) ? record.turns : []).flatMap((turn) => [].concat(turn?.assessment ?? [])
    .filter((item) => item?.skill && typeof item.correct === 'boolean')
    .map((item) => ({ record, turn, item }))))
    .sort((a, b) => String(a.turn.started_at ?? '').localeCompare(String(b.turn.started_at ?? '')));
  const seen = new Map();
  return graded.map(({ record, turn, item }, index) => {
    const key = `${record.user ?? ''}\n${item.skill}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return {
      order_id: index + 1,
      user_id: record.user ?? '',
      skill_name: item.skill,
      correct: item.correct ? 1 : 0,
      problem_id: item.item ?? turn.item ?? '',
      opportunity: seen.get(key),
      aided: item.aided === true ? 1 : 0,
      hint_count: (turn.basis?.hints ?? 0) + (turn.basis?.examples ?? 0),
      attempt_count: (turn.basis?.tries ?? 0) + 1,
      sequence_id: record.activity ?? '',
      student_class_id: record.learner_group ?? '',
      condition: record.condition ?? '',
      tutor_mode: record.role === 'pre' || record.role === 'post' ? 'test' : 'tutor',
      start_time: turn.started_at ?? ''
    };
  });
}

/**
 * The graded answers as pyKT reads them (its data.txt): six lines for each learner, their id and how many answers, then the
 * problems, the skills, the responses, the times in milliseconds and the time taken, each joined by commas, with NA where
 * nothing is known. With it the deep and the classic models in pyKT's benchmark train on these records as they do on
 * ASSISTments'. Skills and problems go as their own names.
 */
export function toPyKT(records = []) {
  const byLearner = new Map();
  for (const row of attemptRows(records)) {
    if (!row.user_id) continue;
    if (!byLearner.has(row.user_id)) byLearner.set(row.user_id, []);
    byLearner.get(row.user_id).push(row);
  }
  const clean = (value) => String(value ?? '').replace(/[,\s]+/g, '_') || 'NA';
  return [...byLearner].map(([user, rows]) => [
    `${clean(user)},${rows.length}`,
    rows.map((row) => clean(row.problem_id)).join(','),
    rows.map((row) => clean(row.skill_name)).join(','),
    rows.map((row) => row.correct).join(','),
    rows.map((row) => { const at = Date.parse(row.start_time); return Number.isFinite(at) ? at : 'NA'; }).join(','),
    'NA'
  ].join('\n')).join('\n') + (byLearner.size ? '\n' : '');
}

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * Records made ready to leave the place that holds them: every learner's ID replaced by one that can't be traced back
 * without the key, the same for the same learner across records; every time moved by an amount that is the learner's own, so
 * the gaps within their work are as they were and the dates are not; and no words of theirs or the AI's. consentedOnly leaves
 * out a record whose learner didn't agree to research use (consent: true). key: a secret of at least 16 characters, kept by
 * whoever releases, and never released with the data. Group names are kept: suppress a group of fewer than about ten learners
 * before a public release, and check free-text fields of your own. It follows what released datasets did (Eedi re-keyed every
 * ID; EdNet shifted times), and it is a step toward a release, which still needs the consent and the review of whoever
 * answers for the learners.
 */
export async function forRelease(records = [], { key, consentedOnly = true } = {}) {
  if (typeof key !== 'string' || key.length < 16) throw Object.assign(new Error('Releasing records takes a secret key of at least 16 characters, kept apart from the data.'), { code: 'key_required' });
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = async (text) => hex(await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(text)));
  const names = new Map();
  const shifts = new Map();
  const out = [];
  for (const record of Array.isArray(records) ? records : [records]) {
    if (!record?.user || (consentedOnly && record.consent !== true)) continue;
    if (!names.has(record.user)) {
      const made = await mac(`learner\n${record.user}`);
      names.set(record.user, `R-${made.slice(0, 16)}`);
      // Up to about a year earlier, in whole days, so the time of day and every gap stay as they were.
      shifts.set(record.user, (Number.parseInt(made.slice(16, 22), 16) % 365 + 1) * 86400000);
    }
    const moved = (iso) => { const at = Date.parse(iso ?? ''); return Number.isFinite(at) ? new Date(at - shifts.get(record.user)).toISOString() : iso; };
    const rest = Object.fromEntries(Object.entries(record).filter(([name]) => !['message', 'reply'].includes(name)));
    out.push({
      ...rest,
      user: names.get(record.user),
      events: (record.events || []).map(({ data, ...event }) => ({ ...event, ...(event.at ? { at: moved(event.at) } : {}), ...(data ? { data: Object.fromEntries(Object.entries(data).filter(([name]) => !['prompt', 'response', 'text', 'note'].includes(name))) } : {}) })),
      turns: (record.turns || []).map((kept) => { const turn = Object.fromEntries(Object.entries(kept).filter(([name]) => !['message', 'reply'].includes(name))); return { ...turn, ...(turn.started_at ? { started_at: moved(turn.started_at) } : {}) }; })
    });
  }
  return out;
}

// The analyses read learning-events records, or attempts already in rows (attemptRows' own, or attemptsFrom's from another table).
const attemptsOf = (input) => (Array.isArray(input) && input.length && input[0] && 'skill_name' in input[0] && !('turns' in input[0]) ? input : attemptRows(input));

/** First values, to revisit with teachers: how many first answers before a problem is worth a look, and what "most miss it" and "do well elsewhere" mean. */
export const ITEM_LOOK = { answers: 5, right: 0.3, elsewhere: 0.6 };

/**
 * Each problem as its first answers show it, the way a test's items are read: how many answered, the share right at the
 * first try with no help (its difficulty), how those who got it right do on the other problems against those who got it
 * wrong (whether it tells learners apart), and what the wrong answers most often showed. look is set when most miss a
 * problem that the same learners' other answers say they should manage: its key may be wrong or its wording unclear, which
 * is worth a teacher's minute before anything is concluded about the learners. Rows are in the order problems were first met.
 */
export function itemAnalysis(records = []) {
  const rows = attemptsOf(records);
  const byLearner = new Map();
  for (const row of rows) { if (!byLearner.has(row.user_id)) byLearner.set(row.user_id, []); byLearner.get(row.user_id).push(row); }
  // A learner's share right on every problem but this one.
  const elsewhere = (user, problem) => { const others = (byLearner.get(user) || []).filter((row) => row.problem_id !== problem); return others.length ? others.filter((row) => row.correct).length / others.length : null; };
  const mean = (values) => (values.length ? Math.round((1000 * values.reduce((sum, value) => sum + value, 0)) / values.length) / 1000 : null);
  const shown = new Map();
  for (const record of Array.isArray(records) ? records : [records]) for (const turn of record?.turns || []) if (turn?.diagnosis && turn.item) { const key = `${turn.item}\n${turn.diagnosis}`; shown.set(key, (shown.get(key) ?? 0) + 1); }
  const items = new Map();
  for (const row of rows) { if (!row.problem_id) continue; if (!items.has(row.problem_id)) items.set(row.problem_id, []); items.get(row.problem_id).push(row); }
  return [...items].map(([problem, answers]) => {
    // One first answer a learner, whatever skills the problem names.
    const first = [...new Map(answers.map((row) => [row.user_id, row])).values()];
    const right = first.filter((row) => row.correct);
    const wrong = first.filter((row) => !row.correct);
    const of = (group) => mean(group.map((row) => elsewhere(row.user_id, problem)).filter((value) => value != null));
    const commonest = [...shown].filter(([key]) => key.startsWith(`${problem}\n`)).sort((a, b) => b[1] - a[1])[0];
    const share = first.length ? Math.round((1000 * right.length) / first.length) / 1000 : null;
    return {
      problem_id: problem, skills: [...new Set(answers.map((row) => row.skill_name))].join(' '), answers: first.length, right: right.length, share_right: share,
      aided: first.filter((row) => row.aided).length, right_elsewhere_of_right: of(right), right_elsewhere_of_wrong: of(wrong),
      commonest_diagnosis: commonest ? commonest[0].split('\n')[1] : null, commonest_count: commonest ? commonest[1] : 0,
      look: first.length >= ITEM_LOOK.answers && share <= ITEM_LOOK.right && (of(wrong) ?? 0) >= ITEM_LOOK.elsewhere
    };
  });
}

/**
 * A learning curve for each skill: at a learner's first, second, third answer at it, how many learners answered and the
 * share who got it wrong. Where practice is working the share falls as the count rises; a curve that stays flat says the
 * skill as named may be several skills, or that the practice isn't helping (Koedinger, Corbett & Perfetti, 2012, and the
 * analyses DataShop runs on the same columns). most: how many opportunities to follow.
 */
export function learningCurves(records = [], { most = 10 } = {}) {
  const cells = new Map();
  for (const row of attemptsOf(records)) {
    if (row.opportunity > most) continue;
    const key = `${row.skill_name}\n${row.opportunity}`;
    const cell = cells.get(key) || { skill_name: row.skill_name, opportunity: row.opportunity, learners: 0, wrong: 0 };
    cell.learners += 1;
    cell.wrong += row.correct ? 0 : 1;
    cells.set(key, cell);
  }
  return [...cells.values()].map((cell) => ({ ...cell, error_rate: Math.round((1000 * cell.wrong) / cell.learners) / 1000 })).sort((a, b) => a.skill_name.localeCompare(b.skill_name) || a.opportunity - b.opportunity);
}

/** The columns a table of attempts is read by: pyBKT's and ASSISTments' own names, each replaceable for a table that calls it something else. */
export const ATTEMPT_COLUMNS = { order_id: 'order_id', user_id: 'user_id', skill_name: 'skill_name', correct: 'correct', problem_id: 'problem_id', hint_count: 'hint_count' };

/**
 * Someone else's table of learners' answers as the attempts the analyses here read: rows (one object a row, as a CSV's
 * header names them) with a learner, a skill and whether the answer was right. ASSISTments' public data and anything
 * shaped for pyBKT come in as they are; columns names another table's columns. A row counts as right only at correct = 1,
 * as a first attempt is scored there, and a row with no learner, no skill or no mark is left out. Rows are put in order_id
 * order where there is one, and opportunity is counted here.
 */
export function attemptsFrom(rows = [], columns = {}) {
  const at = { ...ATTEMPT_COLUMNS, ...columns };
  const seen = new Map();
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && String(row[at.user_id] ?? '') !== '' && String(row[at.skill_name] ?? '') !== '' && String(row[at.correct] ?? '') !== '' && Number.isFinite(Number(row[at.correct])))
    .map((row, index) => ({ row, order: Number.isFinite(Number(row[at.order_id])) && String(row[at.order_id] ?? '') !== '' ? Number(row[at.order_id]) : index }))
    .sort((a, b) => a.order - b.order)
    .map(({ row }, index) => {
      const key = `${row[at.user_id]}\n${row[at.skill_name]}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      const hints = Number(row[at.hint_count]) || 0;
      return { order_id: index + 1, user_id: String(row[at.user_id]), skill_name: String(row[at.skill_name]), correct: Number(row[at.correct]) === 1 ? 1 : 0, problem_id: String(row[at.problem_id] ?? ''), opportunity: seen.get(key), aided: hints > 0 ? 1 : 0, hint_count: hints };
    });
}
