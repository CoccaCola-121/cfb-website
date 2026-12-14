import '../../offer-amendments.js';
import '../../visit-rules.js';
import '../../cpr-rules.js';

// Requested correction after the reported commitment discrepancy, December 13.
// Both sides move together in the caller's CAS write; no offer is removed.
const cycle='64b8a169-374d-4b3e-a905-ac079fc13618';
const correctionId='south-carolina-campus-transfer-2026-12-13';
const label='Week 3 vs. LSU';
const from={pid:'r53',rank:53,name:'Roland Young',position:'OL',overall:40,potential:65,id:'o_826451503828041779_2f77bf24-ce18-4e64-a397-1c205a4dcad9',createdAt:1797213407045};
const to={pid:'r31',rank:31,name:'Dustin Gumbs',position:'OL',overall:41,potential:70,id:'o_826451503828041779_4aec761d-f53d-46a8-b517-1405f7e45d1a',createdAt:1797198839245};
function match(state,target){
 const player=state.prospects?.[target.pid],offer=state.offersByProspect?.[target.pid]?.find(o=>o.id===target.id);
 return player?.id===target.pid && player.rank===target.rank && globalThis.NZCFLCprRules.matchesName(player,target.name) &&
  player.position===target.position && player.overall===target.overall && player.potential===target.potential &&
  offer?.team==='South Carolina' && offer.createdAt===target.createdAt && !offer.approvedCampusVisitTransfer ? offer:null;
}
export function transferSouthCarolinaCampusVisit(state,now=Date.now()){
 if(state?.recruitingStage!=='hs' || state.watchlistCycleId!==cycle)return null;
 const source=match(state,from),destination=match(state,to);
 if(!source || !destination || source.rescinded || destination.rescinded || state.prospects[to.pid].commitTeam ||
    !source.visits?.campus || source.visits.campusLabel!==label || destination.visits?.campus ||
    globalThis.NZCFLVisitRules.campusFromText(destination.text).campus)return null;
 const lines=String(source.text || '').match(/[^\r\n]*(?:\r\n|\r|\n|$)/g) || [];
 if(lines.filter(line=>line.trim()==='Campus Visit '+label).length!==1)return null;
 const sourceText=lines.filter(line=>line.trim()!=='Campus Visit '+label).join('');
 if(globalThis.NZCFLVisitRules.campusFromText(sourceText).campus)return null;
 const next=structuredClone(state);
 for(const [target,text,visits,description] of [
  [from,sourceText,{...source.visits,campus:false,campusLabel:''},'Transferred campus visit: '+label+' to #31 Dustin Gumbs after the reported commitment discrepancy.'],
  [to,globalThis.NZCFLOfferAmendments.insertVisit(destination.text,'Campus Visit '+label),{...destination.visits,campus:true,campusLabel:label},'Received campus visit: '+label+' from #53 Roland Young after the reported commitment discrepancy.']
 ]){
  const offer=next.offersByProspect[target.pid].find(o=>o.id===target.id);
  Object.assign(offer,{text,visits,updatedAt:now,approvedCampusVisitTransfer:{id:correctionId,at:now,from:from.pid,to:to.pid,label}});
  offer.editHistory=[...(offer.editHistory || []),{id:correctionId+'-'+target.pid,editedAt:now,editor:'Commissioner-approved correction',changes:[description]}].slice(-20);
 }
 return next;
}
