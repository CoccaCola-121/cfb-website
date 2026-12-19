import test from 'node:test';
import assert from 'node:assert/strict';
import '../offer-window.js';
import {saveBoard} from './helpers/league-save.mjs';
const {locked,toUTC,localTime,validate} = globalThis.NZCFLOfferWindow;
test('scheduled close honors boundaries and legacy opening dates cannot unlock offers', () => {
  const state = {offersLocked:true,offerSchedule:{opensAt:'2026-09-15T15:00:00Z',closesAt:'2026-09-16T15:00:00Z'}};
  assert.equal(locked(state,Date.parse('2026-09-15T14:59:59Z')),true);
  assert.equal(locked(state,Date.parse(state.offerSchedule.opensAt)),true);
  assert.equal(locked(state,Date.parse(state.offerSchedule.closesAt)),true);
  assert.equal(locked({offersLocked:false,offerSchedule:{closesAt:state.offerSchedule.closesAt}},Date.parse(state.offerSchedule.opensAt)),false);
  assert.equal(locked({offersLocked:true}),true);
  assert.equal(validate({opensAt:state.offerSchedule.closesAt,closesAt:state.offerSchedule.opensAt}),'');
  assert.ok(validate({closesAt:'invalid'}));
});
test('timezone conversion includes DST and rejects nonexistent or repeated times', () => {
  assert.equal(toUTC('2026-09-15T10:00','America/Chicago'),'2026-09-15T15:00:00.000Z');
  assert.equal(toUTC('2026-12-15T10:00','America/Chicago'),'2026-12-15T16:00:00.000Z');
  assert.equal(toUTC('2026-09-15T10:00','Asia/Kolkata'),'2026-09-15T04:30:00.000Z');
  assert.equal(localTime('2026-09-15T15:00:00Z','America/Los_Angeles'),'2026-09-15T08:00');
  assert.throws(()=>toUTC('2026-03-08T02:30','America/Chicago'),/does not exist/);
  assert.throws(()=>toUTC('2026-11-01T01:30','America/Chicago'),/occurs twice/);
});
test('server checks saved schedule even when stale client says offers are open', async () => {
  const previous={recruitingStage:'hs',offersLocked:false,offerSchedule:{closesAt:'2020-01-01T00:00:00Z'},
    prospects:{r1:{id:'r1',rank:1,name:'John Smith'}},offersByProspect:{}};
  const incoming={...previous,offerSchedule:null,offersByProspect:{r1:[{id:'new',team:'Michigan State',text:'Scholarship'}]}};
  // A moderator can change settings, so the saved lock is the only reason to reject this write.
  const {response,writes}=await saveBoard(previous,incoming,'moderator');
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/Offers are locked/);
  assert.equal(writes.length,0);
});
