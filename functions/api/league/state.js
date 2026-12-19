import {coachStateError} from '../../_lib/state-access.js';
import '../../../transfer-rules.js';
import '../../../offer-amendments.js';
import '../../../offer-window.js';
import '../../../cpr-rules.js';
import '../../../walkon-limit.js';
import '../../../visit-rules.js';
import '../../../auto-commits.js';
import '../../../watchlist-scope.js';
import { json, getCurrentUser, canModerate, accessLevel } from '../../_lib/auth.js';
import { queueLeagueBackup } from '../../_lib/backup.js';
import { readLeagueState, writeLeagueState } from '../../_lib/league-state.js';
import {stampOfferCoaches} from '../../_lib/coach-history.js';

export async function onRequestGet({ env, request }) {
  try {
    if(env.LEAGUE_DB && request?.headers.get('if-none-match')){
      const head=await env.LEAGUE_DB.prepare('SELECT version FROM league_head WHERE id=1').all();
      const version=head.results?.[0]?.version;
      if(version && request.headers.get('if-none-match')==='"'+version+'"')return new Response(null,{status:304,headers:{etag:'"'+version+'"','cache-control':'private, no-cache'}});
    }
    const state=await readLeagueState(env);
    // Fetch exposes decompressed bytes, while Content-Length may describe gzip.
    const body = new TextEncoder().encode(JSON.stringify({ok:true,state:state || null,storage:env.LEAGUE_DB?'d1':'kv'}));
    return new Response(body, {headers:{
      'content-type':'application/json; charset=utf-8',
      'x-league-bytes':String(body.byteLength),
      etag:'"'+(state?.updatedAt || 0)+'"',
      'cache-control':'private, no-cache'
    }});
  }
  catch { return json({ok:false,error:'The board is temporarily busy. Please retry shortly.'},{status:503}); }
}

export async function onRequestPut({ request, env, waitUntil }) {
 try {
  const user=await getCurrentUser(request,env);
  if(!user)return json({ok:false,error:'Sign in before saving.'},{status:401});
  const body = await request.json().catch(() => null);
  if(!body || typeof body!=='object' || Array.isArray(body) || body.state!==undefined && (!body.state || typeof body.state!=='object' || Array.isArray(body.state)))return json({ok:false,error:'The save request was incomplete. Your draft is preserved; retry Save changes.'},{status:400});
  const incoming = body.state || body;
  const previous = await readLeagueState(env);
  // This token belongs to the saved cycle, not to a caller's stale snapshot.
  if(previous?.watchlistCycleId)incoming.watchlistCycleId=previous.watchlistCycleId;
  else delete incoming.watchlistCycleId;
  // Only the commissioner removal endpoint can add removal records. Never trust a board snapshot to clear them.
  incoming.removedPlayers=previous?.removedPlayers || {};
  if(env.LEAGUE_DB && !Object.prototype.hasOwnProperty.call(body,'expectedUpdatedAt'))return json({ok:false,error:'Refresh the page before saving; this tab uses an older version.'},{status:409});
  if (Object.prototype.hasOwnProperty.call(body,'expectedUpdatedAt') && (previous && previous.updatedAt || null) !== body.expectedUpdatedAt) return json({ok:false,error:'The league changed before saving. Your draft is intact; try Save again.'},{status:409});
  // Rule configuration is changed through its own retry-safe endpoint, not stale board copies.
  const config=rules=>(rules || []).map(({lastTriggeredAt,lastMatchedCommitCount,lastRescindedCount,...rule})=>rule);
  const resettingOffers=Object.keys(previous?.offersByProspect || {}).length>0 && !Object.keys(incoming.offersByProspect || {}).length;
  const classReset=accessLevel(env,user)==='commissioner' && (previous?.recruitingStage!==incoming.recruitingStage || JSON.stringify(previous?.fullRoster)!==JSON.stringify(incoming.fullRoster) || resettingOffers);
  // Coaches manage limits only through the versioned Rescind Center endpoint.
  // Preserve them across legacy board saves, but clear them with the board.
  if(classReset && (resettingOffers || globalThis.NZCFLWatchlistScope.classId(previous || {})!==globalThis.NZCFLWatchlistScope.classId(incoming))) incoming.recruitingLimits={};
  else if(previous?.recruitingLimits) incoming.recruitingLimits=previous.recruitingLimits;
  else delete incoming.recruitingLimits;
  if(!classReset && JSON.stringify(config(previous?.conditionalRescinds))!==JSON.stringify(config(incoming.conditionalRescinds)))return json({ok:false,error:'Conditional rules now save separately. Refresh this page to use the updated Rescind Center.'},{status:409});
  // Preserve new settings when an older open browser tab submits its existing payload.
  for (const field of ['scholarshipCapacity','bucksRemaining','currentWeek']) {
    if (!Object.prototype.hasOwnProperty.call(incoming,field) && previous && Object.prototype.hasOwnProperty.call(previous,field)) incoming[field]=previous[field];
  }
  if(!canModerate(env,user)){
    const error=coachStateError(previous,incoming,user);
    if(error)return json({ok:false,error},{status:403});
  } else if(accessLevel(env,user)!=='commissioner'){
    const removed=Object.entries(previous?.offersByProspect || {}).some(([pid,offers])=>offers.some(o=>!(incoming.offersByProspect?.[pid] || []).some(n=>n.id===o.id)));
    if(removed || Object.keys(previous?.prospects || {}).some(id=>!incoming.prospects?.[id]) || JSON.stringify(previous?.fullRoster)!==JSON.stringify(incoming.fullRoster) || previous?.recruitingStage!==incoming.recruitingStage)return json({ok:false,error:'Commissioner access is required for resets and class changes.'},{status:403});
  }
  stampOfferCoaches(previous,incoming,user);
  if (incoming.recruitingStage === 'cpr') {
    const roster = incoming.fullRoster || [];
    const leaders = globalThis.NZCFLCprRules.leaders(roster);
    const matchPlayer = globalThis.NZCFLCprRules.createMatcher(roster);
    for (const [id,p] of Object.entries(incoming.prospects || {})) {
      try {
        const row = matchPlayer(p);
        if (id !== 'r' + row.rank) throw Error('Player ID must match the uploaded CSV.');
        p.offerMode = leaders[row.position] === row ? 'pitch' : 'values';
      } catch(error) { return json({ok:false,error:error.message},{status:400}); }
    }
  }
  const capacityError = globalThis.NZCFLAutoCommits.validate(incoming);
  if(incoming.currentWeek!==undefined && (!Number.isInteger(incoming.currentWeek) || incoming.currentWeek<1 || incoming.currentWeek>99))return json({ok:false,error:'Current week must be a whole number from 1 to 99.'},{status:400});
  if (capacityError) return json({ok:false,error:capacityError},{status:400});
  const scheduleError = globalThis.NZCFLOfferWindow.validate(incoming.offerSchedule);
  if (scheduleError) return json({ok:false,error:scheduleError},{status:400});
  const limits=incoming.recruitingLimits && globalThis.NZCFLRecruitingLimits.tracker(incoming);
  const locked=previous && globalThis.NZCFLOfferWindow.locked(previous);
  const capRecoveries=new Map();
  // Older commissioner tabs can submit auto awards without simulating personal
  // caps. Reject the whole batch, while keeping manual and imported commits intact.
  if(limits)for(const [pid,override] of Object.entries(incoming.manualCommitOverrides || {})){
    const p=incoming.prospects?.[pid];
    if(override?.source!=='auto' || !p?.commitTeam || previous?.prospects?.[pid]?.commitTeam===p.commitTeam)continue;
    const auto=globalThis.NZCFLAutoCommits;
    const cap=limits.commitCap(auto.key(p.commitTeam),p.position,auto.commitKind(incoming,pid,p),true);
    if(cap)return json({ok:false,error:'Auto commitments exceed the limit for '+p.commitTeam+' ('+cap+'). Refresh and run autos again.'},{status:400});
  }
  for (const [pid, offers] of Object.entries(incoming.offersByProspect || {})) {
    const prospect = (incoming.prospects || {})[pid];
    for (const offer of (Array.isArray(offers) ? offers : [])) {
      const old = ((previous && previous.offersByProspect || {})[pid] || []).find(item => item.id === offer.id);
      if(!classReset && old && !old.rescinded && offer.rescinded && (previous?.prospects?.[pid]?.commitTeam || prospect?.commitTeam))return json({ok:false,error:'Committed players cannot be rescinded. Refresh your selection.'},{status:409});
      if(!classReset && locked && old){
        if(old.text!==offer.text && !globalThis.NZCFLCprRules.scholarshipOffer(old) && globalThis.NZCFLCprRules.scholarshipOffer(offer))return json({ok:false,error:'Offers are locked.'},{status:403});
        if(old.rescinded && !offer.rescinded){
          // An early-declaree import can return cap-rescinded scholarships even
          // while the coach offer window is closed.
          const team=globalThis.NZCFLAutoCommits.key(old.team);
          const departures=s=>s.scholarshipCapacity?.earlyDeclarees?.counts?.[team] || 0;
          if(!capRecoveries.has(team))capRecoveries.set(team,globalThis.NZCFLAutoCommits.scholarshipCapRecovery(previous,team).offers);
          const recovery=capRecoveries.get(team).find(row=>row.prospectId===pid && row.offerId===old.id);
          if(!recovery || offer.scholarshipCapHistory?.at(-1)?.batchId!==recovery.batchId ||
             departures(incoming)<=departures(previous) || old.text!==offer.text)return json({ok:false,error:'Offers are locked.'},{status:403});
        }
      }
      const visitError=globalThis.NZCFLVisitRules.error(previous || incoming,offer,old);
      if(visitError)return json({ok:false,error:visitError},{status:400});
      if (!old && !offer.rescinded && locked) return json({ok:false,error:'Offers are locked.'},{status:403});
      if (!old && !offer.rescinded) {
        const capError = globalThis.NZCFLWalkonLimit.error(incoming, prospect, offer);
        if (capError) return json({ok:false,error:capError},{status:400});
      }
      if(limits && prospect && !prospect.commitTeam && !offer.rescinded && (!old || old.text!==offer.text)){
        const type=globalThis.NZCFLAutoCommits.offerKind(incoming,prospect,offer);
        if(!old || type!==globalThis.NZCFLAutoCommits.offerKind(incoming,prospect,old)){
          const error=limits.offerError(globalThis.NZCFLAutoCommits.key(offer.team),prospect.position,type);
          if(error)return json({ok:false,error},{status:400});
        }
      }
      if (old && incoming.recruitingStage !== 'hs') {
        if (old.text !== offer.text && !globalThis.NZCFLOfferAmendments.allowed(old.text,offer.text,old.team,prospect)) return json({ok:false,error:'Only adding an offer header or upgrading a walk-on to scholarship is allowed. Pitch text cannot be edited.'},{status:400});
        if (old.offerType === 'scholarship') offer.offerType='scholarship';
      }
      if (old && old.text === offer.text) continue;
      const error = globalThis.NZCFLTransferRules.pitchLimitError(offer.text, prospect, incoming.recruitingStage);
      if (error) return json({ ok: false, error }, { status: 400 });
    }
  }
  for (const item of (incoming.unmatched || [])) {
    const old = (previous && previous.unmatched || []).find(old => old.id === item.id);
    const visitError=globalThis.NZCFLVisitRules.error(previous || incoming,item,old);
    if(visitError)return json({ok:false,error:visitError},{status:400});
    if (!old && locked) return json({ok:false,error:'Offers are locked.'},{status:403});
    if (old && old.offerText === item.offerText) continue;
    const error = globalThis.NZCFLTransferRules.pitchLimitError(item.offerText, null, incoming.recruitingStage);
    if (error) return json({ ok: false, error }, { status: 400 });
  }
  if(previous && globalThis.NZCFLWatchlistScope.identity(previous)!==globalThis.NZCFLWatchlistScope.identity(incoming))incoming.watchlistCycleId=crypto.randomUUID();
  const state = await writeLeagueState(env, incoming, previous);
  queueLeagueBackup(env, state, waitUntil, { source: 'league-state-save' });
  return json({ ok: true, state });
 }catch(error){
  if(error.status===409)return json({ok:false,error:error.message},{status:409});
  const reference=crypto.randomUUID();
  console.error('League settings save failed',{reference,name:error.name,message:String(error.message || '').slice(0,1000),cause:String(error.cause?.message || '').slice(0,1000)});
  return json({ok:false,error:'The board could not save yet. Your draft is preserved; please retry shortly. Reference: '+reference},{status:503});
 }
}
