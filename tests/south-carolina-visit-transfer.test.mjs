import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {transferSouthCarolinaCampusVisit} from '../functions/_lib/south-carolina-visit-transfer.js';
import {readLeagueState} from '../functions/_lib/league-state.js';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';

function fixture(){
 const rows=[['r53',53,'Roland Young',40,65,'2f77bf24-ce18-4e64-a397-1c205a4dcad9',1797213407045],['r31',31,'Dustin Gumbs',41,70,'4aec761d-f53d-46a8-b517-1405f7e45d1a',1797198839245]];
 const state={updatedAt:1,recruitingStage:'hs',watchlistCycleId:'64b8a169-374d-4b3e-a905-ac079fc13618',currentWeek:2,offersLocked:false,fullRoster:[],prospects:{},offersByProspect:{other:Array.from({length:16},(_,i)=>({id:'other-'+i,team:'South Carolina',text:'Campus Visit',visits:{campus:true,coach:i<9}}))},conditionalRescinds:[]};
 for(const [pid,rank,name,overall,potential,requestId,createdAt] of rows){
  state.prospects[pid]={id:pid,rank,name,position:'OL',overall,potential,commitTeam:pid==='r53'?'UCLA':''};
  state.fullRoster.push({...state.prospects[pid]});
  state.offersByProspect[pid]=[{id:'o_826451503828041779_'+requestId,requestId,createdAt,team:'South Carolina',coach:'E.T. Barnum',offerType:'scholarship',
   text:'South Carolina offers #'+rank+' '+name+'\n\nScholarship\n\n'+(pid==='r53'?'Campus Visit Week 3 vs. LSU':'Coach Visit')+'\n\nTradition:\nOur  exact pitch.\nI promise two bowl wins.\n',
   promises:[{text:'I promise two bowl wins.'}],visits:{coach:pid==='r31',campus:pid==='r53',campusLabel:pid==='r53'?'Week 3 vs. LSU':''},editHistory:[{id:'old-edit',changes:['Original offer.']}]},
   {id:'other-team-'+pid,team:'USC',text:'Scholarship',visits:{campus:true},promises:['Preserve me']}];
 }
 return state;
}
const own=state=>Object.values(state.offersByProspect).flat().filter(o=>o.team==='South Carolina');
const usage=state=>['campus','coach'].map(type=>own(state).filter(o=>o.visits?.[type]).length);

test('campus transfer preserves all offers, commitments, promises and pitch wording at 17/17 visits',()=>{
 const before=fixture(),snapshot=structuredClone(before),after=transferSouthCarolinaCampusVisit(before,999);
 assert.deepEqual(before,snapshot);assert.deepEqual(usage(before),[17,10]);assert.deepEqual(usage(after),[17,10]);
 assert.deepEqual(after.prospects,before.prospects);assert.deepEqual(after.fullRoster,before.fullRoster);assert.deepEqual(after.offersByProspect.other,before.offersByProspect.other);
 assert.equal(after.offersByProspect.r53[0].text,before.offersByProspect.r53[0].text.replace('Campus Visit Week 3 vs. LSU\n',''));
 assert.equal(after.offersByProspect.r31[0].text.replace('Campus Visit Week 3 vs. LSU\n\n',''),before.offersByProspect.r31[0].text);
 for(const pid of ['r53','r31']){
  const old=before.offersByProspect[pid][0],offer=after.offersByProspect[pid][0];
  assert.deepEqual(after.offersByProspect[pid][1],before.offersByProspect[pid][1]);
  for(const field of Object.keys(old).filter(k=>!['text','visits','editHistory'].includes(k)))assert.deepEqual(offer[field],old[field]);
  assert.equal(offer.visits.coach,old.visits.coach);assert.equal(offer.visits.campus,pid==='r31');
  assert.equal(offer.editHistory.length,2);assert.equal(offer.editHistory.at(-1).editor,'Commissioner-approved correction');
 }
 assert.equal(after.offersByProspect.r31[0].visits.campusLabel,'Week 3 vs. LSU');
 assert.equal(transferSouthCarolinaCampusVisit(after),null);
 after.offersByProspect.r53[0].visits=before.offersByProspect.r53[0].visits;assert.equal(transferSouthCarolinaCampusVisit(after),null);
});

test('transfer refuses changed identities, changed visits, missing offers and a committed destination without a partial refund',()=>{
 for(const mutate of [s=>s.watchlistCycleId='new-class',s=>s.recruitingStage='cpr',s=>s.prospects.r31.commitTeam='USC',s=>s.prospects.r53.name='Other Player',s=>s.prospects.r31.overall++,s=>s.offersByProspect.r31=[],s=>s.offersByProspect.r53[0].createdAt++,s=>s.offersByProspect.r53[0].team='Clemson',s=>s.offersByProspect.r53[0].visits.campusLabel='Week 4',s=>s.offersByProspect.r31[0].visits.campus=true,s=>s.offersByProspect.r31[0].rescinded=true,s=>s.offersByProspect.r31[0].text+='Campus Visit\n',s=>s.offersByProspect.r53[0].text+='Campus Visit Week 3 vs. LSU\n']){
  const state=fixture();mutate(state);const copy=structuredClone(state);assert.equal(transferSouthCarolinaCampusVisit(state),null);assert.deepEqual(state,copy);
 }
});

test('campus transfer retries atomically and retains concurrent offers',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
 const db={prepare:statement,beforeBatch:null,async batch(rows){await db.beforeBatch?.();sql.exec('BEGIN');try{const results=rows.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 await initializeTransactionalState(db,fixture());
 db.beforeBatch=async()=>{db.beforeBatch=null;const current=await readTransactionalState(db);current.offersByProspect.r31.push({id:'concurrent',team:'Michigan',text:'Keep this new pitch.'});await writeTransactionalState(db,current,current);};
 const saved=await readLeagueState({LEAGUE_DB:db});assert.deepEqual(usage(saved),[17,10]);
 assert.equal(saved.offersByProspect.r31.at(-1).id,'concurrent');assert.equal(saved.offersByProspect.r31[0].visits.campus,true);assert.equal(saved.offersByProspect.r53[0].visits.campus,false);
 db.beforeBatch=()=>{throw Error('Must not transfer twice');};assert.deepEqual(await readLeagueState({LEAGUE_DB:db}),saved);
});
