import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';
import {classKey} from '../functions/_lib/removed-players.js';
import {signSession} from '../functions/_lib/auth.js';
import {applyConditionalRescinds} from '../functions/_lib/conditional-rescinds.js';
import {onRequestPost as save} from '../functions/api/recruiting-limits.js';
import {onRequestPost as highSchool} from '../functions/api/offers/high-school.js';
import {onRequestPost as cpr} from '../functions/api/offers/submit.js';
import {onRequestPost as bulk} from '../functions/api/offers/bulk.js';
import {onRequestPost as amend} from '../functions/api/offers/amend.js';
import {onRequestPost as rescind} from '../functions/api/offers/rescind.js';
import {onRequestPut as boardSave} from '../functions/api/league/state.js';
import {applyDiscordCommits} from '../functions/api/commits/discord.js';

const auto=globalThis.NZCFLAutoCommits, limits=globalThis.NZCFLRecruitingLimits;
function board(values={},stage='hs'){
  const state={recruitingStage:stage,updatedAt:1,fullRoster:[],prospects:{},offersByProspect:{},conditionalRescinds:[],
    recruitingLimits:{alpha:{version:1,values}},threads:[{prospectIds:[]}],wave1Released:true,
    scholarshipCapacity:{stage,sourceColumn:'D',teams:{alpha:{open:20},beta:{open:20}}}};
  for(const [n,pos] of ['QB','QB','RB','RB','OL','OL','QB','WR'].entries()){
    const id='r'+(501+n);
    state.prospects[id]={id,rank:501+n,name:'Player '+n,position:pos,overall:25+n,rating:(25+n)+'/60',potential:60};
    state.threads[0].prospectIds.push(id);
    state.offersByProspect[id]=[];
  }
  return state;
}
function offer(state,id,type='Scholarship',team='Alpha'){
  const value={id:'o-'+id+team,team,text:team+' offers '+state.prospects[id].name+'\n'+type,visits:{},promises:[]};
  state.offersByProspect[id].push(value);
  return value;
}
async function fixture(t,state,accessLevel='coach'){
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
  const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
  const db={prepare:statement,async batch(statements){
    await db.beforeBatch?.();
    sql.exec('BEGIN');
    try{const results=statements.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return results;}
    catch(error){sql.exec('ROLLBACK');throw error;}
  }};
  await initializeTransactionalState(db,state);
  const env={LEAGUE_DB:db,SESSION_SECRET:'test',AUTH_KV:{get:async()=>({discordId:'coach',team:'Alpha',accessLevel})}};
  const cookie='nzcfl_session='+await signSession(env,{discordId:'coach'});
  async function run(handler,body){
    const request=new Request('https://test/api/',{method:handler===boardSave?'PUT':'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({team:'Alpha',classKey:classKey(state),...body})});
    const response=await handler({request,env,waitUntil(){}});
    return {status:response.status,...await response.json()};
  }
  return {db,run,read:()=>readTransactionalState(db)};
}

test('one atomic save previews overlapping caps once and reconfirms after a concurrent commitment',async t=>{
  const state=board();
  delete state.recruitingLimits.alpha;
  state.recruitingLimits.beta={version:1,values:{'RB-total':2}};
  state.conditionalRescinds=[{team:'Alpha',enabled:true,count:20,positions:['QB'],excludeIds:['r502']}];
  state.prospects.r501.commitTeam='Alpha';
  for(const id of ['r501','r502','r503','r507'])offer(state,id);
  offer(state,'r502','Walk-On','Beta');
  offer(state,'r504','Walk-On');
  const {db,run,read}=await fixture(t,state);
  const body={version:0,values:{'all-total':9,'QB-total':1,'QB-scholarship':1,'RB-walkon':0,'OL-total':3}};
  assert.equal((await run(save,{...body,team:'Beta'})).status,409);
  const preview=await run(save,body);
  assert.equal(preview.status,409);
  assert.deepEqual(preview.preview.targets.map(row=>row.playerId),['r502','r504','r507']);
  assert.deepEqual(await read(),state);
  db.beforeBatch=async()=>{
    db.beforeBatch=null;
    const current=await read();
    current.prospects.r507.commitTeam='Beta';
    await writeTransactionalState(db,current,current);
  };
  const changed=await run(save,{...body,confirmImmediate:preview.preview.token});
  assert.equal(changed.status,409);
  assert.deepEqual(changed.preview.targets.map(row=>row.playerId),['r502','r504']);
  assert.equal((await read()).recruitingLimits.alpha,undefined);
  const result=await run(save,{...body,confirmImmediate:changed.preview.token});
  assert.equal(result.status,200);assert.equal(result.rescinded,2);
  assert.deepEqual(result.state.recruitingLimits.beta,state.recruitingLimits.beta);
  assert.deepEqual(result.state.recruitingLimits.alpha.values,body.values);
  assert.deepEqual(result.state.conditionalRescinds,state.conditionalRescinds);
  for(const id of ['r501','r503','r507'])assert.deepEqual(result.state.offersByProspect[id],state.offersByProspect[id]);
  assert.equal(result.state.offersByProspect.r502[0].rescinded,true);
  assert.equal(result.state.offersByProspect.r502[1].rescinded,undefined);
  assert.equal((await run(save,body)).rescinded,0);
  assert.equal((await run(save,{version:0,values:{}})).status,409);
  const cleared=await run(save,{version:result.state.recruitingLimits.alpha.version,values:{}});
  assert.equal(cleared.state.recruitingLimits.alpha,undefined);
  assert.equal(cleared.state.offersByProspect.r502[0].rescinded,true);
});

test('only known scopes and whole limits for the current class are accepted',async t=>{
  const state=board(),{run,read}=await fixture(t,state);
  for(const values of [null,[],{'RB-total':-1},{'all-total':1.1},{'QB-walkon':16},{'XX-total':1},{'active-total':0},{'active-walkon':'1'},{'QB-scholarship':null}]){
    assert.equal((await run(save,{version:1,values})).status,400);
  }
  assert.equal((await run(save,{classKey:'other class',version:1,values:{'QB-total':1}})).status,409);
  assert.deepEqual(await read(),state);
  assert.throws(()=>limits.validate('transfer',{'active-walkon':1}));
  limits.validate('transfer',{'all-total':9,'QB-total':1,'active-scholarship':4});
});

test('Discord commits close only the matching type and position, then the combined class total',()=>{
  const state=board({'all-total':3,'QB-scholarship':1,'RB-walkon':1});
  for(const id of ['r501','r502','r505'])offer(state,id);
  for(const id of ['r503','r504','r507'])offer(state,id,'Walk-On');
  state.prospects.r506.commitTeam='Alpha';
  state.prospects.r506.commitType='walkon';
  applyDiscordCommits(state,[{prospectId:'r501',team:'Alpha'}]);
  assert.equal(state.offersByProspect.r502[0].rescinded,true);
  for(const id of ['r501','r503','r504','r505','r507'])assert(!state.offersByProspect[id][0].rescinded);
  applyDiscordCommits(state,[{prospectId:'r503',team:'Alpha'}]);
  assert(!state.offersByProspect.r503[0].rescinded);
  for(const id of ['r504','r505','r507'])assert(state.offersByProspect[id][0].rescinded);
  assert.deepEqual(applyConditionalRescinds(state),[]);
});

test('scholarship and walk-on autos fill separately and position caps cascade to other teams',()=>{
  const state=board({'all-scholarship':2,'QB-total':1,'all-walkon':1});
  state.offersLocked=true;
  for(const id of ['r501','r502','r503','r505'])offer(state,id);
  offer(state,'r502','Scholarship','Beta');
  for(const id of ['r504','r506','r507'])offer(state,id,'Walk-On');
  const before=structuredClone(state),preview=auto.preview(state,'scholarship');
  assert.deepEqual(state,before);
  assert.deepEqual(preview.commits.map(r=>[r.prospectId,r.team]),[['r501','Alpha'],['r502','Beta'],['r503','Alpha']]);
  assert.deepEqual(auto.apply(state,'scholarship'),preview);
  assert.equal(state.offersByProspect.r507[0].rescinded,true);
  assert.equal(state.offersByProspect.r505[0].rescinded,true);
  assert.deepEqual(auto.apply(state,'walkon').commits.map(r=>r.prospectId),['r504']);
  assert.equal(state.offersByProspect.r506[0].rescinded,true);
  assert.deepEqual(applyConditionalRescinds(state),[]);
  const signature=auto.fingerprint(state);
  state.recruitingLimits.alpha.values['all-walkon']=2;
  assert.notEqual(auto.fingerprint(state),signature);
});

test('active offer caps preserve existing offers and apply to quick offers, upgrades and new board writes',async t=>{
  const state=board();
  const scholarship=offer(state,'r501');
  offer(state,'r502').rescinded=true;
  offer(state,'r503');state.prospects.r503.commitTeam='Beta';
  offer(state,'r504','Walk-On','Beta');
  const {run,read}=await fixture(t,state);
  const saved=await run(save,{version:1,values:{'active-scholarship':1,'active-walkon':1}});
  assert.equal(saved.status,200);assert.deepEqual(saved.state.offersByProspect,state.offersByProspect);
  const post=(id,quick=false)=>run(highSchool,{requestId:'offer-'+id,prospectId:id,text:'Scholarship',quick});
  assert.match((await post('r505')).error,/active scholarship/);
  const walkon=await post('r504',true);
  assert.equal(walkon.status,200);
  assert.match((await post('r506',true)).error,/active walk-on/);
  const upgrade={action:'upgrade',prospectId:'r504',offerId:walkon.offer.id,expectedText:walkon.offer.text};
  assert.match((await run(amend,upgrade)).error,/active scholarship/);
  const incoming=await read();
  incoming.recruitingLimits={};offer(incoming,'r505');
  const legacy=await run(boardSave,{expectedUpdatedAt:incoming.updatedAt,state:incoming});
  assert.match(legacy.error,/active scholarship/);
  assert.equal((await run(rescind,{offers:[{prospectId:'r501',offerId:scholarship.id}]})).status,200);
  assert.equal((await run(amend,upgrade)).status,200);
  assert.equal((await post('r506',true)).status,200);
  const lowered=await run(save,{version:saved.state.recruitingLimits.alpha.version,values:{'active-walkon':0}});
  assert.equal(lowered.rescinded,0);
  assert(!lowered.state.offersByProspect.r506[0].rescinded);
});

test('CPR batches respect slots in order and single offers cannot bypass full groups',async t=>{
  const state=board({'active-scholarship':1,'active-walkon':1,'QB-total':0},'cpr');
  for(const id of ['r505','r506'])state.prospects[id].overall=60;
  const {run}=await fixture(t,state);
  const players=['r501','r503','r504','r505','r506'].map(id=>({id,type:state.prospects[id].overall>50?'scholarship':'walkon'}));
  const result=await run(bulk,{requestId:'cpr-batch',players});
  assert.equal(result.submitted,2);assert.equal(result.skipped,3);
  assert.deepEqual(Object.keys(result.state.offersByProspect).filter(id=>result.state.offersByProspect[id].length),['r503','r505']);
  const single=(id,text)=>run(cpr,{requestId:'single-'+id,prospectId:id,text});
  assert.match((await single('r501','Walk-On')).error,/QB total/);
  assert.match((await single('r504','Walk-On')).error,/active walk-on/);
  assert.match((await single('r506','Scholarship')).error,/active scholarship/);
});

test('a competing offer taking the last slot is rechecked on retry',async t=>{
  const state=board({'active-walkon':1});
  const {db,run,read}=await fixture(t,state);
  db.beforeBatch=async()=>{
    db.beforeBatch=null;
    const current=await read();
    offer(current,'r501','Walk-On');
    await writeTransactionalState(db,current,current);
  };
  const result=await run(highSchool,{requestId:'quick-offer',prospectId:'r502',quick:true,text:'Walk-On'});
  assert.match(result.error,/active walk-on/);
  assert.deepEqual((await read()).offersByProspect.r502,[]);
});

test('legacy auto batches cannot overfill caps, manual commitments remain protected and a reset clears limits',async t=>{
  const state=board({'QB-total':1});
  offer(state,'r501');offer(state,'r502');offer(state,'r507');
  const {run,read}=await fixture(t,state,'commissioner');
  const incoming=structuredClone(state);
  delete incoming.recruitingLimits;
  incoming.manualCommitOverrides={};
  for(const id of ['r501','r502']){
    const p=incoming.prospects[id];
    p.commitTeam='Alpha';
    incoming.manualCommitOverrides[id]={team:'Alpha',source:'auto',name:p.name,stage:'hs'};
  }
  const blocked=await run(boardSave,{state:incoming,expectedUpdatedAt:1});
  assert.match(blocked.error,/Auto commitments exceed/);
  assert.deepEqual(await read(),state);
  incoming.manualCommitOverrides={};
  const manual=await run(boardSave,{state:incoming,expectedUpdatedAt:1});
  assert.equal(manual.status,200);
  assert.deepEqual(manual.state.recruitingLimits,state.recruitingLimits);
  assert.equal(manual.state.offersByProspect.r507[0].rescinded,true);
  for(const id of ['r501','r502'])assert(!manual.state.offersByProspect[id][0].rescinded);
  const reset=await run(boardSave,{state:{...manual.state,offersByProspect:{}},expectedUpdatedAt:manual.state.updatedAt});
  assert.deepEqual(reset.state.recruitingLimits,{});
});
