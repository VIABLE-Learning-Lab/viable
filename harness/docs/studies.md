# Run a study with it

For a researcher comparing ways an AI can help: what the Harness keeps of each turn, how to read it, and how to say
how faithfully each condition was delivered.

A study of tutoring policies needs three things a chat log doesn't give: what the tutor was meant to do at each turn,
whether it did, and what the learner could do afterwards without it. The Harness decides the first in code, checks the
second before a reply goes out, and keeps both in a record under a pseudonymous ID.

## A condition is a setting

Two conditions are two teaching settings, or one activity with a way laid over it:

```json
{ "goal": "Add fractions with unlike denominators.", "help": "step_up", "ladder": true }
```
```json
{ "goal": "Add fractions with unlike denominators.", "help": "step_up", "ladder": "try_first" }
```

Assignment stays with whatever assigns in your study: your own code, or a service such as UpGrade, where a decision
point's answer chooses the settings. Say which condition a learner is in when you keep their record, and whether
they agreed to research use:

```js
await record({ turn, result, learner: 'L-7F3KQ2', activity: 'fractions-1', condition: 'try-first', consent: true, store });
```

Through the [gateway](with-your-stack.md) the header `X-Viable-Condition` does the same. It is kept with the record and
sent nowhere.

## What a record says of a turn

| Field | What it is |
| --- | --- |
| `item`, `step` | Which problem, and how many steps of its worked solution the learner had shown |
| `was`, `moment` | What the learner's message was: an answer, a request for the answer, being stuck, standing by an answer |
| `verdict` | Right or wrong, where code checked the answer against a key. Observed, not judged by a model |
| `act`, `rule` | What code decided the turn gets, and why |
| `basis` | The counts that decision rested on: tries, questions and hints in a row, minutes |
| `problems`, `vetting`, `stepped_down` | What the check found on the way to the reply, and how it ended |
| `assessment` | A first answer graded for the problem's skills, right only with no hint or example before it |
| `chosen` | Which misconceptions, skill components and guidance went into the instructions, by id |

A record holds no learner's words unless you ask it to. The format is
[`learning-events.schema.json`](../schemas/learning-events.schema.json), and the same records become
[xAPI statements](xapi.md).

## Read the records

```sh
viable-harness export records.json                       # one row per turn, as CSV
viable-harness export records.json --format attempts     # one row per graded first answer, as knowledge-tracing tools read it
viable-harness export records.json --format datashop     # DataShop's tab-delimited tutor transactions
viable-harness export records.json --format pykt         # pyKT's data.txt
viable-harness export records.json --format fidelity     # how each condition was delivered
viable-harness export records.json --format items        # each problem as its first answers show it
viable-harness export records.json --format curves       # a learning curve for each skill
```

The attempts table is the one learner-modelling research runs on. Its first columns are pyBKT's own names (`order_id`,
`user_id`, `skill_name`, `correct`) and the rest follow ASSISTments' public data: `problem_id`, `opportunity` (a
learner's nth answer at that skill), `hint_count`, `attempt_count`, `sequence_id` (the activity), `student_class_id`,
`tutor_mode` and `start_time`, with `aided` and `condition` beside them. `correct` is 1 only for a first answer with no
hint or worked example before it, which is how ASSISTments and DataShop score a first attempt. The VIABLE Developer
Platform's research export writes the same first columns in its `attempts.csv`.

The DataShop export follows its
[tutor transaction format](https://pslcdatashop.web.cmu.edu/help?page=importFormatTd): a checked answer is an
`ATTEMPT` with outcome `CORRECT` or `INCORRECT`, a turn with no answer in it that got a hint or a worked example has
outcome `HINT` and its depth as `Help Level`, the condition is `Condition Name`, and a graded turn's skills are `KC`
columns, one for each skill. A test holds the table to the format as documented at DataShop's version 11.4.0: the
required columns, the time format, the lengths, the values it expects and the paired columns. It has not been
imported into DataShop itself, which takes an account there. Learning curves and knowledge-component models run on
it in DataShop or LearnSphere, and pyBKT reads the same file with a column mapping ([from Python](python.md)).

## How faithfully was each condition delivered?

A comparison of two policies means little if neither tutor held to its policy. `--format fidelity`, or
[`fidelity(records)`](../src/research.js), counts for each condition and each act how many turns went out as the
first draft, how many needed a rewrite, how many were written as the step below (less help than the policy called
for) and how many ended with no reply passing review. Its output has this shape (the numbers here are made up):

```text
condition,act,turns,first_draft,rewritten,stepped_down,unverified,unchecked,as_decided
try-first,ask,212,187,19,0,6,0,97.2
try-first,hint,64,41,15,5,3,0,87.5
```

This counts what code and the check saw. What a reply did as a reader would judge it needs coding by people, with a
model as one coder at most.

## Decide a conversation again

`replay` takes a conversation that already happened and says what the Harness would have decided at each learner
message under the settings you give, with the state carried from turn to turn. It calls no model. With `--against`
it says where a second policy would have done otherwise:

```sh
viable-harness replay conversation.json --teaching usual.json --against try-first.json --item item.json
```

```text
  1  A question, before any try [their answer: wrong]
  2  A hint, after 1 try   | under try-first.json: A question, before any try
  3  A hint, after 1 try   | under try-first.json: A question, before any try
  4  Saying their answer is right [their answer: right]
2 of 4 turns get a different step under try-first.json.
```

Use it on transcripts you already hold, before a study, to see how often two conditions would part, and after one, on
records kept with their text, to compare what was delivered with what the policy calls for
([`compareTurns`](../src/research.js)). A replay decides; it writes no reply, so it says nothing of what a model
would have written.

## Before and after

Mark a record of a test before or after with `role: 'pre'` or `'post'`. [`prePost(records)`](../src/research.js)
pairs them by learner: each one's share right before and after, the gain, and the gain as a share of what was left to
gain (Hake, 1998). It gives the scores and leaves the analysis to you.

## What the answers say of the problems and the skills

The same attempts say something of the material as well as of the learners. `--format items`
([`itemAnalysis`](../src/research.js)) reads each problem as a test's items are read: how many answered, the share
right at the first try with no help, how those who got it right do elsewhere against those who got it wrong, and what
the wrong answers most often showed. It marks a problem that most learners miss though their other answers say they
should manage it: the key may be wrong or the wording unclear, which is worth a teacher's minute before anything is
concluded about the class. `--format curves` ([`learningCurves`](../src/research.js)) gives, for each skill, the share
who got it wrong at their first, second, third answer. Where practice works the share falls; a flat curve says the
skill as named may be several skills (Koedinger, Corbett & Perfetti, 2012).

## A table from another system

The same analyses read a CSV of attempts from elsewhere: `viable-harness export attempts.csv --format curves`, and
likewise `items`, `estimates` and `attempts`. It needs `user_id`, `skill_name` and `correct`, the column names of
ASSISTments' public data and of pyBKT, and uses `order_id`, `problem_id` and `hint_count` where they are there.
[`attemptsFrom`](../src/research.js) takes other column names. A row counts as right only at `correct` = 1.

## An estimate of what a learner knows

A turn is decided by a count anyone can check: a skill is mastered at three first answers right in a row with no help
before them, which does about as well as the models at saying when to stop practising (Kelly et al., 2015; Pelánek &
Řihák, 2017). A wrong answer after that is counted as a slip and brings the skill back for review without taking
the mastery away, and a teacher can correct what the answers show with a record of their own
(`correction: { skill, mastered }`), kept with who set it.

For a probability as well, [`estimate(attempts)`](../src/learnerModel.js) runs two classic estimators over the same
attempts: Bayesian Knowledge Tracing (Corbett & Anderson, 1995), from OATutor's placeholder parameters until you give
fitted ones, and Elo (Pelánek, 2016), which also rates each problem's difficulty. It keeps the successes and failures
at each skill, which is what a logistic model such as PFA is fitted on. Nothing is fitted here: pyBKT fits BKT from
the attempts table, and pyKT trains the deep models, which need about a million interactions before they pull ahead of
a logistic model (Gervet et al., 2020).

## Records that can leave

`--release-key-env NAME` prepares any of these exports for sharing: each learner's ID is replaced by one that can't be
traced back without the secret in `$NAME`, their times are moved by a whole number of days that is their own, so the
gaps in their work stay and the dates don't, no words of theirs or the AI's are kept, and a record whose learner didn't
agree to research use is left out ([`forRelease`](../src/research.js)). Released datasets did the same: Eedi re-keyed
every ID, and EdNet shifted its times. It is one step. A public release still needs the agreement of whoever answers
for the learners, groups of fewer than about ten suppressed, and a page that says what each column means and how
`correct` was scored.

## What this doesn't do

It doesn't assign learners to conditions, collect consent, deliver a test or host a study. The VIABLE Developer
Platform does those; UpGrade assigns conditions, and Terracotta assigns them and collects consent inside Canvas. It doesn't say whether a policy helped. It makes sure a study
can say what each learner's tutor was meant to do, what it did, and what was measured.
