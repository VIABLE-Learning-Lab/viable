import test from 'node:test';
import assert from 'node:assert/strict';
import { compactTables, htmlToMarkdown } from '../src/markdown.js';

test('a hostile page of 5 MiB takes moments, whatever it repeats', () => {
  const MIB = 5 * 1024 * 1024;
  const pages = ['<b ', '<!--', '<!', '<', '<script>', '<script ', '</script ', '<style>x', '<header ', '<header>', '<footer ', '<footer>', '<pre>', '<pre ', '<a ', '<a>', '<a href="', '<a href=\'', '<a "\'<a\'" ', '<p>x</p>', '<li>', '<ul>', '<ul><li>', '<main ', '<div role=main ', '<td>', '<img src="x" ', '&amp;', ' ', '\n'];
  for (const piece of pages) {
    const page = piece.repeat(Math.ceil(MIB / piece.length));
    const started = Date.now();
    htmlToMarkdown(page);
    htmlToMarkdown(page, { selector: 'main' });
    htmlToMarkdown(page, { selector: '[role="main"]' });
    assert.ok(Date.now() - started < 8000, `${JSON.stringify(piece)} took ${Date.now() - started} ms`);
  }
});

test('the linear readers still read a page as they did', () => {
  assert.equal(htmlToMarkdown('<!-- a --><!doctype html><p>one</p><!-- never closed > <p>two</p>'), 'one\n\ntwo');
  assert.equal(htmlToMarkdown('<SCRIPT type="x">bad()</SCRIPT ><style>x{}</style><p>kept</p><script>never closed'), 'kept\n\nnever closed');
  assert.equal(htmlToMarkdown('<header>first</header><article><header>own</header><p>body</p></article><footer>a</footer><footer>last</footer>'), 'own\n\nbody\n\na');
  assert.equal(htmlToMarkdown('<pre>\n  a <b>b</b>\n</pre>'), '```\n  a b\n```');
  assert.equal(htmlToMarkdown('<a title="a>b" href="https://x.example/">go</a>', {}), '[go](https://x.example/)');
  assert.equal(htmlToMarkdown('<p>keep</p><main class="x"><p>in</p><main>nested</main></main>after', { selector: 'main' }), 'in\n\nnested');
  assert.equal(htmlToMarkdown('<div role="main"><p>in</p></div>after', { selector: '[role="main"]' }), 'in');
  assert.equal(htmlToMarkdown('<ul><li><p>one</p></li><li>two</li></ul>'), '- one\n\n- two');
  assert.equal(htmlToMarkdown('<ul><li>a<ul><li>b</li></ul></li></ul>'), '- a\n  - b');
});

test('a posted form keeps its content, a search form goes, an aside in the main region stays and a labelled icon reads as its label', () => {
  const page = '<aside>side</aside><main><aside role="complementary">On this page</aside><form><h2>Filters</h2></form><form method="post"><label>Pick</label><select><option>x</option></select><input name="q"><aside><h2>Details</h2><p>Aligned <svg role="img" aria-label="yes"><use href="#c"/></svg><svg aria-hidden="true" aria-label="no"></svg><svg><path d="M0"/></svg></p></aside></form></main>';
  assert.equal(htmlToMarkdown(page, { selector: 'main' }), '## Details\n\nAligned yes');
  assert.equal(htmlToMarkdown('<aside>side</aside><form method="post"><p>body</p><button>Go</button></form>'), 'body');
});

test('a converted table loses its alignment padding, and code keeps its spaces', () => {
  const padded = '| Mark       | ID      |\n| ---------- | ------- |\n| Core yes   | T0437   |\n\n```\n|  a  |  b  |\n```\nsome  text | here';
  assert.equal(compactTables(padded), '| Mark | ID |\n| --- | --- |\n| Core yes | T0437 |\n\n```\n|  a  |  b  |\n```\nsome  text | here');
});

test('a button that opens a section it names, or a tab, stays as a heading; a toggle or a submit goes', () => {
  const page = '<main><div><button aria-expanded="false" aria-controls="r"><div>On Ramps</div></button></div><ul id="r"><li>Program Management</li></ul><button aria-expanded="false">more...</button><button role="tab">Tasks</button><button>Go</button></main>';
  assert.equal(htmlToMarkdown(page, { selector: 'main' }), '### On Ramps\n\n- Program Management\n\n### Tasks');
});
