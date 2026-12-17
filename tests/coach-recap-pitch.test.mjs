import test from 'node:test';
import assert from 'node:assert/strict';
import '../auto-commits.js';
import '../offer-amendments.js';
import '../cpr-rules.js';
import '../hs-pitch-library.js';
import '../transfer-rules.js';
import '../visit-rules.js';
import '../coach-recap.js';
import '../pitch-checker.js';

const recap=globalThis.NZCFLCoachRecap, checker=globalThis.NZCFLPitchChecker;
const player={id:'r512',rank:512,name:"Andre O'Neil",position:'QB',rating:'38/70'};
const clean="Alabama offers #512 Andre O'Neil 38/70 QB\n\nScholarship";
const check=(text,p=player,stage='hs',offers=[])=>checker.check({text,team:'Alabama',prospect:p,state:{recruitingStage:stage,currentWeek:4,offersByProspect:{[p.id]:offers}}});

test('checker accepts generated HS offers, markdown, visit counters, pitchless walk-ons and free prose without evaluating promises',()=>{
  const p={...player,values:{campus:1,location:.9,coach:.7}};
  const library={paragraphs:{campus:'I promise playing time.',location:'I promise playing time.',coach:'I promise playing time.'}};
  const hs=globalThis.NZCFLHSPitchLibrary;
  for(const text of [clean,hs.build('Alabama',p,library,'scholarship',{},{coach:true,campus:true,week:5}).text,
    hs.buildPitchless('Alabama',p).text,clean.replace('Scholarship','**Walk-On**\r\nCampus Visit (1/17) Week 4 vs. USC\r\nYou can earn a scholarship later.')]){
    assert.deepEqual(check(text).flags,[],text);
  }
  const result=check(clean.replace('Scholarship','WO'));
  assert.equal(result.type,'Walk-on');
  assert.deepEqual(check('Alabama offers QB Andre O’Neil\nScholarship\nHello!',p,'transfer').flags,[]);
  assert.deepEqual(check('Alabama offers #512 Andre O\u2019Neil\nScholarship',p).flags,[]);
});

test('checker identifies header and formatting mistakes without editing the draft',()=>{
  const text="Georgia offers #45 Miles Fox\nWalk-On\nScholarship\nCoach:\nCoach:\n{{Dropdown 3}}\nCampus Visit Week 1";
  const before=structuredClone(player);
  const flags=check(text).flags.join(' ');
  for(const re of [/school/,/#512/,/name/,/Multiple/,/dropdown/,/empty/,/twice/,/week 4/,/Move visit/])assert.match(flags,re);
  assert.deepEqual(before,player);
  assert.match(check("Alabama offers Andre O'Neil\nWalk-On").flags.join(' '),/number/);
  assert.match(check('No heading').flags.join(' '),/header/);
  assert.match(check(clean.replace('Scholarship','')).flags.join(' '),/own line/);
  assert.match(check(clean+'\nAlabama offers #512 Another Recruit').flags.join(' '),/one offer/);
  assert(check('  ').empty);
});

test('scholarship checks follow HS rank, transfer, CPR eligibility and word limits',()=>{
  const walk=clean.replace('Scholarship','Walk-On');
  assert.match(check(walk,{...player,rank:500}).flags.join(' '),/1–500/);
  assert.equal(check(walk.replace('#512','#501'),{...player,rank:501}).flags.length,0);
  assert.match(check(walk,player,'transfer').flags.join(' '),/requires a scholarship/);
  assert.equal(check(walk,player,'cpr').flags.length,0);
  for(const extra of [{everScholarship:true},{overall:45},{offerMode:'pitch'}])
    assert.match(check(walk,{...player,...extra},'cpr').flags.join(' '),/requires a scholarship/);
  assert.match(check(walk,player,'cpr',[{text:'Scholarship'}]).flags.join(' '),/requires a scholarship/);
  assert.equal(check(walk,player,'cpr',[{text:'Scholarship',rescinded:true}]).flags.length,0);
  assert.match(check(clean+'\n'+'word '.repeat(801),player,'transfer').flags.join(' '),/800/);
});

test('scholarship flags account for remaining capacity, and skip walk-ons and unavailable counts',()=>{
  const state={recruitingStage:'hs',scholarshipCapacity:{stage:'hs',sourceColumn:'D',teams:{alabama:{open:0}}},bucksRemaining:{alabama:0}};
  const flags=text=>checker.check({state,team:'Alabama',prospect:player,text}).flags;
  assert.match(flags(clean).join(' '),/no scholarships left/);
  assert.deepEqual(flags(clean.replace('Scholarship','Walk-On')),[]);
  state.bucksRemaining.alabama=1;
  assert.deepEqual(flags(clean),[]);
  state.scholarshipCapacity.teams={};
  assert.deepEqual(flags(clean),[]);
});

function board(){
  return {recruitingStage:'hs',prospects:{
    a:{name:'A',rank:25,commitTeam:'Alpha',commitType:'walkon'},
    b:{name:'B',rank:7,commitTeam:'Beta',commitSource:{timestamp:'2026-01-01T01:00:00Z'}},
    c:{name:'C',rank:26,commitTeam:'Alpha'},
    d:{name:'D',rank:20,commitTeam:'Alpha'},
    e:{name:'E',rank:87}
  },offersByProspect:{e:[
    {team:'Beta',text:'Scholarship',createdAt:100,editHistory:[{editedAt:300,changes:['Offer type: Walk-On → Scholarship']}],rescinded:true,rescindedAt:400},
    {team:'Gamma',text:'Walk-On',createdAt:200},
    {team:'Delta',text:'Scholarship',createdAt:201},
    {team:'Alpha',text:'Scholarship',createdAt:250}
  ]}};
}
test('wins and league cards count new team assignments, including untimed imports, with five stars only for HS ranks 1–25',()=>{
  const state=board(),before=structuredClone(state);
  const baseline={at:200,commits:{d:'alpha',c:'beta'}};
  const feed=recap.collect(state,'Alpha',['b'],baseline);
  assert.deepEqual(feed.wins.map(r=>r.id),['a','c']);
  assert.equal(feed.wins[0].action,'Walk-on');
  assert.deepEqual(feed.stars.map(r=>r.id),['b','a']);
  assert.deepEqual(feed.watch.map(r=>r.action),['Committed to Beta']);
  assert.deepEqual(recap.collect(state,'Alpha',[],null).wins.map(r=>r.id),['d','a','c']);
  assert.deepEqual(state,before);
  for(const recruitingStage of ['transfer','cpr'])assert.deepEqual(recap.collect({...state,recruitingStage},'Alpha',['a'],baseline).stars,[]);
});

test('watchlist shows only flagged players, reconstructs upgrades without duplicating the original offer, and filters by cutoff',()=>{
  const state=board();
  assert.deepEqual(recap.collect(state,'Alpha',['e'],{at:200,commits:{}}).watch.map(r=>r.action),
    ['Beta withdrew its offer','Beta upgraded to scholarship','Delta offered a scholarship']);
  assert.deepEqual(recap.collect(state,'Alpha',['e'],null).watch.slice(-2).map(r=>r.action),
    ['Gamma offered a walk-on spot','Beta offered a walk-on spot']);
  assert.deepEqual(recap.collect(state,'Alpha',[],null).watch,[]);
  assert.deepEqual(recap.collect(state,'Alpha',['e'],{at:400,commits:{}}).watch,[]);
});
