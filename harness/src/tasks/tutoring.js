// A reply to a learner: what this moment needs from what the teacher set and the open resources (brief.js).
import { turnBrief } from '../brief.js';
import { taskItem } from '../task.js';
import { teacherNote, teachingContext } from '../utils/teaching.js';

export default {
  id: 'tutoring',
  label: 'A reply to a learner',
  summary: 'Reads the moment and gives the model the teacher\'s goal and limit, the teaching move for it, and only what this message calls for.',
  async build({ teaching = null, message = '', history = [], section = null, picker = null, extra = [], whole = false, question = '', answer = '', item = null, state = null, tries = null, reached = null, event = null, now = null }) {
    if (whole || teaching?.turn_brief === false) {
      const taught = teachingContext(teaching, section);
      return { instructions: taught ? teacherNote(taught.text) : null };
    }
    // The problem the learner is on (task.js): its id alone, or with its question, key, steps, hints, common wrong answers and skills.
    const about = taskItem(item) ?? { id: null, skills: [] };
    const skills = about.skills;
    const brief = await turnBrief(teaching, { message, history, section, picker, extra, event, question, answer, item, state, tries, reached, now });
    if (!brief) return {};
    const pick = (items) => items.map(({ id, description, from }) => ({ id, description, ...(from ? { from } : {}) }));
    return {
      instructions: teacherNote(brief.text),
      moment: brief.moment,
      move: brief.move,
      by: brief.by,
      tries: brief.tries,
      flag: brief.flag,
      // What code decided or worked out, where it could (policy.js, diagnose.js).
      ...(brief.act ? { act: brief.act } : {}),
      ...(brief.reached !== undefined ? { reached: brief.reached } : {}),
      ...(brief.diagnosis ? { diagnosis: brief.diagnosis } : {}),
      // What the turn rests on and what it was, for the record and for the state the next turn is decided from (state.js).
      ...(about.id != null ? { item: String(about.id) } : {}),
      ...(skills.length ? { skills } : {}),
      ...(brief.was ? { was: brief.was } : {}),
      ...(brief.verdict ? { verdict: brief.verdict } : {}),
      ...(brief.basis ? { basis: brief.basis } : {}),
      ...(brief.step ? { step: brief.step } : {}),
      ...(brief.considered ? { considered: brief.considered } : {}),
      ...(brief.verdict_by ? { verdict_by: brief.verdict_by } : {}),
      ...(brief.forward ? { forward: brief.forward } : {}),
      chosen: { misconceptions: pick(brief.misconceptions), components: pick(brief.components), prior: pick(brief.prior), guidance: brief.guidance.map(({ text, component, source }) => ({ text, ...(component ? { component } : {}), ...(source ? { source } : {}) })) },
      usage: brief.usage,
      ...(brief.picker_error ? { picker_error: brief.picker_error } : {})
    };
  }
};
