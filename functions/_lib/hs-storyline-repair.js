import {hsStorylineCorrection} from './hs-storylines-december-2026.js';
import '../../cpr-rules.js';

const corrections=new Map(hsStorylineCorrection.rows.map(([rank,name,position,overall,potential,before,after])=>[rank,{name,position,overall,potential,before,after}]));

// Apply the verified correction only to this open class and the stale wording
// observed before the repair. Later edits and other classes are left alone.
// The caller saves with CAS directly, without running offer or rescind rules.
export function repairHsStorylines(state){
 if(state?.recruitingStage!=='hs' || state.watchlistCycleId!==hsStorylineCorrection.cycle)return null;
 let next=null;
 for(const field of ['fullRoster','prospects']){
  for(const [key,p] of Object.entries(state[field] || {})){
   const correction=corrections.get(Number(p.rank));
   if(!correction || !globalThis.NZCFLCprRules.matchesName(p,correction.name) ||
      p.position!==correction.position || p.overall!==correction.overall || p.potential!==correction.potential ||
      (p.storyline || '')!==correction.before)continue;
   next ||= structuredClone(state);
   next[field][key].storyline=correction.after;
  }
 }
 return next;
}
