/**
 * Estimates of what a learner knows of a skill, by methods tutoring research has used and compared for decades, from the
 * evidence the records already hold: a first answer at a problem, right only with no help before it (state.js,
 * harness.js record). Counting three such answers in a row stays the rule a turn is decided by, because it is as good a
 * mastery rule as the models and anyone can check it (Kelly et al., 2015; Pelánek & Řihák, 2017). These are for a host or
 * a study that wants a probability as well:
 *
 *   Bayesian Knowledge Tracing (Corbett & Anderson, 1995): the chance the skill is known, updated after each answer.
 *   Elo (Pelánek, 2016): a rating for the learner's skill and for each problem's difficulty, from the same answers.
 *
 * Nothing is fitted here. BKT starts from the placeholder parameters OATutor ships and is meant to take fitted ones
 * (pyBKT fits them from the attempts export, research.js); what a logistic model such as PFA needs is kept as counts,
 * since no default coefficients are published for it (Pavlik, Cen & Koedinger, 2009; Gervet et al., 2020). Deep models
 * need about a million interactions to pull ahead (Gervet et al., 2020), so they are left to tools that train them.
 * No Node built-ins.
 */

/** OATutor's shipped defaults for every skill, placeholders until a fit replaces them. forget: 0, as in classic BKT. */
export const BKT_DEFAULTS = Object.freeze({ prior: 0.1, learn: 0.1, guess: 0.1, slip: 0.1, forget: 0 });
/** The chance known at which a skill counts as mastered (Corbett & Anderson, 1995; OATutor and the Cognitive Tutors use it). */
export const BKT_MASTERY = 0.95;
/** Guess and slip are kept below these, so a fit can't make "knows it" mean "usually gets it wrong" (Baker, Corbett & Aleven, 2008). */
export const BKT_CAPS = Object.freeze({ guess: 0.3, slip: 0.1 });
/** The step size earlier student models used with Elo (Pelánek, 2016, after Antal, 2013, and Wauters et al., 2012). */
export const ELO_K = 0.4;

const unit = (value, otherwise) => (Number.isFinite(value) && value >= 0 && value <= 1 ? value : otherwise);

/** BKT parameters as used: each within 0 to 1, guess and slip within their caps, a missing one from the defaults. */
export function bktParams(given = {}) {
  return {
    prior: unit(given?.prior, BKT_DEFAULTS.prior),
    learn: unit(given?.learn, BKT_DEFAULTS.learn),
    guess: Math.min(BKT_CAPS.guess, unit(given?.guess, BKT_DEFAULTS.guess)),
    slip: Math.min(BKT_CAPS.slip, unit(given?.slip, BKT_DEFAULTS.slip)),
    forget: unit(given?.forget, BKT_DEFAULTS.forget)
  };
}

/** The chance the skill is known after one more answer: the posterior given the answer, then the chance of learning (or forgetting) on the way to the next. */
export function bktUpdate(known, correct, params = BKT_DEFAULTS) {
  const { learn, guess, slip, forget } = bktParams(params);
  const p = unit(known, bktParams(params).prior);
  const seen = correct ? (p * (1 - slip)) / (p * (1 - slip) + (1 - p) * guess) : (p * slip) / (p * slip + (1 - p) * (1 - guess));
  return seen * (1 - forget) + (1 - seen) * learn;
}

/** The chance of a right answer next, from the chance the skill is known. */
export const bktPredict = (known, params = BKT_DEFAULTS) => { const { guess, slip } = bktParams(params); return known * (1 - slip) + (1 - known) * guess; };

/** The chance of a right answer for a learner of this skill on a problem of this difficulty, as Elo and the Rasch model have it. */
export const eloExpected = (skill = 0, difficulty = 0) => 1 / (1 + Math.exp(-(skill - difficulty)));

/** One answer's update to a learner's skill and a problem's difficulty: each moves by k times how far the answer was from expected. */
export function eloUpdate({ skill = 0, difficulty = 0 } = {}, correct, k = ELO_K) {
  const expected = eloExpected(skill, difficulty);
  const moved = k * ((correct ? 1 : 0) - expected);
  return { skill: skill + moved, difficulty: difficulty - moved, expected };
}

/**
 * Every skill's estimates for one learner, and every problem's difficulty as their answers alone suggest it. attempts: graded
 * first answers in time order, each { skill, correct, item? }, as attemptRows gives them (research.js) or a record's
 * assessment. params: BKT parameters, the same for every skill ({ prior, learn, guess, slip }) or by skill ({ [skill]: … }).
 * Returns { skills: { [skill]: { attempts, successes, failures, bkt, bkt_mastered, elo } }, items: { [item]: { difficulty, answers } } }:
 * successes and failures are what a logistic model (PFA) is fitted on. An item's difficulty from one learner says little;
 * give every learner's attempts in time order for a difficulty worth reading.
 */
export function estimate(attempts = [], { params = null } = {}) {
  const skills = {};
  const items = {};
  const forSkill = (skill) => bktParams(params && typeof params[skill] === 'object' ? params[skill] : params || {});
  // An attempt is { user, skill, correct, item }, or a row of the attempts table (user_id, skill_name, correct as 1 or 0, problem_id).
  const read = (row) => (row && row.skill == null && row.skill_name != null ? { user: row.user_id, skill: row.skill_name, correct: row.correct === 1 ? true : row.correct === 0 ? false : null, item: row.problem_id || null } : row);
  for (const attempt of (Array.isArray(attempts) ? attempts : []).map(read)) {
    if (!attempt?.skill || typeof attempt.correct !== 'boolean') continue;
    const who = attempt.user ?? '';
    const key = `${who}\n${attempt.skill}`;
    const own = forSkill(attempt.skill);
    const was = skills[key] || { user: who, skill: attempt.skill, attempts: 0, successes: 0, failures: 0, bkt: own.prior, elo: 0 };
    const item = attempt.item == null ? null : String(attempt.item);
    const hard = item ? items[item] || { difficulty: 0, answers: 0 } : null;
    const moved = eloUpdate({ skill: was.elo, difficulty: hard?.difficulty ?? 0 }, attempt.correct);
    skills[key] = { ...was, attempts: was.attempts + 1, successes: was.successes + (attempt.correct ? 1 : 0), failures: was.failures + (attempt.correct ? 0 : 1), bkt: bktUpdate(was.bkt, attempt.correct, own), elo: moved.skill };
    if (item) items[item] = { difficulty: moved.difficulty, answers: hard.answers + 1 };
  }
  const round = (value) => Math.round(value * 1000) / 1000;
  const out = {};
  for (const entry of Object.values(skills)) {
    const { user, skill, ...rest } = entry;
    const shaped = { ...rest, bkt: round(rest.bkt), bkt_mastered: rest.bkt >= BKT_MASTERY, elo: round(rest.elo) };
    if (user) (out[user] ||= {})[skill] = shaped;
    else out[skill] = shaped;
  }
  return { skills: out, items: Object.fromEntries(Object.entries(items).map(([id, value]) => [id, { difficulty: round(value.difficulty), answers: value.answers }])) };
}
