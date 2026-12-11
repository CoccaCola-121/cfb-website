import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {hsStorylineCorrection} from '../functions/_lib/hs-storylines-december-2026.js';
import {repairHsStorylines} from '../functions/_lib/hs-storyline-repair.js';
import {readLeagueState} from '../functions/_lib/league-state.js';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';
import '../watchlist-scope.js';

function fixture(){
 const players=hsStorylineCorrection.rows.map(([rank,name,position,overall,potential,storyline])=>({rank,name,position,overall,potential,storyline,values:{coach:.8},legacySchool:'UCLA'}));
 const first=players[0],id='r'+first.rank;
 const state={updatedAt:1,recruitingStage:'hs',watchlistCycleId:hsStorylineCorrection.cycle,fullRoster:players,
  prospects:Object.fromEntries(players.map(p=>['r'+p.rank,{...p,id:'r'+p.rank}])),
  threads:[{id:'current',title:'Recruiting board',prospectIds:players.map(p=>'r'+p.rank)}],
  offersByProspect:{[id]:[{id:'existing',team:'UCLA',text:'Scholarship\nI promise you will start.',promises:[{text:'I promise you will start.'}],visits:{coach:true,campus:true,campusLabel:'Week 2'},editHistory:[{id:'edit',changes:['Added visit']}]}]},
  offersLocked:false,conditionalRescinds:[{id:'keep-rule',enabled:false}],unmatched:[{id:'keep-unmatched',offerText:'Keep this draft.'}]};
 state.prospects[id].commitTeam='UCLA';
 state.fullRoster.push({rank:1,name:'Coca Cola®',position:'QB',overall:56,potential:91,storyline:''});
 state.prospects.r1={...state.fullRoster.at(-1),id:'r1'};
 return state;
}

test('December storyline correction changes only the 163 stale storylines in roster and player records',()=>{
 const before=fixture(),snapshot=structuredClone(before),after=repairHsStorylines(before),expected=structuredClone(before);
 assert.equal(hsStorylineCorrection.rows.length,163);
 for(const [rank,,,,,,storyline] of hsStorylineCorrection.rows){
  expected.fullRoster.find(p=>p.rank===rank).storyline=storyline;
  expected.prospects['r'+rank].storyline=storyline;
 }
 assert.deepEqual(before,snapshot);assert.deepEqual(after,expected);
 assert.equal(globalThis.NZCFLWatchlistScope.identity(after),globalThis.NZCFLWatchlistScope.identity(before));
 assert.equal(repairHsStorylines(after),null);
});

test('storyline correction ignores other classes, changed identities and later edits, while preserving renames',()=>{
 for(const change of [s=>s.recruitingStage='cpr',s=>s.recruitingStage='transfer',s=>s.watchlistCycleId='next-class']){
  const state=fixture();change(state);assert.equal(repairHsStorylines(state),null);
 }
 for(const change of [p=>p.name='Different Player',p=>p.position='K',p=>p.overall++,p=>p.potential++,p=>p.storyline='A later verified correction']){
  const state=fixture(),rank=state.fullRoster[0].rank;
  change(state.fullRoster[0]);change(state.prospects['r'+rank]);
  const after=repairHsStorylines(state);assert.deepEqual(after.fullRoster[0],state.fullRoster[0]);assert.deepEqual(after.prospects['r'+rank],state.prospects['r'+rank]);
 }
 const state=fixture(),rank=state.fullRoster[0].rank;
 for(const p of [state.fullRoster[0],state.prospects['r'+rank]]){p.originalName=p.name;p.name='Søren Muñoz®';}
 const renamed=repairHsStorylines(state);assert.equal(renamed.prospects['r'+rank].name,'Søren Muñoz®');assert.equal(renamed.prospects['r'+rank].storyline,'');
 delete state.prospects['r'+rank];assert.equal(repairHsStorylines(state).prospects['r'+rank],undefined);
});

test('storyline read repair retries against the latest offers and runs only once',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
 const db={prepare:statement,beforeBatch:null,async batch(rows){await db.beforeBatch?.();sql.exec('BEGIN');try{const result=rows.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const seed=fixture(),id='r'+seed.fullRoster[0].rank;
 await initializeTransactionalState(db,seed);
 let concurrent;
 db.beforeBatch=async()=>{
  db.beforeBatch=null;concurrent=await readTransactionalState(db);
  concurrent.offersByProspect[id].push({id:'new-offer',team:'USC',text:'Scholarship\nNew promise.',promises:[{text:'New promise.'}],visits:{}});
  concurrent.offersByProspect[id][0].visits.campusLabel='Week 3';
  await writeTransactionalState(db,concurrent,concurrent);
 };
 const saved=await readLeagueState({LEAGUE_DB:db});
 assert.equal(saved.prospects[id].storyline,'');assert.equal(saved.fullRoster[0].storyline,'');
 assert.deepEqual(saved.offersByProspect,concurrent.offersByProspect);
 assert.equal(saved.prospects[id].commitTeam,'UCLA');assert.ok(saved.storageSnapshot);
 assert.deepEqual(await readTransactionalState(db),saved);
 db.beforeBatch=()=>{throw Error('Repair must not write twice');};
 assert.deepEqual(await readLeagueState({LEAGUE_DB:db}),saved);
});
