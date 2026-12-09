// OATutor's problems as items the harness reads and a question set the Engine serves: each step of a problem with its
// answer, the hints its authors wrote, the sub-questions they scaffold it with, and the skills it practises. One lesson
// at a time: the whole library is 100 MB, most of it figures.
import { caseLimit } from './cases.js';

const COMMIT = '08f78290f61aac08b008d8b3d9445b1d8ae3f188';
const RAW = `https://raw.githubusercontent.com/CAHLR/OATutor-Content/${COMMIT}`;
const fail = (message) => Object.assign(new Error(message), { code: 'invalid_resource_option', status: 400 });
const nameOf = (lesson) => `${lesson.name} ${lesson.topics || ''}`.replace(/\s+/g, ' ').trim();
// Whole words first, so "1.1" finds Lesson 1.1 and not Lesson 11.1; then any part of the name.
function matching(list, name, words) {
  const said = String(words ?? '').trim().toLowerCase();
  if (!said) return list;
  const whole = list.filter((entry) => ` ${name(entry).toLowerCase()} `.includes(` ${said} `));
  return whole.length ? whole : list.filter((entry) => name(entry).toLowerCase().includes(said));
}

// OATutor writes mathematics as LaTeX between $$. Pages here show text, so the commonest commands become plain
// characters and the rest stays as written.
const SYMBOLS = { times: '×', cdot: '·', leq: '≤', geq: '≥', neq: '≠', pm: '±', pi: 'π', theta: 'θ', infty: '∞', alpha: 'α', beta: 'β', sigma: 'σ', omega: 'ω', to: '→', cup: '∪' };
const N_COMMANDS = ['nabla', 'ne', 'neg', 'neq', 'newline', 'ngeq', 'ni', 'nleq', 'nmid', 'nolimits', 'nonumber', 'not', 'notin', 'nu'];
const part = (text) => (/^-?[\w.]+$/.test(text) ? text : `(${text})`);
// Twice, so a fraction of fractions comes out too.
const fractions = (text) => text.replace(/\\[td]?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, top, bottom) => `${part(top)}/${part(bottom)}`);
export const plain = (value) => String(value ?? '')
  .replace(/\$\$/g, '')
  .replace(/^.*$/s, (text) => fractions(fractions(text)))
  .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)')
  .replace(/\\(?:text|texttt|operatorname)\{([^{}]*)\}/g, '$1')
  .replace(/\\(?:left|right)(?![a-z])/g, '')
  .replace(/\*\*\\circ/g, '°')
  // A line break is written \n in these files, so "\nWhat" is a break and "\nabla" a command.
  .replace(/\\([A-Za-z]+)/g, (all, name) => SYMBOLS[name] ?? (name[0] === 'n' && !N_COMMANDS.includes(name) ? ` ${name.slice(1)}` : all))
  .replace(/\\n(?![a-z])|\\[,;! ]/g, ' ')
  .replace(/\*\*/g, '^').replace(/\s+/g, ' ').trim();

// One step of an OATutor problem as an item: a question, its key, and what its authors wrote to help with it.
function itemOf(problem, step) {
  const answer = plain(step.stepAnswer?.[0]);
  return {
    id: step.id,
    question: [...new Set([problem.title, problem.body, step.stepTitle, step.stepBody].map(plain).filter(Boolean))].join('\n'),
    answer,
    ...(step.problemType === 'MultipleChoice' ? { choices: (step.choices || []).map(plain) } : {}),
    skills: step.skills || [],
    hints: step.pathway.filter((help) => help.type === 'hint').map((help) => [plain(help.title), plain(help.text)].filter(Boolean).join(': ')).filter(Boolean),
    // A scaffold is a smaller question with a key of its own: a step of the way there, and what it gives.
    steps: step.pathway.filter((help) => help.type === 'scaffold' && plain(help.text)).map((help) => {
      const gives = plain(help.hintAnswer?.[0]);
      return { does: plain(help.text), ...(gives && gives.length <= 120 ? { gives } : {}) };
    }),
    from: { problem: problem.id, course: problem.courseName, lesson: problem.lesson, url: problem.oer || null, license: problem.license }
  };
}

// The same item as a question in a course package (schemas/course-package.schema.json), for the Engine's Library.
function questionOf(item) {
  const at = item.choices ? item.choices.indexOf(item.answer) : -1;
  const kind = at >= 0 && at < 12 && item.choices.length >= 2
    ? { type: 'single', prompt: item.question, choices: item.choices.slice(0, 12), answer: { choice: 'abcdefghijkl'[at] } }
    // Only a number or a fraction is marked by comparing: an expression has many right forms, so it is kept as a model answer.
    : /^-?[\d.,]+(?:\/\d+)?%?$/.test(item.answer) ? { type: 'fill', prompt: item.question, answer: { accept: [item.answer] } } : { type: 'short', prompt: item.question, answer: { model: item.answer } };
  // The skill as a learner and a teacher read it on a page; the item keeps OATutor's own id for it.
  return { id: item.id, ...kind, ...(item.skills[0] ? { skill: item.skills[0].replace(/_/g, ' ') } : {}), ...(item.hints.length ? { hints: item.hints.slice(0, 5) } : {}), ...(item.steps.length ? { steps: item.steps.slice(0, 8) } : {}) };
}

export default {
  id: 'oatutor',
  version: 1,
  as: ['items'],
  license: { spdx: ['CC-BY-4.0'], source: 'https://github.com/CAHLR/OATutor-Content', note: 'Only problems whose own file names CC BY 4.0 are kept; about a quarter name another source or none and are left out.' },
  fetchOptions: { subject: null, unit: null, limit: null },
  async fetch(get, { subject, unit, limit }) {
    const most = caseLimit(limit, 10, 40);
    const plans = JSON.parse(await get.text(`${RAW}/coursePlans.json`));
    const courses = matching(plans, (course) => course.courseName, subject);
    if (!subject || courses.length !== 1) throw fail(`Say which course with --subject "<words from its name>". ${subject && !courses.length ? `None has "${subject}". ` : ''}${(courses.length ? courses : plans).map((course) => course.courseName).join('; ')}.`);
    const [course] = courses;
    const lessons = matching(course.lessons, nameOf, unit);
    if (!unit || lessons.length !== 1) throw fail(`Say which lesson of ${course.courseName} with --unit "<words from its name>". ${unit && !lessons.length ? `None has "${unit}". ` : ''}${(lessons.length ? lessons : course.lessons).map(nameOf).join('; ')}.`);
    const [lesson] = lessons;
    // Which steps practise the lesson's skills says where to look; each problem's own file says whether it is this lesson's.
    const model = JSON.parse(await get.text(`${RAW}/skillModel.json`));
    const wanted = new Set(Object.keys(lesson.learningObjectives || {}));
    const stepsOf = new Map();
    for (const step of Object.keys(model)) { const id = step.slice(0, -1); if (!stepsOf.has(id)) stepsOf.set(id, []); stepsOf.get(id).push(step); }
    const candidates = [...stepsOf].filter(([, steps]) => steps.some((step) => model[step].some((skill) => wanted.has(skill)))).map(([id]) => id);
    const problems = [];
    let left_out = 0;
    for (const id of candidates.slice(0, most * 8)) {
      if (problems.length >= most) break;
      const problem = JSON.parse(await get.text(`${RAW}/content-pool/${id}/${id}.json`));
      if (problem.lessonId !== lesson.id) continue;
      // A problem with a figure can't be asked without it, and one that doesn't name CC BY 4.0 isn't ours to pass on.
      if (!/creativecommons\.org\/licenses\/by\/4\.0/.test(problem.license || '') || /##/.test(problem.body || '')) { left_out += 1; continue; }
      const steps = await Promise.all(stepsOf.get(id).map(async (step) => ({
        ...JSON.parse(await get.text(`${RAW}/content-pool/${id}/steps/${step}/${step}.json`)),
        skills: model[step],
        pathway: JSON.parse(await get.text(`${RAW}/content-pool/${id}/steps/${step}/tutoring/${step}DefaultPathway.json`))
      })));
      problems.push({ ...problem, steps: steps.filter((step) => !/##/.test(`${step.stepTitle}${step.stepBody}`)) });
    }
    if (!problems.length) throw fail(`${nameOf(lesson)} has no problem under CC BY 4.0 that can be asked without a figure${left_out ? ` (${left_out} left out)` : ''}. Try another lesson.`);
    get.save('lesson.json', JSON.stringify({ commit: COMMIT, course: course.courseName, lesson: nameOf(lesson), left_out, problems }));
  },
  use({ read }) {
    const { course, lesson, left_out, problems } = JSON.parse(read('lesson.json'));
    const items = problems.flatMap((problem) => problem.steps.map((step) => itemOf(problem, step))).filter((item) => item.question && item.answer);
    return {
      course, lesson, left_out, items,
      question_set: { ref: 'oatutor', title: `${lesson} (OATutor)`.slice(0, 120), description: `${course}. Problems, hints and steps from OATutor's content library, CC BY 4.0.`, items: items.map(questionOf) }
    };
  }
};
