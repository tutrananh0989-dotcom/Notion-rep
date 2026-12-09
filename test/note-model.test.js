import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeNote, knowledgeIndex, noteParser } from '../public/js/note-model.js';

test('Markdown syntax, multiline math, links and recall cards share token boundaries', () => {
  const source = [
    '`[[inline code]]` \\[[escaped]]', '```', '[[example]]', 'Q: Example?', 'A: No', '```', '',
    '<details open><summary>Why [[Trees]]?</summary>First **step**.\n\nSecond step.</details>', '',
    'Q: Name it / A: [[Trees]]', '', 'Q: Last?', 'A: One', 'and two.', '',
    '$$', 'x_1 +', '', 'x_2 + [[math]]', '$$',
  ].join('\n');
  const { links, cards } = analyzeNote(source);
  assert.deepEqual(links, ['Trees']);
  assert.deepEqual(cards.map(c => [c.front, c.back]), [
    ['Why [[Trees]]?', 'First **step**.\n\nSecond step.'], ['Name it', '[[Trees]]'], ['Last?', 'One\nand two.'],
  ]);
  assert.match(noteParser.parse(source), /<studio-math display>x_1 \+\n\nx_2 \+ \[\[math\]\]<\/studio-math>/);
  assert.equal(analyzeNote('Q: Same?\nA: Yes\n\nQ: Same?\nA: Yes').cards.length, 1);
});

test('the graph matches autocomplete for duplicate titles, material links and shared tags', () => {
  const data = {
    subjects: [{ id: 'a', name: 'Trees', notes: '[[material:r]] [[Trees]] [[Unknown]]' },
      { id: 'b', name: 'Graphs', notes: '`[[Trees]]`' }],
    tasks: [{ id: 't', subjectId: 'a', title: 'Worksheet', tags: ['exam'], notes: '[[Graphs]]' }],
    resources: [{ id: 'r', subjectId: 'b', title: 'Worksheet', tags: ['exam'] }],
  };
  const index = knowledgeIndex(data);
  assert.equal(index.resolve('Worksheet'), undefined);
  assert.equal(index.reference(index.resolve('material:r')), 'material:r');
  assert.equal(index.resolve('material:r').href, '#/subjects/b/materials/r');
  assert.equal(index.reference(index.resolve('trees')), 'Trees');
  assert.deepEqual([...index.backlinks.get('b')].map(s => s.id), ['a', 't']);
  assert.equal(index.backlinks.has('a'), false);
  assert.deepEqual(index.edges, [{ a: 'a', b: 'b', linked: true, tags: ['exam'] }]);
});
