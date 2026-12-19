import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestGet, parseRankings} from '../functions/api/rankings.js';

const header = '"Rank","","Score","# of recruits"\r\n';
const csv = header + '"3","Texas Christian","4.829","8"\r\n"101","A&M","0.000","0"';

test('247 preserves source ranks and zeros, normalizes school names and rejects invalid data', () => {
  const teams = parseRankings(csv + '\n4,Blank,,3\n5,Error,#REF!,2\n6,Missing,1.1,\n0,Invalid,1,1');
  assert.deepEqual({...teams}, {
    tcu: {rank:3, score:4.829, recruits:8},
    aandm: {rank:101, score:0, recruits:0}
  });
  assert.throws(() => parseRankings('<html>Login</html>'), /columns/);
  assert.throws(() => parseRankings(header), /No 247/);
});

test('247 shares the best source rank for equal scores and all empty classes', () => {
  const teams = parseRankings(header + [
    '1,UCLA,5.100,8', '3,Army,3.500,4', '2,Navy,3.500,5', '4,Rice,3.499,5',
    '6,Virginia,0.000,0', '5,SMU,0.000,0', '7,Stanford,0.000,0'
  ].join('\n'));
  assert.equal(teams.ucla.rank, 1);
  assert.equal(teams.army.rank, 2);
  assert.equal(teams.navy.rank, 2);
  assert.ok(teams.army.tied && teams.navy.tied);
  assert.equal(teams.rice.rank, 4);
  assert.ok(!teams.rice.tied);
  for (const school of ['virginia', 'smu', 'stanford']) {
    assert.deepEqual(teams[school], {rank:5, score:0, recruits:0, tied:true});
  }
});

test('247 shares cached results, labels stale rankings and handles an unavailable sheet', async t => {
  let saved, calls = 0;
  const original = globalThis.caches;
  t.after(() => {
    if (original === undefined) delete globalThis.caches;
    else globalThis.caches = original;
  });
  globalThis.caches = {default:{
    match: async () => saved && Response.json(saved),
    put: async (key, response) => { saved = await response.json(); }
  }};
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(url, /^https:\/\/docs\.google\.com\/spreadsheets\/.*gid=823322821&range=A1%3AD400$/);
    return ++calls === 1 ? new Response(csv) : new Response('Unavailable', {status:503});
  });
  const pending = [];
  const load = () => onRequestGet({
    request: new Request('https://example.org/api/rankings'),
    waitUntil: task => pending.push(task)
  });
  const data = await (await load()).json();
  assert.equal(data.teams.tcu.rank, 3);
  await Promise.all(pending);
  assert.deepEqual(await (await load()).json(), data);
  assert.equal(calls, 1);
  saved.fetchedAt -= 301000;
  assert.deepEqual(await (await load()).json(), {...saved, stale:true});
  assert.equal(calls, 2);
  saved = null;
  const failed = await load();
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).ok, false);
});
