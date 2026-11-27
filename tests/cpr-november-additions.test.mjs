import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {addNovemberCprPlayers} from '../functions/_lib/cpr-november-additions.js';
import {classKey} from '../functions/_lib/removed-players.js';
import {readLeagueState} from '../functions/_lib/league-state.js';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';

function fixture(){
  const safety={id:'r158',rank:158,name:'Andres Eilertsen',position:'S',overall:48,potential:66,exportPlayerId:211147,metadataSeason:2064,offerMode:'pitch',values:{},homestate:'Idaho',commitTeam:'UCLA'};
  const kicker={id:'r106',rank:106,name:'Zach Jacobs',position:'K',overall:53,potential:74,exportPlayerId:221381,metadataSeason:2064,offerMode:'values',homestate:'Alabama'};
  return {updatedAt:1,recruitingStage:'cpr',watchlistCycleId:'a8ef4670-a1be-4c54-8a35-5a71f5406398',wave1Released:true,offersLocked:false,
    fullRoster:[{rank:1,name:'Josh Philistin',position:'WR',metadataSeason:2064},kicker,safety,{rank:3292,name:'Austin Brewster',position:'K',metadataSeason:2064}],
    prospects:{r158:safety,r106:kicker},released:{158:true,106:true},threads:[{id:'safety',prospectIds:['r158']},{id:'kicker',prospectIds:['r106']}],
    offersByProspect:{r158:[{id:'original',team:'UCLA',text:'Original pitch. '.repeat(1000),promises:[{text:'Start as a junior.'}]}]},
    scholarshipHistory:{224224:{name:'Zach Jacobs',season:2064},214606:{name:'Andrew Hall',season:2064}},
    scholarshipCapacity:{stage:'cpr',teams:{}},conditionalRescinds:[{id:'keep-rule',enabled:false}],manualCommitOverrides:{r158:{team:'UCLA'}}};
}

test('late CPR additions preserve existing IDs, offers and class identity while Andrew becomes pitch safety',()=>{
  const before=fixture(),snapshot=structuredClone(before),after=addNovemberCprPlayers(before,999);
  assert.deepEqual(before,snapshot);
  assert.equal(after.fullRoster.length,before.fullRoster.length+2);
  assert.deepEqual(after.fullRoster.map(p=>p.rank),[1,106,158,3292,3293,3294]);
  assert.equal(after.prospects.r3293.name,'Zach Jacobs');assert.equal(after.prospects.r3293.position,'DL');
  assert.equal(after.prospects.r3293.rating,'33/57');assert.equal(after.prospects.r3293.cprReleasedFrom,'Arizona State');
  assert.equal(after.prospects.r3293.everScholarship,true);assert.equal(after.prospects.r3293.offerMode,'values');
  assert.equal(after.prospects.r3294.name,'Andrew Hall');assert.equal(after.prospects.r3294.rating,'50/69');
  assert.equal(after.prospects.r3294.cprReleasedFrom,'Ohio State');assert.equal(after.prospects.r3294.offerMode,'pitch');
  assert.equal(globalThis.NZCFLCprRules.leaders(after.fullRoster).S.name,'Andrew Hall');
  assert.deepEqual(after.prospects.r106,before.prospects.r106,'The different Zach Jacobs at kicker must not change');
  assert.equal(after.prospects.r158.offerMode,'values');assert.equal(after.prospects.r158.values.playingTime,1);
  assert.equal(after.prospects.r158.commitTeam,'UCLA');
  for(const key of Object.keys(before).filter(k=>!['fullRoster','prospects','released','threads'].includes(k)))assert.deepEqual(after[key],before[key],key);
  assert.deepEqual(after.threads.slice(0,before.threads.length),before.threads);
  assert.equal(classKey(after),classKey(before));
  assert.equal(globalThis.NZCFLWatchlistScope.key(after),globalThis.NZCFLWatchlistScope.key(before));
  assert.equal(globalThis.NZCFLWatchlistScope.identity(after),globalThis.NZCFLWatchlistScope.identity(before));
  assert.equal(addNovemberCprPlayers(after),null);
});

test('addition skips other cycles, respects later removals and refuses conflicting identities',()=>{
  for(const change of [s=>s.recruitingStage='hs',s=>s.watchlistCycleId='next-cycle',s=>s.wave1Released=false]){
    const state=fixture();change(state);assert.equal(addNovemberCprPlayers(state),null);
  }
  const state=addNovemberCprPlayers(fixture());
  state.removedPlayers={removed:{classKey:classKey(state),player:state.prospects.r3294}};
  delete state.prospects.r3294;state.threads=state.threads.filter(t=>!t.prospectIds.includes('r3294'));
  assert.equal(addNovemberCprPlayers(state),null,'A later commissioner removal must not be undone');
  const conflict=fixture();conflict.fullRoster.push({rank:3293,exportPlayerId:214606,name:'Wrong player'});
  assert.equal(addNovemberCprPlayers(conflict),null);assert.equal(conflict.fullRoster.length,5);
  const reserved=fixture();reserved.prospects.r3293={id:'r3293',rank:3293,name:'Existing ID'};
  assert.equal(addNovemberCprPlayers(reserved).prospects.r3294.name,'Zach Jacobs');
});

function database(){
  const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
  const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
  return {prepare:statement,async batch(statements){sql.exec('BEGIN');try{const out=statements.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}},close(){sql.close();}};
}

test('CPR additions retry concurrent offers without losing or modifying either offer',async t=>{
  const db=database();t.after(()=>db.close());const seed=fixture();await initializeTransactionalState(db,seed);
  const batch=db.batch.bind(db);let race=true,writes=0;
  db.batch=async statements=>{
    if(race){
      race=false;const latest=await readTransactionalState(db);
      latest.offersByProspect.r106=[{id:'concurrent',team:'USC',text:'New offer while board is open.',promises:[{text:'Play immediately.'}]}];
      await writeTransactionalState(db,latest,latest);
    }
    writes++;return batch(statements);
  };
  const saved=await readLeagueState({LEAGUE_DB:db});
  assert.equal(saved.prospects.r3293.name,'Zach Jacobs');assert.equal(saved.prospects.r3294.offerMode,'pitch');
  assert.deepEqual(saved.offersByProspect.r158,seed.offersByProspect.r158);
  assert.deepEqual(saved.offersByProspect.r106,[{id:'concurrent',team:'USC',text:'New offer while board is open.',promises:[{text:'Play immediately.'}]}]);
  assert.equal(saved.offersLocked,false);assert.equal(globalThis.NZCFLWatchlistScope.key(saved),globalThis.NZCFLWatchlistScope.key(seed));
  const previousWrites=writes;assert.deepEqual(await readLeagueState({LEAGUE_DB:db}),saved);assert.equal(writes,previousWrites);
});
