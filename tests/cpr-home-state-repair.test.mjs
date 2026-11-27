import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {repairCprHomeStates} from '../functions/_lib/cpr-home-state-repair.js';
import {readLeagueState} from '../functions/_lib/league-state.js';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';

function fixture(){
  const player={rank:1,exportPlayerId:211096,name:'Josh Philistin',position:'WR',overall:73,potential:91,metadataSeason:2064,homestate:'',everScholarship:true};
  return {updatedAt:1,recruitingStage:'cpr',watchlistCycleId:'keep-cycle',fullRoster:[player],
    prospects:{r1:{...player,id:'r1',commitTeam:'UCLA'},r2:{id:'r2',name:'Unrelated player'}},
    threads:[{id:'existing',title:player.name,prospectIds:['r1']}],
    offersByProspect:{r1:[{id:'offer',team:'UCLA',promises:[{text:'Start as a junior.'}]}]}};
}

test('home-state backfill fills roster and player page without altering other league data',()=>{
  const before=fixture(),snapshot=structuredClone(before),after=repairCprHomeStates(before);
  const expected=structuredClone(before);expected.fullRoster[0].homestate='Washington';expected.prospects.r1.homestate='Washington';
  assert.deepEqual(before,snapshot);assert.deepEqual(after,expected);
  assert.equal(repairCprHomeStates(after),null);
});

test('home-state backfill preserves existing values and skips different players or seasons',()=>{
  for(const change of [s=>s.recruitingStage='hs',s=>s.recruitingStage='transfer']){
    const state=fixture();change(state);assert.equal(repairCprHomeStates(state),null);
  }
  for(const change of [p=>p.metadataSeason++,p=>p.exportPlayerId=999999,p=>p.name='Other player',p=>p.position='QB',p=>p.overall++,p=>p.potential++,p=>p.homestate='Oregon']){
    const state=fixture();change(state.fullRoster[0]);change(state.prospects.r1);
    assert.equal(repairCprHomeStates(state),null);
  }
  const state=fixture();state.fullRoster[0].homestate='Oregon';
  const after=repairCprHomeStates(state);assert.equal(after.fullRoster[0].homestate,'Oregon');assert.equal(after.prospects.r1.homestate,'Washington');
  delete state.prospects.r1;assert.equal(repairCprHomeStates(state),null,'Missing or removed player threads must not be recreated');
});

function database(){
  const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
  const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
  return {prepare:statement,async batch(statements){sql.exec('BEGIN');try{const out=statements.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}},close(){sql.close();}};
}

test('home-state read migration retries a concurrent save and persists only once',async t=>{
  const db=database();t.after(()=>db.close());await initializeTransactionalState(db,fixture());
  const batch=db.batch.bind(db);let race=true,writes=0;
  db.batch=async statements=>{
    if(race){
      race=false;const latest=await readTransactionalState(db);latest.currentWeek=2;
      latest.offersByProspect.r1.push({id:'concurrent-offer',team:'USC',text:'Keep this pitch.'});
      await writeTransactionalState(db,latest,latest);
    }
    writes++;return batch(statements);
  };
  const saved=await readLeagueState({LEAGUE_DB:db});
  assert.equal(saved.fullRoster[0].homestate,'Washington');assert.equal(saved.prospects.r1.homestate,'Washington');
  assert.equal(saved.currentWeek,2);assert.equal(saved.offersByProspect.r1.at(-1).id,'concurrent-offer');
  assert.equal(saved.prospects.r1.commitTeam,'UCLA');assert.ok(saved.storageSnapshot);
  assert.deepEqual(await readTransactionalState(db),saved);
  const previousWrites=writes;assert.deepEqual(await readLeagueState({LEAGUE_DB:db}),saved);assert.equal(writes,previousWrites);
});
