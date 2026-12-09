import '../../cpr-rules.js';
import {removedPlayer} from './removed-players.js';

// Commissioner-requested additions to this open CPR cycle, November 27, 2026.
// Verified export IDs, ratings, eligibility and locations against the 2064 CPR
// export. Both scholarship records are already present in the saved history.
const cycle='a8ef4670-a1be-4c54-8a35-5a71f5406398';
const targets=[
  {exportPlayerId:224224,name:'Zach Jacobs',position:'DL',overall:33,potential:57,grade:'FR',yearsLeft:4,homestate:'Georgia',previousTeam:'Arizona State'},
  {exportPlayerId:214606,name:'Andrew Hall',position:'S',overall:50,potential:69,grade:'JR',yearsLeft:2,homestate:'Oklahoma',previousTeam:'Ohio State'},
];
const fixedValues=()=>({location:0.5,winning:0.1,playingTime:1,coach:0.5,proPotential:0.1,prestige:0.1,education:0.1,campus:0.1,tradition:0.1});
const samePlayer=(p,target)=>p?.exportPlayerId===target.exportPlayerId && (p.originalName ?? p.name)===target.name && p.position===target.position && p.overall===target.overall && p.potential===target.potential && p.metadataSeason===2064;

export function addNovemberCprPlayers(state,now=Date.now()){
  if(state?.recruitingStage!=='cpr' || state.watchlistCycleId!==cycle || !state.wave1Released)return null;
  let next=null;
  const edit=()=>next ||= structuredClone(state);
  for(const target of targets){
    const current=next || state;
    const matches=(current.fullRoster || []).filter(p=>p.exportPlayerId===target.exportPlayerId);
    if(matches.length>1 || matches.length===1 && !samePlayer(matches[0],target))return null;
    let row=matches[0];
    if(!row){
      // Append IDs rather than re-sorting or renumbering any existing player.
      const ranks=[...(current.fullRoster || []),...Object.values(current.prospects || {})].map(p=>Number(p.rank)||0);
      const rank=Math.max(0,...ranks)+1;
      row={...target,rank,rating:target.overall+'/'+target.potential,metadataSeason:2064,
        previousTeams:[target.previousTeam],cprReleasedFrom:target.previousTeam,
        everScholarship:!!current.scholarshipHistory?.[target.exportPlayerId],
        sourceOrder:current.fullRoster.length,supplementalClassEntry:true,
        offerMode:target.position==='S'?'pitch':'values',values:target.position==='S'?{}:fixedValues(),
        hometown:'',legacySchool:'',storyline:'',transferFrom:'',brokenPromise:'',prompt:'',stars:null};
      edit().fullRoster.push(row);
    }
    if(removedPlayer(next || state,row))continue;
    const id='r'+row.rank,card=(next || state).prospects?.[id];
    if(card && !samePlayer(card,target))return null;
    if(!card){edit().prospects ??= {};next.prospects[id]={...row,id};}
    if(!(next || state).released?.[row.rank]){edit().released ??= {};next.released[row.rank]=true;}
    if(!(next || state).threads?.some(t=>(t.prospectIds || []).includes(id))){
      edit().threads ??= [];
      next.threads.push({id:'t_cpr_addition_2064_'+target.exportPlayerId,title:row.name,prospectIds:[id],stars:null,createdAt:now});
    }
  }
  const current=next || state;
  const leader=globalThis.NZCFLCprRules.leaders(current.fullRoster).S;
  if(leader?.exportPlayerId===214606 && current.prospects?.['r'+leader.rank] && !removedPlayer(current,leader)){
    for(const field of ['fullRoster','prospects'])for(const [key,p] of Object.entries(current[field] || {})){
      if(p.position!=='S')continue;
      const mode=p.exportPlayerId===214606?'pitch':'values';
      if(p.offerMode!==mode){edit()[field][key].offerMode=mode;next[field][key].values=mode==='pitch'?{}:fixedValues();}
    }
  }
  // Deliberately preserve offers, commitments, the offer window, scholarships,
  // watchlists and conditional rules. No auto-rescind logic runs in this repair.
  return next;
}
