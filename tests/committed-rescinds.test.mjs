import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';
import {onRequestPost as rescind} from '../functions/api/offers/rescind.js';
import {onRequestPost as restore} from '../functions/api/offers/unrescind.js';
import {onRequestPost as amend} from '../functions/api/offers/amend.js';
import {onRequestPut as save} from '../functions/api/league/state.js';
import {signSession} from '../functions/_lib/auth.js';
import {classKey} from '../functions/_lib/removed-players.js';

async function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
 const db={prepare:statement,beforeBatch:null,async batch(statements){
  await db.beforeBatch?.();
  sql.exec('BEGIN');try{const result=statements.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}
 }};
 const seed={updatedAt:1,recruitingStage:'hs',fullRoster:[],conditionalRescinds:[],removedPlayers:{},prospects:{},offersByProspect:{}};
 for(const [id,commitTeam] of [['r104','UCLA'],['r2',''],['r3',''],['r4','USC']]){
  seed.prospects[id]={id,rank:Number(id.slice(1)),name:id==='r104'?'C.J. Mabry':id,position:'CB',commitTeam};
  seed.offersByProspect[id]=[{id:'o-'+id,team:'UCLA',text:'Scholarship\nI promise a starting role.',promises:[{text:'I promise a starting role.'}],visits:{campus:true,campusLabel:'Week 1'}}];
 }
 await initializeTransactionalState(db,seed);
 const env={LEAGUE_DB:db,SESSION_SECRET:'test',AUTH_KV:{get:async key=>key.startsWith('discord:user:')?{discordId:key.split(':').at(-1),team:key.endsWith(':other')?'Alabama':'UCLA',accessLevel:key.split(':').at(-1)}:null}};
 async function request(handler,body,user='coach'){
  const cookie='nzcfl_session='+await signSession(env,{discordId:user});
  return handler({env,waitUntil(){},request:new Request('https://test/api/'+(handler===save?'league/state':'offers/rescind'),{method:handler===save?'PUT':'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)})});
 }
 return {db,seed,request,body:(ids,extra={})=>({classKey:classKey(seed),offers:ids.map(prospectId=>({prospectId,offerId:'o-'+prospectId})),...extra})};
}

async function rescindedFixture(t){
 const f=await fixture(t);
 const {state}=await (await f.request(rescind,f.body(['r2','r3']))).json();
 const body={classKey:classKey(state),prospectId:'r2',offerId:'o-r2',rescindedAt:state.offersByProspect.r2[0].rescindedAt};
 return {...f,body,state};
}

test('unrescind restores one original offer and is safe to retry',async t=>{
 const f=await rescindedFixture(t);
 const result=await f.request(restore,{...f.body,text:'Replacement',team:'Other',visits:{}});
 assert.equal(result.status,200);
 const {state}=await result.json();
 assert.equal(state.offersByProspect.r2.length,1);
 const offer=state.offersByProspect.r2[0],original=f.seed.offersByProspect.r2[0];
 for(const key of Object.keys(original))assert.deepEqual(offer[key],original[key]);
 assert.equal(offer.rescinded,false);
 assert.ok(!offer.rescindedAt && !offer.rescindReason);
 assert.equal(offer.editHistory[0].restoredRescind.at,f.body.rescindedAt);
 assert.equal(offer.editHistory[0].restoredRescind.reason,'Mass rescind');
 assert.match(offer.editHistory[0].changes[0],/restored after a rescind/);
 assert.equal(offer.editHistory[0].editor,offer.team);
 assert.equal(offer.editHistory[0].editedAt,offer.updatedAt);
 assert.deepEqual(state.offersByProspect.r3,f.state.offersByProspect.r3);
 const retry=await (await f.request(restore,f.body)).json();
 assert.deepEqual(retry.state,state);
});

test('unrescind rejects stale requests and other teams, locks, eligibility changes, caps and triggered rules',async t=>{
 const f=await rescindedFixture(t);
 assert.equal((await f.request(restore,f.body,'other')).status,409);
 assert.equal((await f.request(restore,{...f.body,classKey:'previous'})).status,409);
 assert.equal((await f.request(restore,{...f.body,rescindedAt:1})).status,409);
 for(const [change,message] of [
   [s=>s.offersLocked=true,/locked/],
   [s=>s.prospects.r2.commitTeam='USC',/committed/],
   [s=>s.offersByProspect.r2[0].text='Walk-On',/require a scholarship/],
   [s=>s.offersByProspect.r2[0].rescindReason='Rescinded after coaching change.',/previous coach/],
   [s=>s.recruitingLimits={ucla:{values:{'CB-total':1}}},/Cap reached/],
   [s=>s.scholarshipCapacity={stage:'hs',sourceColumn:'D',teams:{ucla:{open:-2}}},/no scholarships/],
   [s=>s.conditionalRescinds=[{id:'first',name:'One CB',count:1,enabled:true,team:'UCLA',positions:['CB']}],/One CB/]
 ]){
   const previous=await readTransactionalState(f.db);
   const next=structuredClone(f.state);change(next);
   await writeTransactionalState(f.db,next,previous);
   const before=await readTransactionalState(f.db);
   const result=await (await f.request(restore,f.body)).json();
   assert.equal(result.ok,false,String(message));assert.match(result.error,message);
   assert.deepEqual(await readTransactionalState(f.db),before);
 }
});

test('unrescind rechecks the latest commitment if another write wins the transaction',async t=>{
 const f=await rescindedFixture(t);
 f.db.beforeBatch=async()=>{
   f.db.beforeBatch=null;
   const current=await readTransactionalState(f.db);
   current.prospects.r2.commitTeam='USC';
   await writeTransactionalState(f.db,current,current);
 };
 const response=await f.request(restore,f.body);
 assert.equal(response.status,409);
 assert.match((await response.json()).error,/committed/);
 assert.equal((await readTransactionalState(f.db)).offersByProspect.r2[0].rescinded,true);
});

test('a concurrent lock prevents a pitch upgrade and legacy board saves cannot bypass either action',async t=>{
 const f=await rescindedFixture(t);
 const initial=await readTransactionalState(f.db);
 const walkon={id:'o-r3',team:'UCLA',text:'UCLA offers #3 r3\nWalk-On',promises:[]};
 initial.offersByProspect.r3=[walkon];
 await writeTransactionalState(f.db,initial,initial);
 f.db.beforeBatch=async()=>{
   f.db.beforeBatch=null;
   const current=await readTransactionalState(f.db);
   current.offersLocked=true;
   await writeTransactionalState(f.db,current,current);
 };
 const body={action:'upgrade',prospectId:'r3',offerId:walkon.id,expectedText:walkon.text,pitch:'Our pitch.'};
 assert.equal((await f.request(amend,body)).status,409);
 const locked=await readTransactionalState(f.db);
 assert.equal(locked.offersLocked,true);
 assert.deepEqual(locked.offersByProspect.r3,[walkon]);
 for(const change of [s=>s.offersByProspect.r2[0].rescinded=false,s=>s.offersByProspect.r3[0].text='Scholarship\nOur pitch.']){
   const state=structuredClone(locked);change(state);
   const res=await f.request(save,{state,expectedUpdatedAt:locked.updatedAt},'commissioner');
   assert.equal(res.status,403);assert.match((await res.json()).error,/locked/);
 }
 assert.deepEqual(await readTransactionalState(f.db),locked);
});

test('mass rescinds skip commitments to any team, preserve their offers, and retry without changes',async t=>{
 const f=await fixture(t),body=f.body(['r104','r2','r4','r104']);
 const response=await f.request(rescind,body);assert.equal(response.status,200);
 const data=await response.json();assert.equal(data.count,1);assert.equal(data.skippedCommitted,2);
 for(const id of ['r104','r4','r3'])assert.deepEqual(data.state.offersByProspect[id],f.seed.offersByProspect[id]);
 assert.equal(data.state.offersByProspect.r2[0].rescindReason,'Mass rescind');
 const retry=await (await f.request(rescind,body)).json();assert.equal(retry.count,0);assert.equal(retry.skippedCommitted,2);
 assert.equal(retry.state.updatedAt,data.state.updatedAt);
});

test('a mass rescind has one timestamp across all affected offers',async t=>{
 const f=await fixture(t);
 const result=await (await f.request(rescind,f.body(['r2','r3']))).json();
 assert.equal(result.count,2);
 const {r2,r3}=result.state.offersByProspect;
 assert.ok(r2[0].rescindedAt);
 assert.equal(r2[0].rescindedAt,r3[0].rescindedAt);
});

test('single rescinds reject commits, one-item mass rescinds skip them, and ownership/class checks remain enforced',async t=>{
 const f=await fixture(t);
 assert.equal((await f.request(rescind,f.body(['r104']))).status,409);
 const skipped=await (await f.request(rescind,f.body(['r104'],{mass:true}))).json();assert.equal(skipped.count,0);assert.equal(skipped.skippedCommitted,1);
 assert.equal((await f.request(rescind,f.body(['r2'],{classKey:'old class'}))).status,409);
 assert.equal((await f.request(rescind,f.body(['r2','r3']),'other')).status,409);
 assert.deepEqual(await readTransactionalState(f.db),f.seed);
});

test('a commitment arriving during a mass-rescind save wins the race and is protected on retry',async t=>{
 const f=await fixture(t);
 f.db.beforeBatch=async()=>{
  f.db.beforeBatch=null;
  const committed=await readTransactionalState(f.db);
  committed.prospects.r2.commitTeam='UCLA';committed.prospects.r2.commitSource={type:'discord',messageId:'new-commit'};
  await writeTransactionalState(f.db,committed,committed);
 };
 const response=await f.request(rescind,f.body(['r2','r3']));assert.equal(response.status,200);
 const data=await response.json();assert.equal(data.count,1);assert.equal(data.skippedCommitted,1);
 assert.equal(data.state.prospects.r2.commitTeam,'UCLA');assert.equal(data.state.prospects.r2.commitSource.messageId,'new-commit');
 assert.deepEqual(data.state.offersByProspect.r2,f.seed.offersByProspect.r2);
 assert.equal(data.state.offersByProspect.r3[0].rescinded,true);
 assert.deepEqual(await readTransactionalState(f.db),data.state);
});

test('legacy board saves cannot rescind commits, including moderator and commissioner saves',async t=>{
 const f=await fixture(t);
 for(const user of ['coach','moderator','commissioner']){
  const incoming=structuredClone(f.seed);incoming.offersByProspect.r104[0].rescinded=true;incoming.offersByProspect.r104[0].rescindReason='Mass rescind';
  const response=await f.request(save,{state:incoming,expectedUpdatedAt:1},user);
  assert.equal(response.status,user==='coach'?403:409,await response.text());
 }
 for(const clearCommit of [false,true]){
  const incoming=structuredClone(f.seed),id=clearCommit?'r104':'r2';
  incoming.prospects[id].commitTeam=clearCommit?'':'UCLA';incoming.offersByProspect[id][0].rescinded=true;
  assert.equal((await f.request(save,{state:incoming,expectedUpdatedAt:1},'commissioner')).status,409);
 }
 assert.deepEqual(await readTransactionalState(f.db),f.seed);
});
