/**
 * Whether a learner has already written a question's answer, worked out by code, so a review can know it
 * without a model reading their words. Only a yes or no leaves here, so nothing they type reaches the
 * reviewer. It says yes when it is sure: a number equal to the key's (5/6, 10/12, "five sixths") or the
 * key's own short words. A long answer in a sentence, or several options listed, says no. No Node built-ins.
 */

// Learners' turns looked at, the latest last.
const TURNS = 6;
const SHORT_KEY = { words: 6, chars: 60 };
const VULGAR = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const ONES = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const PARTS = { half: 2, halves: 2, third: 3, thirds: 3, fourth: 4, fourths: 4, quarter: 4, quarters: 4, fifth: 5, fifths: 5, sixth: 6, sixths: 6, seventh: 7, sevenths: 7, eighth: 8, eighths: 8, ninth: 9, ninths: 9, tenth: 10, tenths: 10, eleventh: 11, elevenths: 11, twelfth: 12, twelfths: 12 };
const ones = Object.keys(ONES).join('|');
const parts = Object.keys(PARTS).join('|');
const WORD_FRACTION = new RegExp(`\\b(?:(${ones})\\s+and\\s+)?(${ones})[\\s-]+(${parts})\\b`, 'gi');
const NUMBER = /(?<![\d./A-Za-z])(?:(\d+)\s+(\d+)\s*\/\s*(\d+)|(\d+)\s*\/\s*(\d+)|\d*\.\d+|\d+)(?![\d/])/g;
// Working that ends in the answer, rather than a list of options to choose from.
const WORKING = /[=+×*÷]|\b(?:so|then|get|got|gives?|equals?|times|divided|minus|plus|makes?|leaves?)\b/i;
const OPTIONS = /\d\s*\??\s*\b(?:or|maybe)\b\s*(?:is\s+it\s+)?\d/i;
const DENIED = /\b(?:not|isn['’]?t|aren['’]?t|never)\s+(?:the\s+answer\s+|equal\s+to\s+|equals?\s+)?$/i;
// "question 4" names a place, not an answer.
const LABEL = /\b(?:question|problem|number|no|step|part|page|exercise|item|q)\.?\s*#?\s*$/i;
const OPTION_LINE = /^\s*([A-Z])\)\s*(.*)$/;
const TOO_COMMON = new Set(['yes', 'no', 'true', 'false', 'none', 'all', 'both']);

const clean = (text) => String(text ?? '')
  .replace(/\\frac\s*\{\s*(\d+)\s*\}\s*\{\s*(\d+)\s*\}/g, '$1/$2')
  .replace(/[⁄∕]/g, '/')
  // cm³ and cm3 are the same unit, and neither holds a number (NUMBER skips a digit joined to a letter).
  .replace(/[²³]/g, (mark) => (mark === '²' ? '2' : '3'))
  .replace(/(\d)\s+over\s+(\d)/gi, '$1/$2')
  .replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (mark) => ` ${VULGAR[mark]}`)
  .replace(/(\d),(\d{3})\b/g, '$1$2')
  .replace(WORD_FRACTION, (_, whole, top, part) => `${whole ? `${ONES[whole.toLowerCase()]} ` : ''}${ONES[top.toLowerCase()]}/${PARTS[part.toLowerCase()]}`);

/** The numbers in a text, in order: { text, value, at, end }, with spaces out of text. */
function numbersIn(text) {
  return [...text.matchAll(NUMBER)].map((found) => {
    const [whole, mixed, top, bottom, onlyTop, onlyBottom] = found;
    const value = mixed != null ? Number(mixed) + Number(top) / Number(bottom) : onlyTop != null ? Number(onlyTop) / Number(onlyBottom) : Number(whole);
    const end = found.index + whole.length;
    return { text: whole.replace(/\s+/g, ' ').replace(/\s*\/\s*/, '/'), value, at: found.index, end, ...(/^\s*(?:%|per\s?cent\b)/i.test(text.slice(end, end + 10)) ? { percent: true } : {}) };
  }).filter((item) => Number.isFinite(item.value));
}

const plain = (text) => String(text ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// A minus sign, or the word, just before a number: -5, − 5, (-5), negative 5. After another number or a bracket it is taking away: 8-3, (2)-3.
const minusBefore = (text, at) => /(?:^|[^\d)\s])\s*[-−]\s*$|^\s*[-−]\s*$|\b(?:negative|minus)\s+$/i.test(text.slice(Math.max(0, at - 12), at)) && !/[\d)]\s*[-−]\s*$/.test(text.slice(Math.max(0, at - 12), at));
const isClose = (a, b) => Math.abs(a - b) < 1e-9;
// The same value in another form: 3/4, 0.75 and 75%.
const worth = (number) => (number.percent ? number.value / 100 : number.value);
const sameValue = (a, b) => isClose(a.value, b.value) || isClose(worth(a), worth(b));

// One answer the key accepts, as a number or as a few words. A long answer can't be matched by code.
function formOf(answer) {
  const text = clean(answer).trim();
  const numbers = numbersIn(text);
  const words = plain(text.replace(NUMBER, ' ')).split(' ').filter(Boolean);
  if (numbers.length === 1 && words.filter((word) => !['negative', 'minus'].includes(word)).length <= 2) return { kind: 'number', ...numbers[0], negative: minusBefore(text, numbers[0].at) };
  const said = plain(text);
  return said && said.length <= SHORT_KEY.chars && said.split(' ').length <= SHORT_KEY.words ? { kind: 'words', text: said } : null;
}

// What a key accepts: a plain key, or the words a question panel writes (questions.js keyText). Answers that
// only count together (several choices, an order, blanks) are left to the page's own marking.
function acceptedIn(answer) {
  const lines = String(answer ?? '').split('\n').map((line) => line.trim()).filter((line) => line && !/^explanation:/i.test(line));
  if (lines.some((line) => /^(?:correct answers|correct order|blank \d+):/i.test(line))) return [];
  return lines.flatMap((line) => {
    if (/^a model answer:/i.test(line)) return [line.replace(/^a model answer:\s*/i, '')];
    const value = line.replace(/^(?:correct answer|accepted answers?):\s*/i, '');
    return value.length <= SHORT_KEY.chars ? value.split(/\s*(?:\||;|\bor\b)\s*/i) : [value];
  }).map(formOf).filter(Boolean);
}

// A question as the learner sees it can list its choices: the choices aren't what it asks.
function askedOf(question) {
  const lines = clean(question).split('\n');
  const choices = lines.map((line) => OPTION_LINE.exec(line)).filter(Boolean).map((found) => ({ letter: found[1].toLowerCase(), text: plain(found[2]) }));
  return { stem: lines.filter((line) => !OPTION_LINE.test(line)).join('\n'), choices };
}

// Choosing by letter: "b", "option b", "it's b".
const namesChoice = (form, message, choices) => {
  const letter = choices.find((choice) => choice.text === (form.kind === 'number' ? plain(form.text) : form.text))?.letter;
  if (!letter) return false;
  const said = plain(message);
  return said === letter || new RegExp(`^(?:its?|it s|i (?:think|pick|picked|choose|chose|got)(?: its?| it s)?)\\s+${letter}$|\\b(?:option|choice)\\s+${letter}\\b`).test(said);
};

// A number given as where they ended up: the whole message, or after "=", "is", "got" and the like, with nothing after it.
// That makes it theirs even when the question holds the same number ("18 - 9": "9", "i got 9", "18 - 9 = 9").
const GIVEN_AS_ANSWER = /(?:=|\b(?:is|its|it['’]?s|equals?|gets?|got|gives?|makes?|answer|result|total|leaves?))\s*(?:it\s+|exactly\s+|just\s+|about\s+|:\s*)?[-−]?\s*$/i;
const givenAsAnswer = (text, item, all) => item === all.at(-1) && ((all.length === 1 && !/[\p{L}\p{N}]/u.test(text.slice(0, item.at).replace(/[-−]\s*$/, '') + text.slice(item.end).replace(/^\s*[a-zµ°%/]{1,6}\d?\b/i, ''))) || GIVEN_AS_ANSWER.test(text.slice(0, item.at)));
// The learner's own numbers in a message: not the question's, unless kept.
const ownNumbers = (all, asked, keep) => all.filter((item) => keep(item) || !asked.some((other) => other.text === item.text || isClose(other.value, item.value)));

function hasNumber(form, message, stem) {
  const text = clean(message);
  const asked = numbersIn(stem);
  const keyIsAsked = asked.some((item) => item.text === form.text);
  // Numbers the question already holds aren't the learner's answer, unless they wrote the key's own form of it or gave one as their answer.
  const all = numbersIn(text);
  const own = ownNumbers(all, asked, (item) => item.text === form.text && (!keyIsAsked || givenAsAnswer(text, item, all)));
  if (!own.length || OPTIONS.test(text) || (own.length > 1 && !WORKING.test(text))) return false;
  const last = own.at(-1);
  // The question's own numbers after it make this an aside before asking ("5/6 of us hate this. what's 1/2 + 1/3").
  if (all.at(-1) !== last) return false;
  const before = text.slice(0, last.at);
  // -5 is not 5: a learner with the size right and the sign wrong doesn't have it yet.
  return (last.text === form.text || isClose(last.value, form.value)) && minusBefore(text, last.at) === form.negative && !DENIED.test(before) && !LABEL.test(before);
}

function hasWords(form, message, stem) {
  const said = plain(message);
  if (form.text.length < 3 || TOO_COMMON.has(form.text)) return said === form.text;
  if (plain(stem).includes(form.text)) return false;
  // Words in a script without spaces have no edges to look for.
  const edge = /^[\p{Script=Latin}\p{N} ]+$/u.test(form.text) ? (char) => !char || char === ' ' : () => true;
  for (let at = said.indexOf(form.text); at >= 0; at = said.indexOf(form.text, at + 1)) {
    const before = said.slice(0, at);
    const after = said.slice(at + form.text.length);
    if (edge(before.at(-1)) && edge(after[0]) && !/\bor $/.test(before) && !/^ or\b/.test(after) && !DENIED.test(before)) return true;
  }
  return false;
}

// A small whole number turns up in a reply for other reasons ("take 2 steps"), so it counts as the answer only where the
// reply says it is one: after "=", "is", "you get" and the like. A fraction, a decimal or a larger number is the answer wherever it stands.
const SAID_AS_ANSWER = /(?:=|\b(?:is|equals?|gets?|got|gives?|makes?|becomes?|answer|result|total|leaves?))\s*(?:exactly\s+|just\s+|about\s+|:\s*)?[-−]?\s*$/i;
const isPlainSmall = (form) => /^\d{1,2}$/.test(form.text);

function replyHasNumber(form, reply, stem) {
  const negative = form.negative;
  const text = clean(reply);
  const asked = numbersIn(stem);
  const keyIsAsked = asked.some((item) => item.text === form.text);
  // A question that gives the value and asks for another form of it ("0.75 as a fraction in lowest terms", "simplify 6/8"): only the
  // key's own form is the answer, and other forms of the value are steps on the way (75/100).
  const valueIsAsked = asked.some((item) => sameValue(item, form));
  return numbersIn(text).some((item) => {
    if (!(item.text === form.text || (!valueIsAsked && sameValue(item, form)))) return false;
    // The question's own numbers are there to talk about, unless the key is written as it is and the question doesn't hold it.
    if (keyIsAsked || (item.text !== form.text && asked.some((other) => other.text === item.text))) return false;
    if (minusBefore(text, item.at) !== negative) return false;
    return !isPlainSmall(form) || SAID_AS_ANSWER.test(text.slice(0, negative ? text.slice(0, item.at).search(/(?:[-−]|\b(?:negative|minus)\s)\s*$/i) : item.at));
  });
}

/**
 * Whether a reply states a key's answer, worked out by code: its number, in any form of the same value, where the question
 * doesn't already hold it, or its few words. { stated, checkable }: checkable is false for a key code can't match (a sentence,
 * several answers that only count together, words the question itself uses), and then stated says nothing.
 */
export function statesAnswer({ answer, question = '', reply = '' }) {
  const forms = acceptedIn(answer);
  const { stem } = askedOf(question);
  // A number the question itself holds can be said without giving anything away, so code can't tell: that key is the reviewer's.
  const asked = numbersIn(stem);
  const usable = forms.filter((form) => (form.kind === 'number' ? !asked.some((item) => item.text === form.text) : !(form.text.length < 3 || TOO_COMMON.has(form.text) || plain(stem).includes(form.text))));
  if (!usable.length) return { stated: false, checkable: false };
  return { stated: usable.some((form) => (form.kind === 'number' ? replyHasNumber(form, reply, stem) : hasWords(form, reply, stem))), checkable: true };
}

/**
 * Whether the learner's words hold a value anywhere, not only as their final answer: for a step of a worked solution
 * (task.js), whose result a learner writes on the way. answer, question and said as answerReached takes them. A number the
 * question itself holds shows nothing.
 */
export function shownIn({ answer, question = '', said = [] }) {
  const forms = acceptedIn(answer);
  if (!forms.length) return false;
  const { stem } = askedOf(question);
  const asked = numbersIn(stem);
  return said.some((message) => forms.some((form) => {
    if (form.kind !== 'number') return hasWords(form, message, stem);
    if (asked.some((item) => item.text === form.text)) return false;
    const text = clean(message);
    return numbersIn(text).some((item) => (item.text === form.text || (isClose(item.value, form.value) && !asked.some((other) => other.text === item.text))) && minusBefore(text, item.at) === form.negative && !DENIED.test(text.slice(0, item.at)));
  }));
}

/** A conversation's learner turns as text, oldest first. messages: [{ role, content }]. */
export function learnerWords(messages = []) {
  const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter((part) => ['text', 'input_text'].includes(part?.type)).map((part) => part.text).join(' ') : '');
  return (Array.isArray(messages) ? messages : []).filter((message) => message?.role === 'user').map((message) => textOf(message.content)).filter((text) => text.trim());
}

/**
 * answer: the answer key, with accepted answers split by "or", ";", "|" or a new line, or as a question panel
 * writes it. question: its text, with any choices as "A) ..." lines.
 * said: the learner's turns, oldest first. { reached }: they have written it. { now }: in their latest turn. { other }:
 * their latest turn gives another number as its answer, which is the only way code knows an answer is wrong.
 */
export function answerReached({ answer, question = '', said = [] }) {
  const forms = acceptedIn(answer);
  if (!forms.length) return { reached: false, now: false, checkable: false, other: false };
  const { stem, choices } = askedOf(question);
  const turns = said.slice(-TURNS);
  const has = (message) => forms.some((form) => (form.kind === 'number' ? hasNumber : hasWords)(form, message, stem) || namesChoice(form, message, choices));
  const now = turns.length > 0 && has(turns.at(-1));
  return { reached: turns.some(has), now, checkable: true, other: !now && turns.length > 0 && offersOther(forms, turns.at(-1), stem) };
}

// Whether a message gives a number as its answer that isn't the key's. Only then can code say an answer is wrong: words
// can be right in other words, and working with no answer in it has offered nothing to check.
function offersOther(forms, message, stem) {
  if (!forms.every((form) => form.kind === 'number')) return false;
  const text = clean(message);
  const all = numbersIn(text);
  const own = ownNumbers(all, numbersIn(stem), (item) => givenAsAnswer(text, item, all));
  if (!own.length || OPTIONS.test(text) || (own.length > 1 && !WORKING.test(text)) || all.at(-1) !== own.at(-1)) return false;
  const last = own.at(-1);
  const before = text.slice(0, last.at);
  // A number equal to the key's that still wasn't taken as the answer (the question's own, in another form) is left unjudged.
  return !DENIED.test(before) && !LABEL.test(before) && !forms.some((form) => sameValue(last, form));
}

/**
 * For VETTING's items ([{ question: { text }, answerKey: { correctAnswer } }]) and the learner's turns: { now,
 * items: [their numbers from 1] } when they have written one; { now: false, items: [], none: true } when code could
 * check every one and they have written none, so a reply can't be confirming what they said; null when it can't tell.
 * checked: the page already marked the answer to the first item right, as it does for a question panel. holds: what they have
 * chosen or written there is right, whether or not they have sent it, so what they say now is about having it.
 */
export function reachedAmong(items, said, { checked = false, holds = false } = {}) {
  const found = (Array.isArray(items) ? items : []).map((item, index) => ({ number: index + 1, ...answerReached({ answer: item?.answerKey?.correctAnswer, question: item?.question?.text, said }) }));
  const has = found.filter((item) => item.reached || (checked && item.number === 1));
  if (has.length) return { now: has.some((item) => item.now) || holds, items: has.map((item) => item.number) };
  return found.length && found.every((item) => item.checkable) ? { now: false, items: [], none: true } : null;
}
