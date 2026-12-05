import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {archivePayload,writeArchive} from '../functions/_lib/archives.js';
import {offerCoachId,stampOfferCoaches,attributeArchiveCoaches,personalArchive,coachNames} from '../functions/_lib/coach-history.js';
import {onRequestGet} from '../functions/api/my-commits/history.js';
import {onRequestPut} from '../functions/api/league/state.js';
import {signSession} from '../functions/_lib/auth.js';

const A='111111111111111111',B='222222222222222222',C='333333333333333333';
function database(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 const statement=(query,args=[])=>({query,args,bind(...values){return statement(query,values);},async all(){return {results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args);},async run(){return {meta:sql.prepare(query).run(...args)};}});
 return {prepare:statement,async batch(rows){sql.exec('BEGIN');try{const result=rows.map(s=>({meta:sql.prepare(s.query).run(...s.args)}));sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
}
function fixture(t){
 const users={
  [A]:{discordId:A,team:'Arizona',displayName:'New Coach Name',coachNames:['Original Coach']},
  [B]:{discordId:B,team:'Michigan State',displayName:'Other Coach',coachNames:['Shared Name']},
  [C]:{discordId:C,team:'',displayName:'Shared Name'},
 };
 const env={LEAGUE_DB:database(t),SESSION_SECRET:'test',AUTH_KV:{get:async key=>users[key.replace('discord:user:','')] || null,list:async()=>({keys:Object.keys(users).map(id=>({name:'discord:user:'+id})),list_complete:true})}};
 const call=async(cycle,id=A,extra='')=>{
  const response=await onRequestGet({env,request:new Request('https://test/api/my-commits/history'+(cycle?'?cycle='+cycle+extra:extra),{headers:id?{cookie:'nzcfl_session='+await signSession(env,{discordId:id})}:{}})});
  return {status:response.status,headers:response.headers,data:await response.json()};
 };
 return {env,users,call};
}
function payload(){
 const prospects={},offers={};
 const add=(id,team,records)=>{prospects[id]={id,name:'Player '+id,position:'QB',commitTeam:team};offers[id]=records;};
 add('p1','Michigan State',[{id:'o_'+A+'_request',team:'Michigan State',coach:'Old Name',text:'Scholarship',promises:[{text:'Starter'}]}]);
 add('p2','USC',[{team:'USC',coachDiscordId:A,coach:'Renamed Coach',text:'Scholarship'}]);
 add('p3','Michigan State',[{team:'Michigan State',coachDiscordId:B,coach:'Other Coach',text:'Scholarship'}]);
 add('p4','UCLA',[{team:'UCLA',coach:'Original Coach',text:'Scholarship'}]);
 add('p5','Army',[{team:'Army',coach:'Shared Name',text:'Scholarship'}]);
 add('p6','Georgia',[{team:'Arizona',coachDiscordId:A},{team:'Georgia',coachDiscordId:B}]);
 add('p7','USC',[{team:'USC',coachDiscordId:A,rescinded:true,text:'Original winning pitch'}]);
 add('p8','',[{team:'Arizona',coachDiscordId:A}]);
 add('p9','Army',[{team:'Army',coachDiscordId:A,rescinded:true},{team:'Army',coachDiscordId:B,text:'Active offer'}]);
 return {prospects,offers};
}
const playerIds=result=>result.data.schools.flatMap(s=>s.commits.map(p=>p.id)).sort();

test('personal history follows original coach across schools and never follows current team ownership',async t=>{
 const f=fixture(t),snapshot=payload();
 await writeArchive(f.env.LEAGUE_DB,{season:2064,stage:'hs',sourceVersion:1,payload:snapshot});
 const result=await f.call('2064-hs');assert.equal(result.status,200);assert.equal(result.data.ownerId,A);
 assert.deepEqual(playerIds(result),['p1','p2','p4','p7']);assert.equal(result.data.total,4);
 assert.deepEqual(result.data.schools.map(s=>s.team),['Michigan State','UCLA','USC']);
 assert.match(result.headers.get('cache-control'),/private, no-store/);
 assert.deepEqual(result.data.schools[0].commits[0].offers[0].promises,[{text:'Starter'}]);
 f.users[A].team='';f.users[A].displayName='Another rename';f.users[A].coachNames=[];
 f.users[B].team='UCLA';
 assert.deepEqual(playerIds(await f.call('2064-hs')),['p1','p2','p4','p7']);
 assert.deepEqual(playerIds(await f.call('2064-hs',B)),['p3','p6','p9']);
 assert.deepEqual(playerIds(await f.call('2064-hs',A,'&coachId='+B)),['p1','p2','p4','p7']);
 const stored=await f.env.LEAGUE_DB.prepare('SELECT content FROM recruiting_archive_chunks WHERE archive_id=? ORDER BY part').bind('2064-hs').all();
 assert.deepEqual(JSON.parse(stored.results.map(r=>r.content).join('')),snapshot,'Reading personal history must not change the archived snapshot');
});

test('history requires authentication and handles empty, invalid and removed cycles',async t=>{
 const f=fixture(t);
 assert.equal((await f.call('',null)).status,401);
 assert.deepEqual((await f.call('')).data.archives,[]);
 assert.equal((await f.call('2064-unknown')).status,400);
 await writeArchive(f.env.LEAGUE_DB,{season:2063,stage:'hs',sourceVersion:1,payload:payload()});
 await writeArchive(f.env.LEAGUE_DB,{season:2064,stage:'transfer',sourceVersion:2,payload:payload()});
 assert.deepEqual((await f.call('')).data.archives.map(a=>a.id),['2064-transfer','2063-hs']);
 assert.equal((await f.call('2060-hs')).status,404);
});

test('archived high school commits use numeric saved ranks, recover legacy ranks, then fall back to overall',async t=>{
 const {env,call}=fixture(t);
 const players=[
  {id:'r40',name:'Alpha',rank:0,rating:'60/80'},
  {id:'r10',name:'Beta',rating:'50/70'},
  {id:'r2',name:'Zulu',rating:'40/60'},
  {id:'r99',name:'Explicit rank',rank:'5',rating:'80/90'},
  {id:'legacy-low',name:'A lower overall',rating:'32/99'},
  {id:'legacy-high',name:'Z higher overall',rating:'48/55'},
  {id:'legacy-numeric',name:'Numeric overall',overall:42,rating:'30/60'},
  {id:'legacy-blank',name:'A missing rating',rating:''},
  {id:'legacy-invalid',name:'B invalid rating',rating:'unknown'},
 ];
 const snapshot={prospects:Object.fromEntries(players.map(p=>[p.id,{...p,position:'QB',commitTeam:'USC'}])),offers:Object.fromEntries(players.map(p=>[p.id,[{team:'USC',coachDiscordId:A,text:'Scholarship'}]]))};
 const before=structuredClone(snapshot);
 await writeArchive(env.LEAGUE_DB,{season:2063,stage:'hs',sourceVersion:1,payload:snapshot});
 const result=await call('2063-hs');assert.equal(result.status,200);
 const commits=result.data.schools[0].commits;
 assert.deepEqual(commits.map(p=>p.id),['r2','r99','r10','r40','legacy-high','legacy-numeric','legacy-low','legacy-blank','legacy-invalid']);
 assert.deepEqual(commits.slice(0,4).map(p=>p.rank),[2,5,10,40]);
 assert.deepEqual(snapshot,before);
 const stored=await env.LEAGUE_DB.prepare('SELECT content FROM recruiting_archive_chunks WHERE archive_id=? ORDER BY part').bind('2063-hs').all();
 assert.deepEqual(JSON.parse(stored.results.map(r=>r.content).join('')),before,'Rank recovery must not rewrite the archive');
});

for(const stage of ['cpr','transfer'])test(stage+' history does not treat roster IDs as high school ranks',async t=>{
 const {env,call}=fixture(t);
 const snapshot={prospects:{r20:{id:'r20',name:'Alpha',commitTeam:'USC',rating:'40/60'},r2:{id:'r2',name:'Zulu',commitTeam:'USC',rating:'80/90'}},offers:{r20:[{team:'USC',coachDiscordId:A}],r2:[{team:'USC',coachDiscordId:A}]}};
 await writeArchive(env.LEAGUE_DB,{season:2064,stage,sourceVersion:1,payload:snapshot});
 const result=await call('2064-'+stage);
 assert.deepEqual(result.data.schools[0].commits.map(p=>p.id),['r20','r2']);
 assert.equal(result.data.schools[0].commits[0].rank,undefined);
});

test('new archives keep stable offer identity and only resolve unique legacy coach names',async t=>{
 const {env}=fixture(t),input=payload();
 const state={prospects:input.prospects,offersByProspect:input.offers};
 const before=structuredClone(state),archived=await attributeArchiveCoaches(env,archivePayload(state));
 assert.equal(archived.offers.p1[0].coachDiscordId,A);assert.equal(archived.offers.p1[0].id,'o_'+A+'_request');
 assert.equal(archived.offers.p4[0].coachDiscordId,A);
 assert.equal(archived.offers.p5[0].coachDiscordId,'','Duplicate historical names must not be guessed');
 assert.deepEqual(state,before);assert.equal(offerCoachId({id:'o_random'}),'');
 assert.deepEqual(coachNames({username:'Name',displayName:' NAME ',coachNames:['Prior Name']}),['name','prior name']);
});

test('legacy state saves stamp authenticated ownership and preserve the original coach after takeover',()=>{
 const old={id:'legacy',team:'Michigan State',coachDiscordId:A,text:'Keep pitch'};
 const previous={offersByProspect:{p1:[old]},unmatched:[{id:'unmatched',team:'Michigan State',coachDiscordId:A}]};
 const incoming={offersByProspect:{p1:[{...old,coachDiscordId:B}],p2:[{id:'new',team:'Michigan State',coachDiscordId:A}],p3:[{id:'unmatched',team:'Michigan State',coachDiscordId:B}],p4:[{id:'other-team',team:'USC',coachDiscordId:B}]}};
 stampOfferCoaches(previous,incoming,{discordId:B,team:'Michigan State'});
 assert.equal(incoming.offersByProspect.p1[0].coachDiscordId,A);assert.equal(incoming.offersByProspect.p2[0].coachDiscordId,B);
 assert.equal(incoming.offersByProspect.p3[0].coachDiscordId,A);assert.equal(incoming.offersByProspect.p4[0].coachDiscordId,undefined);
 assert.deepEqual(previous.offersByProspect.p1[0],old);
});

test('verified account replacements can retain old history without crediting a new coach at the same team',()=>{
 const original=personalArchive(payload(),{discordId:A});
 const replacement=personalArchive(payload(),{discordId:'444444444444444444',coachHistoryIds:[A]});
 assert.deepEqual(replacement,original);
 assert.deepEqual(personalArchive(payload(),{discordId:'444444444444444444',team:'Michigan State'}),[]);
});

test('saving a transfer offer records its authenticated coach without altering existing offers',async()=>{
 const old={id:'old-offer',team:'USC',coachDiscordId:B,text:'USC offers QB Player\nScholarship\nOriginal pitch.'};
 const state={recruitingStage:'transfer',updatedAt:1,prospects:{p:{id:'p',name:'Player',position:'QB'}},offersByProspect:{p:[old]},removedPlayers:{}};
 const records=new Map([['league:state',state],['discord:user:'+A,{discordId:A,team:'Michigan State'}]]);
 const env={SESSION_SECRET:'test',AUTH_KV:{get:async key=>structuredClone(records.get(key)||null),put:async(key,value)=>records.set(key,JSON.parse(value))}};
 const incoming=structuredClone(state);
 incoming.offersByProspect.p.push({id:'new-offer',team:'Michigan State',coachDiscordId:B,text:'Michigan State offers QB Player\nScholarship\nI promise you will start.'});
 const response=await onRequestPut({env,waitUntil(){},request:new Request('https://test/api/league/state',{method:'PUT',headers:{cookie:'nzcfl_session='+await signSession(env,{discordId:A}),'content-type':'application/json'},body:JSON.stringify({state:incoming,expectedUpdatedAt:1})})});
 assert.equal(response.status,200,await response.clone().text());
 const saved=(await response.json()).state.offersByProspect.p;
 assert.deepEqual(saved[0],old);
 assert.equal(saved[1].coachDiscordId,A);
 assert.equal(saved[1].text,incoming.offersByProspect.p[1].text);
});
