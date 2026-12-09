import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {onRequestPost as rename} from '../functions/api/players/rename.js';
import {onRequest as middleware} from '../functions/api/_middleware.js';
import {onRequestGet as watchlist,onRequestPost as flag} from '../functions/api/watchlist.js';
import {readLeagueState} from '../functions/_lib/league-state.js';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';
import {classKey} from '../functions/_lib/removed-players.js';
import {signSession} from '../functions/_lib/auth.js';
import {applyDiscordCommits} from '../functions/api/commits/discord.js';
import {extractCprMetadata} from '../cpr-metadata.mjs';

async function fixture(t,stage='hs'){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args);},async run(){const result=sql.prepare(query).run(...args);return {meta:{...result,last_row_id:result.lastInsertRowid}};}});
 const db={prepare:statement,beforeBatch:null,async batch(rows){await db.beforeBatch?.();sql.exec('BEGIN');try{const results=rows.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const player={id:'r1',rank:1,name:'Original Player',position:'QB',overall:50,potential:70,rating:'50/70',metadataSeason:2064,commitTeam:'USC',commitType:'scholarship'};
 const seed={updatedAt:1,watchlistCycleId:'same-cycle',recruitingStage:stage,fullRoster:[player],prospects:{r1:player},threads:[{id:'t1',title:player.name,prospectIds:['r1'],createdAt:1}],offersByProspect:{r1:[{id:'o1',team:'USC',text:'USC offers QB Original Player\nScholarship\nI promise you will start.',promises:[{text:'I promise you will start.'}],visits:{coach:true},editHistory:[]}]},manualCommitOverrides:{r1:{name:player.name,stage,team:'USC'}},offersLocked:true,removedPlayers:{},conditionalRescinds:[{id:'rule',team:'USC',classKey:'preserve-me',enabled:false}]};
 await initializeTransactionalState(db,seed);
 const env={LEAGUE_DB:db,SESSION_SECRET:'test',AUTH_KV:{get:async key=>key.startsWith('discord:user:')?{discordId:key.split(':').at(-1),team:'USC',accessLevel:key.split(':').at(-1)}:null}};
 const request=async(body,user='commissioner',method='POST')=>new Request('https://test/api/players/rename',{method,headers:{'content-type':'application/json',cookie:'nzcfl_session='+await signSession(env,{discordId:user})},...(method==='GET'?{}:{body:JSON.stringify(body)})});
 const payload={prospectId:'r1',expectedName:player.name,cycleKey:globalThis.NZCFLWatchlistScope.key(seed),name:'Coca Cola®'};
 const call=async(body={},user='commissioner',log=false)=>{
  const context={env,request:await request({...payload,...body},user),waitUntil(){}};
  const response=await (log?middleware({...context,next:()=>rename(context)}):rename(context));
  return {status:response.status,...await response.json()};
 };
 return {sql,db,env,seed,call,payload,request};
}

for(const stage of ['hs','transfer','cpr'])test(stage+' commissioner rename preserves offers, commits, class identity and watchlists',async t=>{
 const f=await fixture(t,stage);
 const initialKey=classKey(f.seed),initialScope=globalThis.NZCFLWatchlistScope.identity(f.seed);
 await flag({env:f.env,request:await f.request({cycleKey:f.payload.cycleKey,prospectId:'r1',flagged:true},'coach')});
 const result=await f.call({},'commissioner',true);assert.equal(result.status,200,result.error);
 assert.equal(result.state.prospects.r1.name,'Coca Cola®');assert.equal(result.state.fullRoster[0].name,'Coca Cola®');
 assert.equal(result.state.prospects.r1.originalName,'Original Player');assert.equal(result.state.threads[0].title,'Coca Cola®');
 assert.deepEqual(result.state.offersByProspect,f.seed.offersByProspect);assert.deepEqual(result.state.conditionalRescinds,f.seed.conditionalRescinds);
 assert.equal(result.state.manualCommitOverrides.r1.name,'Coca Cola®');assert.equal((await readLeagueState(f.env)).prospects.r1.commitTeam,'USC');
 assert.equal(classKey(result.state),initialKey);assert.equal(globalThis.NZCFLWatchlistScope.identity(result.state),initialScope);
 const flags=await watchlist({env:f.env,request:await f.request({},'coach','GET')});assert.deepEqual((await flags.json()).ids,['r1']);
 const entry=f.sql.prepare('SELECT action,details,status FROM moderation_log').get();
 assert.equal(entry.action,'Renamed player');assert.equal(entry.status,'completed');assert.match(entry.details,/Original Player → Coca Cola®/);
 const again=await f.call();assert.equal(again.changed,false);assert.equal(again.state.updatedAt,result.state.updatedAt);
 const next=await f.call({expectedName:'Coca Cola®',name:'Søren Muñoz 🏈'});assert.equal(next.status,200,next.error);
 assert.equal(next.state.prospects.r1.name,'Søren Muñoz 🏈');assert.equal(next.state.fullRoster[0].originalName,'Original Player');
 assert.deepEqual(next.state.prospects.r1.previousNames,['Original Player','Coca Cola®']);
});

test('rename rejects unauthorized, invalid, stale-name and different-cycle requests without changing the board',async t=>{
 const f=await fixture(t);
 for(const role of ['coach','moderator'])assert.equal((await f.call({},role)).status,403);
 for(const name of ['', '  ',null,123,'a'.repeat(201),'New\nName','New\u0000Name'])assert.equal((await f.call({name})).status,400);
 assert.equal((await f.call({cycleKey:'old-class'})).status,409);
 assert.equal((await f.call({expectedName:'Wrong player'})).status,409);
 assert.equal((await f.call({prospectId:'missing'})).status,404);
 assert.deepEqual(await readTransactionalState(f.db),f.seed);
});

test('rename reconciles a renamed class file with an already released player without changing offers or watchlists',async t=>{
 const f=await fixture(t);
 const current=await readTransactionalState(f.db);
 current.fullRoster[0].name='Coca Cola®';
 current.fullRoster.push({rank:2,name:'Another Player',position:'QB',overall:50,potential:70});
 await writeTransactionalState(f.db,current,current);
 const cycleKey=globalThis.NZCFLWatchlistScope.key(current),initialKey=classKey(current),initialScope=globalThis.NZCFLWatchlistScope.identity(current);
 await flag({env:f.env,request:await f.request({cycleKey,prospectId:'r1',flagged:true},'coach')});
 const result=await f.call({cycleKey});assert.equal(result.status,200,result.error);
 assert.equal(result.state.prospects.r1.name,'Coca Cola®');assert.equal(result.state.fullRoster[0].name,'Coca Cola®');
 assert.equal(result.state.prospects.r1.originalName,'Original Player');assert.equal(result.state.fullRoster[0].originalName,'Coca Cola®');
 assert.deepEqual(result.state.fullRoster[1],current.fullRoster[1]);
 assert.deepEqual(result.state.offersByProspect,current.offersByProspect);
 assert.deepEqual(result.state.conditionalRescinds,current.conditionalRescinds);
 assert.equal((await readLeagueState(f.env)).prospects.r1.commitTeam,'USC');
 assert.equal(result.state.manualCommitOverrides.r1.name,'Coca Cola®');assert.equal(result.state.threads[0].title,'Coca Cola®');
 assert.equal(classKey(result.state),initialKey);assert.equal(globalThis.NZCFLWatchlistScope.key(result.state),cycleKey);
 assert.equal(globalThis.NZCFLWatchlistScope.identity(result.state),initialScope);
 const flags=await watchlist({env:f.env,request:await f.request({},'coach','GET')});assert.deepEqual((await flags.json()).ids,['r1']);
 const next=await f.call({cycleKey,expectedName:'Coca Cola®',name:'Søren Muñoz'});assert.equal(next.status,200,next.error);
 for(const p of [next.state.prospects.r1,next.state.fullRoster[0]])for(const name of ['Original Player','Coca Cola®','Søren Muñoz'])assert.equal(globalThis.NZCFLCprRules.matchesName(p,name),true);
});

test('rename still rejects ambiguous or conflicting roster identities',async t=>{
 for(const conflict of ['duplicate','overall','potential','missing ratings','player ID'])await t.test(conflict,async t=>{
  const f=await fixture(t),current=await readTransactionalState(f.db);
  const row=current.fullRoster[0];row.name='Different Name';
  if(conflict==='duplicate')current.fullRoster.push({...row});
  if(conflict==='overall')row.overall++;
  if(conflict==='potential')row.potential++;
  if(conflict==='missing ratings'){delete row.overall;delete row.potential;}
  if(conflict==='player ID'){row.exportPlayerId=1;current.prospects.r1.exportPlayerId=2;}
  await writeTransactionalState(f.db,current,current);
  const before=await readTransactionalState(f.db);
  const result=await f.call({cycleKey:globalThis.NZCFLWatchlistScope.key(before)});
  assert.equal(result.status,409);assert.match(result.error,/roster identity/);
  assert.deepEqual(await readTransactionalState(f.db),before);
 });
});

test('rename retries a concurrent offer save without losing offers or overwriting another rename',async t=>{
 const f=await fixture(t);
 f.db.beforeBatch=async()=>{f.db.beforeBatch=null;const current=await readTransactionalState(f.db);current.offersByProspect.r1.push({id:'concurrent',team:'UCLA',text:'Scholarship'});await writeTransactionalState(f.db,current,current);};
 const result=await f.call();assert.equal(result.status,200,result.error);assert.equal(result.state.offersByProspect.r1.length,2);
 f.db.beforeBatch=async()=>{f.db.beforeBatch=null;const current=await readTransactionalState(f.db);current.prospects.r1.name='Other commissioner';current.fullRoster[0].name='Other commissioner';current.manualCommitOverrides.r1.name='Other commissioner';await writeTransactionalState(f.db,current,current);};
 assert.equal((await f.call({expectedName:'Coca Cola®',name:'My competing name'})).status,409);
 assert.equal((await readTransactionalState(f.db)).prospects.r1.name,'Other commissioner');
});

test('renamed players match old/new offers, imports and commitments without changing original pitches',async t=>{
 const f=await fixture(t,'cpr'),result=await f.call();assert.equal(result.status,200);
 const p=result.state.prospects.r1,row=result.state.fullRoster[0],rules=globalThis.NZCFLCprRules;
 for(const name of ['Original Player','Coca Cola®']){
  assert.equal(rules.match([row],{...p,name}),row);
  assert.equal(rules.resolveOffer([row],'USC offers QB '+name+'\nScholarship'),row);
  const state=structuredClone(result.state);state.manualCommitOverrides={};state.prospects.r1.commitTeam='';
  assert.equal(applyDiscordCommits(state,[{stage:'cpr',name,position:'QB',team:'USC'}]).updated,1);
  assert.equal(globalThis.NZCFLTransferRules.pitchWordCount('USC offers QB '+name+'\nScholarship\n'+Array(800).fill('word').join(' '),p),800);
 }
 const metadata=extractCprMetadata({gameAttributes:{season:2064},teams:[],players:[{pid:123,firstName:'Original',lastName:'Player',ratings:[{pos:'QB',ovr:50,pot:70}]}]},[row]);
 assert.equal(metadata.matches[0].name,'Coca Cola®');assert.equal(metadata.matches[0].exportPlayerId,123);
 assert.throws(()=>rules.resolveOffer([row,{...row,rank:2,name:'Original Player',previousNames:[]}],'USC offers QB Original Player\nScholarship'),/More than one/);
});
