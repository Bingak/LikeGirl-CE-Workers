import test from 'node:test';
import assert from 'node:assert/strict';
import { filterLoveList } from './index.js';

test('checklist endpoint searches and filters canonical site content', async () => {
  const events = Array.from({ length: 84 }, (_, i) => ({ id: i + 1, name: `Event ${i + 1}`, done: i === 0 }));
  const result = filterLoveList(events, 'event 84');
  assert.equal(result.length, 1);
  assert.equal(result[0].eventname, 'Event 84');
  assert.equal(result[0].icon, 0);
});

test('checklist endpoint filters completion from canonical events', async () => {
  const events = [{ id: 1, name: 'Done', done: true }, { id: 2, name: 'Pending', done: false }];
  const result = filterLoveList(events, '', 'Success');
  assert.equal(result.length, 1);
  assert.equal(result[0].eventname, 'Done');
});
