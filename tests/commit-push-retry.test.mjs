import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {onRequestPost as push} from '../functions/api/commits/push.js';
import {initializeTransactionalState,readTransactionalState,writeTransactionalState} from '../functions/_lib/transactional-state.js';

async function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec(fs.readFileSync(new URL('../migrations/0001-league-storage.sql',import.meta.url),'utf8'));
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};}});
 const db={prepare:statement,beforeBatch:null,async batch(rows){await db.beforeBatch?.();sql.exec('BEGIN');try{const results=rows.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const player={id:'r53',rank:53,name:'Roland Young',position:'OL'};
 const seed={updatedAt:1,recruitingStage:'hs',watchlistCycleId:'push-test',fullRoster:[player],prospects:{r53:player},offersByProspect:{r53:[{id:'existing',team:'UCLA',text:'Scholarship',promises:[{text:'Keep this promise.'}]}]},conditionalRescinds:[]};
 await initializeTransactionalState(db,seed);
 const env={LEAGUE_DB:db,AUTH_KV:{get:async()=>null},COMMIT_SYNC_SECRET:'fixture-secret',DISCORD_GUILD_ID:'guild',DISCORD_COMMIT_CHANNEL_ID:'channel'};
 const call=async(content='#53 Roland Young (OL) commits to UCLA',secret='fixture-secret')=>{
  const response=await push({env,waitUntil(){},request:new Request('https://test/api/commits/push',{method:'POST',headers:{'content-type':'application/json','x-commit-sync-secret':secret},body:JSON.stringify({message:{id:'message',content,timestamp:'2026-12-14T02:00:00Z',channel_id:'channel',guild_id:'guild'}})})});
  return {status:response.status,...await response.json()};
 };
 return {db,seed,call};
}

test('live commitment retries a conflicting offer save instead of losing the commit or new offer',async t=>{
 const f=await fixture(t);
 f.db.beforeBatch=async()=>{f.db.beforeBatch=null;const state=await readTransactionalState(f.db);state.offersByProspect.r53.push({id:'concurrent',team:'USC',text:'Scholarship',promises:[{text:'New promise.'}]});await writeTransactionalState(f.db,state,state);};
 const result=await f.call();assert.equal(result.status,200,result.error);assert.equal(result.updated,1);
 const saved=await readTransactionalState(f.db);assert.equal(saved.prospects.r53.commitTeam,'UCLA');assert.equal(saved.prospects.r53.commitSource.messageId,'message');
 assert.deepEqual(saved.offersByProspect.r53[0],f.seed.offersByProspect.r53[0]);assert.equal(saved.offersByProspect.r53[1].id,'concurrent');
 const again=await f.call();assert.equal(again.updated,0);assert.equal(again.unchanged,1);
 assert.deepEqual((await readTransactionalState(f.db)).offersByProspect,saved.offersByProspect);
});

test('commit retry stops if the class changes during the save',async t=>{
 const f=await fixture(t);
 f.db.beforeBatch=async()=>{f.db.beforeBatch=null;const state=await readTransactionalState(f.db);state.watchlistCycleId='next-class';await writeTransactionalState(f.db,state,state);};
 const result=await f.call();assert.equal(result.status,409);assert.match(result.error,/class changed/);
 assert.equal((await readTransactionalState(f.db)).prospects.r53.commitTeam,undefined);
});

test('live season-end updates also retry without losing concurrent offers',async t=>{
 const f=await fixture(t);
 f.db.beforeBatch=async()=>{f.db.beforeBatch=null;const state=await readTransactionalState(f.db);state.offersByProspect.r53.push({id:'concurrent',team:'USC',text:'Scholarship'});await writeTransactionalState(f.db,state,state);};
 const result=await f.call('End of 2065 HS Recruiting');assert.equal(result.status,200);assert.equal(result.seasonEnded.season,'2065');
 const saved=await readTransactionalState(f.db);assert.equal(saved.commitSeasonEnded.stage,'hs');assert.equal(saved.offersByProspect.r53.length,2);
});

test('unauthorized pushes and storage failures do not report a successful commitment',async t=>{
 const f=await fixture(t);assert.equal((await f.call(undefined,'wrong')).status,403);
 f.db.beforeBatch=()=>{throw Error('Storage unavailable');};
 assert.equal((await f.call()).status,503);assert.deepEqual(await readTransactionalState(f.db),f.seed);
});
