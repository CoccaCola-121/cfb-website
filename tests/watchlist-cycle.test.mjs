import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {initializeTransactionalState,readTransactionalState} from '../functions/_lib/transactional-state.js';
import {onRequestPut as save} from '../functions/api/league/state.js';
import {onRequestGet as get,onRequestPost as post} from '../functions/api/watchlist.js';
import {signSession} from '../functions/_lib/auth.js';
import {onRequestPost as recap} from '../functions/api/coach-recap.js';

async function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args);},async run(){return {meta:sql.prepare(query).run(...args)};}});
 const db={prepare:statement,async batch(rows){sql.exec('BEGIN');try{const results=rows.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const p={id:'r1',rank:1,name:'Old recruit',position:'QB',season:2064};
 const seed={updatedAt:1,recruitingStage:'hs',fullRoster:[p],prospects:{r1:p},offersByProspect:{},removedPlayers:{}};
 await initializeTransactionalState(db,seed);
 const env={LEAGUE_DB:db,SESSION_SECRET:'test',AUTH_KV:{get:async key=>key.startsWith('discord:user:')?{discordId:key.split(':').at(-1),team:key.endsWith(':other')?'UCLA':'Michigan State',accessLevel:key.endsWith(':admin')?'commissioner':'coach'}:null}};
 const call=async(handler,body,user='coach',cycleKey)=>{
  const response=await handler({env,waitUntil(){},request:new Request('https://test/action'+(cycleKey===undefined?'':'?cycleKey='+encodeURIComponent(cycleKey)),{method:handler===get?'GET':handler===save?'PUT':'POST',headers:{cookie:'nzcfl_session='+await signSession(env,{discordId:user}),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})});
  return {status:response.status,...await response.json()};
 };
 const update=async change=>{const state=await readTransactionalState(db);change(state);const result=await call(save,{state,expectedUpdatedAt:state.updatedAt},'admin');assert.equal(result.status,200,result.error);return result.state;};
 return {sql,db,env,call,update};
}

test('watchlists survive ordinary updates but start empty for every stage transition, even when returning to an earlier class',async t=>{
 const f=await fixture(t),initial=await f.call(get);
 assert.deepEqual(initial.ids,[]);
 assert.equal((await f.call(post,{cycleKey:initial.cycleKey,prospectId:'r1',flagged:true})).status,200);
 assert.deepEqual((await f.call(get)).ids,['r1']);assert.deepEqual((await f.call(get,undefined,'other')).ids,[]);
 await f.update(s=>{s.currentWeek=2;s.offersLocked=true;});
 assert.deepEqual((await f.call(get)).ids,['r1']);assert.equal((await f.call(get)).cycleKey,initial.cycleKey);
 const transfer=await f.update(s=>{s.recruitingStage='transfer';});assert.ok(transfer.watchlistCycleId);
 const next=await f.call(get);assert.deepEqual(next.ids,[]);assert.notEqual(next.cycleKey,initial.cycleKey);
 for(const body of [{prospectId:'r1',flagged:true},{action:'add-many',ids:['r1']},{action:'clear'}]){
  assert.equal((await f.call(post,{...body,cycleKey:initial.cycleKey})).status,409);
  assert.equal((await f.call(post,body)).status,409);
 }
 assert.equal((await f.call(get,undefined,'coach',initial.cycleKey)).status,409);
 await f.call(post,{cycleKey:next.cycleKey,prospectId:'r1',flagged:true});
 await f.update(s=>{delete s.watchlistCycleId;s.currentWeek=3;});
 assert.equal((await f.call(get)).cycleKey,next.cycleKey,'Older saves cannot erase the server-owned cycle token');
 assert.deepEqual((await f.call(get)).ids,['r1']);
 await f.update(s=>{s.recruitingStage='hs';});
 const returned=await f.call(get);assert.deepEqual(returned.ids,[]);assert.notEqual(returned.cycleKey,initial.cycleKey);
});

test('a new season or different recruits clear flags without losing them for offer updates or ordinary player metadata',async t=>{
 const f=await fixture(t);let current=await f.call(get);
 await f.call(post,{cycleKey:current.cycleKey,action:'add-many',ids:['r1']});
 await f.update(s=>{s.fullRoster[0].hometown='New spelling';s.prospects.r1.commitTeam='Michigan State';});
 assert.deepEqual((await f.call(get)).ids,['r1']);
 await f.update(s=>{s.fullRoster[0].season=2065;});
 current=await f.call(get);assert.deepEqual(current.ids,[]);
 await f.call(post,{cycleKey:current.cycleKey,prospectId:'r1',flagged:true});
 await f.update(s=>{s.fullRoster[0].name='New recruit';s.prospects.r1.name='New recruit';});
 assert.deepEqual((await f.call(get)).ids,[]);
 const before=await readTransactionalState(f.db);
 const forbidden=await f.call(save,{state:{...before,watchlistCycleId:'invented'},expectedUpdatedAt:before.updatedAt});
 assert.equal(forbidden.status,200,'An ordinary save ignores a forged cycle token');
 assert.equal(forbidden.state.watchlistCycleId,before.watchlistCycleId);
});

test('supplemental players keep existing private watchlists in the same recruiting cycle',async t=>{
 const f=await fixture(t);
 await f.update(s=>{s.recruitingStage='cpr';});
 const before=await f.call(get);
 await f.call(post,{cycleKey:before.cycleKey,prospectId:'r1',flagged:true});
 await f.update(s=>{
  const p={id:'r2',rank:2,name:'Late addition',position:'S',overall:50,potential:69,metadataSeason:2064,supplementalClassEntry:true};
  s.fullRoster.push(p);s.prospects.r2=p;
 });
 const after=await f.call(get);assert.equal(after.cycleKey,before.cycleKey);assert.deepEqual(after.ids,['r1']);
 assert.equal((await f.call(post,{cycleKey:before.cycleKey,prospectId:'r2',flagged:true})).status,200);
 assert.deepEqual((await f.call(get)).ids,['r1','r2']);
});

test('cleanup removes only confirmed flags in the chosen group and preserves the board and other teams',async t=>{
 const {call,update,db}=await fixture(t);
 const team='Michigan State';
 const state=await update(s=>{
  for(let rank=2;rank<=8;rank++){
   const p={...s.prospects.r1,id:'r'+rank,rank,name:'Recruit '+rank};
   s.fullRoster.push(p);s.prospects[p.id]=p;
  }
  s.prospects.r1.commitTeam=team;
  s.prospects.r2.commitTeam='Boise State';
  s.prospects.r8.commitTeam='Michigan';
  const rescindedOffer={id:'a',team:'MICHIGAN STATE',rescinded:true,text:'Scholarship'};
  s.offersByProspect={
   r2:[rescindedOffer],r3:[rescindedOffer,{id:'b',team:'UCLA',text:'Scholarship'}],
   r4:[{...rescindedOffer,team:'UCLA'}],r5:[{...rescindedOffer,rescinded:false}],
   r6:[rescindedOffer,{id:'b',team,text:'Scholarship'}]
  };
 });
 const {cycleKey}=await call(get);
 const ids=Object.keys(state.prospects),add={action:'add-many',cycleKey,ids};
 const cleanup={action:'cleanup',team,cycleKey,ids:ids.slice(0,7)};
 await call(post,add,'other');
 for(const [group,removed] of [['committed',['r1','r2']],['rescinded',['r2','r3']],['both',['r1','r2','r3']]]){
  await call(post,add);
  const result=await call(post,{...cleanup,group});
  assert.equal(result.status,200,result.error);
  assert.equal(result.removed,removed.length);
  assert.deepEqual(result.ids.sort(),ids.filter(id=>!removed.includes(id)).sort());
  assert.deepEqual((await call(get)).ids.sort(),result.ids);
 }
 assert.deepEqual((await call(get,undefined,'other')).ids,ids);
 assert.deepEqual(await readTransactionalState(db),state);
 assert.equal((await call(post,{...cleanup,group:'all'})).status,400);
 assert.equal((await call(post,{...cleanup,group:'both',ids:[]})).status,400);
 assert.equal((await call(post,{...cleanup,group:'both',cycleKey:'expired'})).status,409);
 assert.equal((await call(post,{...cleanup,group:'both'},'other')).status,409);
 await call(post,add);
 await update(s=>{s.prospects.r1.commitTeam='';s.offersByProspect.r3[0].rescinded=false;});
 const fresh=await call(post,{...cleanup,group:'both',ids:['r1','r2','r3']});
 assert.equal(fresh.removed,1);
 assert.deepEqual(fresh.ids.sort(),ids.filter(id=>id!=='r2').sort());
});

test('auto-removal is opt-in per team, persists across classes and guards individual and bulk flags',async t=>{
 const {call,update,db}=await fixture(t);
 const team='Michigan State';
 const board=await update(s=>{
  for(let rank=2;rank<=5;rank++){
   const p={...s.prospects.r1,id:'r'+rank,rank,name:'Recruit '+rank};
   s.fullRoster.push(p);s.prospects[p.id]=p;
  }
  s.prospects.r1.commitTeam='Oregon';
  const rescind={id:'rescinded',team,text:'Scholarship',rescinded:true};
  s.offersByProspect={r2:[rescind],r3:[{...rescind,team:'UCLA'}],r4:[rescind,{...rescind,id:'active',rescinded:false}]};
 });
 const initial=await call(get),cycleKey=initial.cycleKey;
 assert.deepEqual(initial.autoRemove,{committed:false,rescinded:false});
 const settings={action:'auto-remove',team,cycleKey,group:'committed',enabled:true};
 const all={action:'add-many',cycleKey,ids:Object.keys(board.prospects)};
 await call(post,all);await call(post,all,'other');
 for(const patch of [{group:'both'},{enabled:'yes'}])assert.equal((await call(post,{...settings,...patch})).status,400);
 assert.equal((await call(post,settings,'other')).status,409);
 const committed=await call(post,settings);
 assert.equal(committed.removed,1);
 assert.deepEqual(committed.ids,['r2','r3','r4','r5']);
 assert.deepEqual((await call(get)).autoRemove,{committed:true,rescinded:false});
 assert.deepEqual((await call(post,{cycleKey,prospectId:'r1',flagged:true})).ids,committed.ids);
 const both=await call(post,{...settings,group:'rescinded'});
 assert.deepEqual(both.autoRemove,{committed:true,rescinded:true});
 assert.deepEqual(both.ids,['r3','r4','r5']);
 assert.deepEqual((await call(post,all)).ids,both.ids);
 const off=await call(post,{...settings,enabled:false});
 assert.deepEqual(off.autoRemove,{committed:false,rescinded:true});
 assert.deepEqual(off.ids,both.ids,'Disabling a rule never restores flags');
 assert.deepEqual((await call(post,all)).ids,['r3','r4','r5','r1']);
 const other=await call(get,undefined,'other');
 assert.deepEqual(other.ids,all.ids);assert.deepEqual(other.autoRemove,initial.autoRemove);
 assert.deepEqual(await readTransactionalState(db),board);
 await update(s=>{s.recruitingStage='transfer';});
 assert.equal((await call(post,{...settings,group:'rescinded',enabled:false})).status,409);
 const fresh=await call(get);
 assert.deepEqual(fresh.autoRemove,off.autoRemove);
 assert.deepEqual(fresh.ids,[]);
});

test('board changes during an absence permanently remove matching flags on the next sync',async t=>{
 const {call,update}=await fixture(t);
 const {cycleKey}=await call(get);
 const team='Michigan State',settings={action:'auto-remove',team,cycleKey,enabled:true};
 await call(post,{...settings,group:'committed'});
 await call(post,{...settings,group:'rescinded'});
 const add=()=>call(post,{cycleKey,prospectId:'r1',flagged:true});
 const before=await add();
 assert.equal((await call(get)).version,before.version,'Read-only sync should not bump the version');
 await update(s=>{s.prospects.r1.commitTeam='USC';});
 const after=await call(get);
 assert.deepEqual(after.ids,[]);assert.equal(after.version,before.version+1);
 await update(s=>{s.prospects.r1.commitTeam='';});
 assert.deepEqual((await call(get)).ids,[]);
 await add();
 await update(s=>{s.offersByProspect.r1=[{id:'offer',team,text:'Scholarship',rescinded:true}];});
 assert.deepEqual((await call(get)).ids,[]);
 await update(s=>{s.offersByProspect.r1[0].rescinded=false;});
 assert.deepEqual((await call(get)).ids,[]);
});

test('recap checkpoints are private, scoped and advance only on a new login or explicit acknowledgment',async t=>{
 const {env,db,sql,call,update}=await fixture(t);
 const {cycleKey}=await call(get);
 const identity={owner:'coach',team:'Michigan State',cycleKey,action:'open'};
 const session=async user=>'nzcfl_session='+await signSession(env,{discordId:user});
 const first=await session('coach');
 async function request(cookie,patch={}){
  const response=await recap({env,request:new Request('https://test/api/coach-recap',{method:'POST',headers:{cookie},body:JSON.stringify({...identity,...patch})})});
  assert.match(response.headers.get('cache-control'),/private, no-store/);
  return {status:response.status,...await response.json()};
 }
 assert.equal((await request('')).status,401);
 assert.equal((await request(await session('other'))).status,409);
 assert.equal((await request(await session('admin'))).status,409);
 assert.equal(sql.prepare("SELECT name FROM sqlite_master WHERE name='private_coach_recaps'").get(),undefined);
 for(const patch of [{team:'Alabama'},{owner:'second'},{cycleKey:'old'}])assert.equal((await request(first,patch)).status,409);
 const opened=await request(first);
 assert.equal(opened.status,200);assert.equal(opened.baseline,null);
 const live=await update(s=>{s.prospects.r1.commitTeam='Michigan State';});
 assert.deepEqual(await request(first),opened);
 await new Promise(resolve=>setTimeout(resolve,3));
 const second=await session('coach'),current=await request(second);
 assert.deepEqual(current.baseline.commits,{});
 assert.deepEqual(await request(second),current);
 assert.deepEqual(await request(first),current);
 assert.equal((await request(await session('second'),{owner:'second'})).baseline,null);
 const seen={action:'seen',version:current.version,boardVersion:live.updatedAt};
 assert.equal((await request(first,seen)).status,409);
 assert.equal((await request(second,{...seen,boardVersion:0})).status,409);
 const cleared=await request(second,seen);
 assert.deepEqual(cleared.baseline.commits,{r1:'michigan state'});
 assert.equal((await request(second,seen)).status,409);
 const mobile=await request(first);
 const reviewed={...seen,version:mobile.version,reviewedAt:mobile.baseline.at};
 assert.equal((await request(first,{...reviewed,reviewedAt:mobile.baseline.at-1})).status,409);
 const acknowledged=await request(first,reviewed);
 assert.equal(acknowledged.status,200);
 assert.deepEqual(await request(second),acknowledged);
 assert.equal((await request(first,reviewed)).status,409);
 assert.deepEqual(await readTransactionalState(db),live);
 await update(s=>{s.recruitingStage='transfer';});
 assert.equal((await request(second)).status,409);
 assert.equal((await request(second,{cycleKey:(await call(get)).cycleKey})).baseline,null);
});
