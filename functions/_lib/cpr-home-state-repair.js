import {cprHomeStates2064} from './cpr-home-states-2064.js';

const homes=new Map(cprHomeStates2064.map(([id,name,position,overall,potential,homestate])=>[id,{name,position,overall,potential,homestate}]));
function matches(player,source){
  return source && player.metadataSeason===2064 && (player.originalName ?? player.name)===source.name &&
    player.position===source.position && player.overall===source.overall && player.potential===source.potential;
}

// Fill only missing locations for the verified 2064 CPR roster. No players,
// threads, offers or commitments are added or removed. The caller saves with CAS.
export function repairCprHomeStates(state){
  if(state?.recruitingStage!=='cpr')return null;
  let next=null;
  for(const field of ['fullRoster','prospects']){
    for(const [key,player] of Object.entries(state[field] || {})){
      const source=homes.get(player.exportPlayerId);
      if(String(player.homestate || '').trim() || !matches(player,source))continue;
      if(!next)next=structuredClone(state);
      next[field][key].homestate=source.homestate;
    }
  }
  return next;
}
