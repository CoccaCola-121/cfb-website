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
    ['Beta rescinded its offer','Beta upgraded to scholarship','Delta offered a scholarship']);
  assert.deepEqual(recap.collect(state,'Alpha',['e'],null).watch.slice(-2).map(r=>r.action),
    ['Gamma offered a walk-on spot','Beta offered a walk-on spot']);
  assert.deepEqual(recap.collect(state,'Alpha',[],null).watch,[]);
  assert.deepEqual(recap.collect(state,'Alpha',['e'],{at:400,commits:{}}).watch,[]);
});

test('watchlist groups team batches before recruit updates and keeps every event exactly once',()=>{
  const events=[
    {kind:'rescind',id:'a',team:'Alpha',at:9005,mass:true},
    {kind:'rescind',id:'b',team:'Beta',at:9005,mass:true},
    {kind:'rescind',id:'c',team:'ALPHA',at:9002,mass:true},
    {kind:'commit',id:'b',team:'Gamma',at:8000},
    {kind:'upgrade',id:'b',team:'Beta',at:7000},
    {kind:'offer',id:'b',team:'Beta',at:6200},
    {kind:'rescind',id:'d',team:'Alpha',at:5000,mass:true},
    {kind:'offer',id:'a',team:'Gamma',at:4100,request:'bulk'},
    {kind:'offer',id:'b',team:'Gamma',at:4000,request:'bulk'},
    {kind:'rescind',id:'e',team:'Gamma',at:3000},
    {kind:'rescind',id:'f',team:'Gamma',at:3000}
  ];
  const grouped=recap.groupWatch(events);
  assert.deepEqual(grouped.map(r=>r.group || r.kind),['school','player','commit','rescind','school','school']);
  assert.deepEqual(grouped[0].items.map(r=>r.id),['a','c']);
  assert.deepEqual(grouped[1].items.map(r=>r.kind),['rescind','upgrade','offer']);
  assert.deepEqual(grouped.flatMap(r=>r.items || [r]).sort((a,b)=>events.indexOf(a)-events.indexOf(b)),events);
});

test('watchlist groups only the visible part of a batch and handles large classes',()=>{
  const state=board();
  for(const id of ['a','b','c','d']){
    state.offersByProspect[id]=[{team:'Beta',createdAt:1,text:'Scholarship',rescinded:true,
      rescindReason:'Mass rescind',rescindedAt:id==='d'?100:101}];
  }
  const watch=recap.collect(state,'Alpha',['a','c','d'],{at:100,commits:{a:'alpha',c:'alpha',d:'alpha'}}).watch;
  assert.deepEqual(recap.groupWatch(watch)[0].items.map(e=>e.id),['a','c']);
  const many=Array.from({length:1153},(_,i)=>({id:'r'+i,team:'School',kind:'rescind',mass:true,at:70}));
  assert.equal(recap.groupWatch(many).length,1);
  assert.equal(recap.groupWatch(many)[0].items.length,1153);
});

test('activity search matches player and school names and abbreviations within the selected event type',()=>{
  const state=board();
  state.prospects.e.name="Hércules O’Neil";
  state.prospects.e.previousNames=['Old Name'];
  const brand=team=>team==='Beta'?{region:'Beta State',displayName:'Beta State Bears',abbrev:'BSU'}:null;
  const events=recap.collect(state,'Alpha',['b','e'],null).watch;
  const search=(kind,query)=>recap.filterWatch(events,state,brand,kind==='all'?[]:[kind],query);
  assert.equal(search('all','  '),events);
  assert.deepEqual(search('commit','beta').map(r=>r.id),['b']);
  assert.deepEqual(search('offer','BSU').map(r=>r.id),['e']);
  assert.deepEqual(search('upgrade','  hercules   O\'Neil ').map(r=>r.team),['Beta']);
  assert.deepEqual(search('rescind','bears').map(r=>r.id),['e']);
  assert.deepEqual(search('all','old name bsu').map(r=>r.kind),['rescind','upgrade','offer']);
  assert.deepEqual(search('all','missing school'),[]);
  assert.deepEqual(search('commit','hercules'),[]);
  const combined=recap.filterWatch(events,state,brand,['commit','upgrade','rescind'],'BSU');
  assert.deepEqual(combined,events.filter(e=>e.team==='Beta' && e.kind!=='offer'));
  assert.deepEqual(recap.filterWatch(events,state,brand,['offer','upgrade'],'Hercules BSU')
    .map(e=>e.kind),['upgrade','offer']);
});

test('watchlist keeps the original rescind and reports a restored offer only once',()=>{
  const state=board();
  state.offersByProspect.e=[{team:'Beta',text:'Scholarship',createdAt:10,requestId:'initial',
    editHistory:[{editedAt:30,restoredRescind:{at:20,kind:'scholarship',reason:'Mass rescind'}}]}];
  const events=recap.collect(state,'Alpha',['e']).watch;
  assert.deepEqual(events.map(e=>[e.kind,e.at]),[['offer',30],['rescind',20],['offer',10]]);
  assert.equal(events[1].mass,true);
  assert.equal(events[0].request,undefined);
  assert.match(events[0].action,/restored its scholarship offer/);
  assert.equal(recap.collect(state,'Alpha',['e'],{at:25}).watch.length,1);
});

test('each expanded recap list replaces all previews and renders each commitment once',()=>{
  const state=board();
  state.prospects.f={name:'Frank',rank:12,commitTeam:'Beta'};
  for (const expanded of ['wins','watch','stars']){
    const html=recap.render({state,team:'Alpha',watchlist:['a','b','c','d'],watchReady:true,
      recap:{expanded},brand:()=>null,escape:String});
    assert.doesNotMatch(html,/rb-recap-card/);
    assert.equal(html.match(/data-recap="close"/g).length,1);
    assert.equal(html.match(/data-open-prospect="a"/g).length,1);
    assert.equal(html.match(/data-recap="focus-/g).length,3);
    assert.ok(html.includes(`data-recap="focus-${expanded}" aria-pressed="true"`));
  }
});

test('filtered watchlist results regroup only matching activity, with the same expansion keys during live search and full renders',()=>{
  const state=board(),brand=()=>null,escape=text=>String(text).replaceAll('"','&quot;');
  for(const id of ['a','b','c']){
    state.offersByProspect[id]=[{team:'Beta',createdAt:1,text:'Scholarship',rescinded:true,rescindedAt:100,rescindReason:'Mass rescind'}];
  }
  state.prospects.a.name='Miles Fox';state.prospects.b.name='Miles Hill';
  for(const watchOnly of [true,false]){
    const prefs={expanded:'watch',watchKinds:['rescind','upgrade'],watchQuery:'Miles',openGroups:new Set()};
    const render=resultsOnly=>recap.render({state,brand,escape,watchlist:['a','b','c'],team:'Alpha',watchReady:true,watchOnly,resultsOnly,recap:prefs});
    const results=render(true);
    const html=render(false);
    for(const kind of ['all','offer','commit','upgrade','rescind']){
      assert.ok(html.includes(`data-activity-kind="${kind}" aria-pressed="${prefs.watchKinds.includes(kind)}"`));
    }
    assert.match(results,/Rescinded 2 offers/);
    assert.match(results,/2 of 9 updates in 1 entry/);
    const key=results.match(/data-bundle="([^"]+)"/)[1].replaceAll('&quot;','"');
    prefs.openGroups.add(key);
    const opened=render(false).split('id="rb-activity-results">')[1];
    assert.match(opened,/Miles Fox/);assert.match(opened,/Miles Hill/);
    assert.doesNotMatch(opened,/data-open-prospect="c"/);
    prefs.watchQuery='Fox';
    assert.match(render(true),/Beta rescinded its offer/);
    assert.doesNotMatch(render(true),/data-bundle=/);
    prefs.watchQuery='Other';
    assert.match(render(true),/No matching activity/);
  }
});

test('watchlist pagination uses filtered page counts, including the short last page',()=>{
  const state=board();
  const watchlist=Array.from({length:48},(_,rank)=>{
    const id='p'+rank;
    state.prospects[id]={id,name:'Player '+rank,rank:rank+1,commitTeam:rank<31?'Beta':'Delta'};
    return id;
  });
  for(const watchOnly of [false,true]){
    const prefs={expanded:'watch',watchKinds:['commit'],watchQuery:'Beta',page:0};
    const render=()=>recap.render({state,team:'Alpha',watchlist,watchReady:true,watchOnly,recap:prefs,
      brand:()=>null,escape:String}).split('id="rb-activity-results">')[1];
    const first=render();
    assert.match(first,/data-recap="first" data-page="0" disabled/);
    assert.match(first,/data-recap="prev" data-page="0" disabled/);
    assert.match(first,/data-recap="next" data-page="1">Next/);
    assert.match(first,/data-recap="last" data-page="2">Last/);
    assert.match(first,/data-page-count="3"[^>]*value="1"> \/ 3/);
    prefs.page=2;
    const last=render();
    assert.match(last,/data-open-prospect="p30"/);
    assert.equal(last.match(/data-open-prospect=/g).length,1);
    assert.match(last,/data-page-count="3"[^>]*value="3"> \/ 3/);
    assert.match(last,/data-recap="first" data-page="0">First/);
    assert.match(last,/data-recap="next" data-page="2" disabled/);
    assert.match(last,/data-recap="last" data-page="2" disabled/);
    prefs.watchQuery='Player 30';
    assert.doesNotMatch(render(),/rb-recap-pages/);
  }
});

test('conditional history includes personal rescinds by rule and time, independent of flags and current rules',()=>{
  const state=board();
  state.conditionalRescinds=[{id:'known',team:'Alpha',name:'Receiver limit'},{id:'unused',team:'Alpha',lastTriggeredAt:502}];
  const base={team:'Alpha',text:'Scholarship',rescinded:true,conditionalRescindRuleId:'known'};
  state.offersByProspect={
    a:[{...base,rescindedAt:300},{...base,team:'Beta',rescindedAt:600}],
    b:[{...base,rescindedAt:200},{...base,rescinded:false,rescindedAt:900}],
    c:[{...base,rescindedAt:400},{...base,conditionalRescindRuleId:'',rescindReason:'Mass rescind',rescindedAt:401}],
    d:[{team:'ALPHA',text:'Walk-On',rescinded:true,rescindedAt:500,rescindReason:'Conditional rescind: Previous rule'}]
  };
  const current=recap.conditionalActivity(state,'Alpha',{at:200});
  assert.equal(current.count,3);
  assert.deepEqual(current.rules.map(r=>r.name),['Previous rule','Receiver limit']);
  assert.deepEqual(current.rules[1].items.map(r=>r.id),['c','a']);
  assert.equal(current.rules[0].items[0].action,'Walk-on rescinded');
  assert.equal(recap.conditionalActivity(state,'Alpha',null).count,4);
  assert.equal(recap.conditionalActivity(state,'Alpha',{at:500}).count,0);
});
