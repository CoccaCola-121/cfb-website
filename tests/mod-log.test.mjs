import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {signSession} from '../functions/_lib/auth.js';
import {ensureModLog} from '../functions/_lib/mod-log.js';
import {onRequestGet} from '../functions/api/admin/mod-log.js';

async function fixture(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const prepare=(query,values=[])=>({
    bind(...args){return prepare(query,args);},
    run(){return sql.prepare(query).run(...values);},
    all(){return {results:sql.prepare(query).all(...values)};}
  });
  const env={LEAGUE_DB:{prepare},SESSION_SECRET:'test',AUTH_KV:{get:async key=>{
    const id=key.split(':').at(-1);
    return {discordId:id,accessLevel:id,team:'UCLA'};
  }}};
  await ensureModLog(env);
  const insert=sql.prepare('INSERT INTO moderation_log (at,actor,action,details,status) VALUES (?,?,?,?,?)');
  const add=(id,action,details=[],name=id,status='completed')=>insert.run(
    Date.now(),JSON.stringify({id,name,team:'UCLA',role:'moderator'}),action,JSON.stringify(details),status
  ).lastInsertRowid;
  async function read(params={},role='moderator'){
    const cookie=role?'nzcfl_session='+await signSession(env,{discordId:role}):'';
    const request=new Request('https://example.test/api/admin/mod-log?'+new URLSearchParams(params),{headers:{cookie}});
    const response=await onRequestGet({env,request});
    return {status:response.status,cache:response.headers.get('cache-control'),...await response.json()};
  }
  return {add,read};
}

test('log filters use the entire history, keep the most recent name and paginate combined matches',async t=>{
  const {add,read}=await fixture(t);
  const id='123456789012345678', action='Renamed player';
  const oldest=add('former','Archived recruiting cycle',[],'Former mod');
  const matching=[];
  for(let i=0;i<53;i++){
    matching.unshift(add(id,action,['Player '+i],i<40?'Former name':'Current name',i===52?'failed':'completed'));
    add('other',action,[],'Another mod');
    add(id,'Opened offers',[],'Current name');
  }
  const page=await read();
  assert.equal(page.status,200);
  assert.equal(page.cache,'private, no-store');
  assert.equal(page.entries.length,50);
  assert.deepEqual(page.filters.moderators,[{id:'other',name:'Another mod'},{id,name:'Current name'},{id:'former',name:'Former mod'}]);
  assert.deepEqual(page.filters.actions,['Archived recruiting cycle','Opened offers',action]);
  assert.deepEqual((await read({moderator:'former'})).entries.map(e=>e.id),[oldest]);
  assert.deepEqual((await read({action:'Archived recruiting cycle'})).entries.map(e=>e.id),[oldest]);
  const filters={moderator:id,action};
  const first=await read(filters,'commissioner');
  assert.equal(first.entries[0].status,'failed');
  assert.deepEqual(first.filters,page.filters);
  assert.equal(first.next,matching[49]);
  const second=await read({...filters,before:first.next});
  assert.deepEqual([...first.entries,...second.entries].map(e=>e.id),matching);
  assert.equal(second.next,null);
  assert.deepEqual((await read({moderator:'other',action:'Opened offers'})).entries,[]);
});

test('filters and pagination respect legacy hidden actions and normalize old settings saves',async t=>{
  const {add,read}=await fixture(t);
  const old='Published league changes',action='Updated league settings';
  const visible=add('old',old,['currentWeek: 4 → 5']);
  for(let i=0;i<56;i++)add('hidden',old,['Changed offer: UCLA → Recruit (rescinded, rescindedAt)']);
  add('hidden',old,['conditionalRescinds: none → [{"team":"UCLA"}]']);
  add('other','League save attempt',['Skipped save']);
  const latest=add('current',action,['Opened offers']);
  const page=await read({action});
  assert.deepEqual(page.filters.actions,[action]);
  assert.deepEqual(page.filters.moderators.map(m=>m.id),['current','old']);
  assert.deepEqual(page.entries.map(e=>e.id),[latest,visible]);
  assert.equal(page.entries[1].action,action);
  assert.deepEqual(page.entries[1].details,['Current week: 4 → 5']);
  assert.equal(page.next,null);
  assert.deepEqual((await read({moderator:'hidden'})).entries,[]);
});

test('moderator choices and entries are private even when requesting a filtered page',async t=>{
  const {add,read}=await fixture(t);
  add('someone','Closed offers');
  for(const role of ['coach','']){
    const result=await read({action:'Closed offers'},role);
    assert.equal(result.status,403);
    assert.equal(result.filters,undefined);
    assert.equal(result.entries,undefined);
  }
});
