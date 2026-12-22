import {applyConditionalRescinds} from './conditional-rescinds.js';
import {applyRemovedPlayers} from './removed-players.js';
import {readTransactionalState,initializeTransactionalState,writeTransactionalState} from './transactional-state.js';
import {repairHsCapacity} from './hs-capacity-repair.js';
import {refundWashingtonStateCampusVisits} from './washington-state-visit-refund.js';
import {repairCprHomeStates} from './cpr-home-state-repair.js';
import {addNovemberCprPlayers} from './cpr-november-additions.js';
import {repairHsStorylines} from './hs-storyline-repair.js';
import {transferSouthCarolinaCampusVisit} from './south-carolina-visit-transfer.js';
import {repairHawaiiVacancy} from './hawaii-vacancy.js';
import '../../cpr-rules.js';
import '../../walkon-limit.js';
import '../../transfer-rules.js';
import { readLastCoach, teamKey } from './teams-util.js';
import { offerCoachId } from './coach-history.js';

export const STATE_KEY = 'league:state';

const STATE_FIELDS = [
  'watchlistCycleId',
  'removedPlayers',
  'fullRoster',
  'scholarshipHistory',
  'scholarshipSource',
  'scholarshipCapacity',
  'bucksRemaining',
  'recruitingStage',
  'released',
  'wave1Released',
  'wave2Released',
  'prospects',
  'threads',
  'offersByProspect',
  'unmatched',
  'teams',
  'teamBranding',
  'commitSheetUrl',
  'commitUpdatedAt',
  'discordCommitUpdatedAt',
  'discordCommitChannelId',
  'commitSeasonEnded',
  'defaultClassLoaded',
  'offersLocked',
  'currentWeek',
  'offerSchedule',
  'dangerApprovals',
  'conditionalRescinds',
  'recruitingLimits',
  'manualCommitOverrides',
];

export function sanitizeState(input) {
  const state = {};
  STATE_FIELDS.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(input || {}, field)) state[field] = input[field];
  });
  state.updatedAt = Date.now();
  return state;
}

export async function readLeagueState(env) {
  let state;
  if(env.LEAGUE_DB){
    state=await readTransactionalState(env.LEAGUE_DB);
    if(!state){
      const legacy=await env.AUTH_KV.get(STATE_KEY,'json');
      if(legacy)state=await initializeTransactionalState(env.LEAGUE_DB,legacy);
    }
    // Apply exact, approved data corrections once, using the same CAS protection
    // as offer saves. Re-read to retain storageSnapshot for the caller's next save.
    for(let attempt=0;attempt<3;attempt++){
      const repaired = repairHsCapacity(state) || refundWashingtonStateCampusVisits(state) ||
        repairCprHomeStates(state) || addNovemberCprPlayers(state) || repairHsStorylines(state) ||
        transferSouthCarolinaCampusVisit(state) || await repairHawaiiVacancy(env, state);
      if(!repaired)break;
      try{await writeTransactionalState(env.LEAGUE_DB,repaired,state);}
      catch(error){if(error.status!==409 || attempt===2)throw error;}
      state=await readTransactionalState(env.LEAGUE_DB);
    }
  } else state=(await env.AUTH_KV.get(STATE_KEY,'json')) || null;
  // Retire saved offer limits without changing any commitment caps or offers.
  for(const [team,record] of Object.entries(state?.recruitingLimits || {})){
    const values=record.values;
    if(values['active-scholarship']==null && values['active-walkon']==null)continue;
    delete values['active-scholarship'];
    delete values['active-walkon'];
    if(!Object.keys(values).length)delete state.recruitingLimits[team];
  }
  return state ? globalThis.NZCFLTransferRules.cleanCommitOverrides(state) : null;
}

export async function writeLeagueState(env, state, previous = state) {
  applyRemovedPlayers(state);
  globalThis.NZCFLWalkonLimit.apply(state);
  applyConditionalRescinds(state);
  globalThis.NZCFLAutoCommits.applyScholarshipCap(state);
  const clean = sanitizeState(globalThis.NZCFLTransferRules.cleanCommitOverrides(state || {}));
  if(env.LEAGUE_DB)return writeTransactionalState(env.LEAGUE_DB,clean,previous);
  await env.AUTH_KV.put(STATE_KEY, JSON.stringify(clean));
  return clean;
}

export async function rescindOnTakeover(env, team, user, claim) {
  if (claim || teamKey(user.team) === teamKey(team)) return { rescindedOffers: 0 };
  const ownIds = new Set([user.discordId, ...(user.coachHistoryIds || [])]);
  const previous = await readLastCoach(env, team);
  if (previous && ownIds.has(previous)) return { rescindedOffers: 0 };
  return rescindOffersForTeams(env, [team], ownIds);
}

export async function rescindOffersForTeams(env, teamNames, ownIds = new Set()) {
  const targets = new Set(teamNames.map(teamKey).filter(Boolean));
  if (!targets.size) return { state: null, rescindedOffers: 0 };
  for(let attempt=0;attempt<16;attempt++){
    const state = await readLeagueState(env);
    if (!state) return { state, rescindedOffers: 0 };
    let rescindedOffers = 0;
    const now=Date.now();
    for(const [pid,offers] of Object.entries(state.offersByProspect || {})){
      const prospect=state.prospects?.[pid];
      // Preserve the full record for all commits, including commits to another
      // school. Recheck after conflicts so a concurrent commitment stays safe.
      if(!prospect || prospect.commitTeam)continue;
      for(const offer of offers){
        if(!offer || offer.rescinded || !targets.has(teamKey(offer.team)) || globalThis.NZCFLAutoCommits.invalidOffer(state,prospect,offer))continue;
        // Also covers vacancies from before we recorded the departing coach.
        if(ownIds.has(offerCoachId(offer)))continue;
        offer.rescinded=true;offer.rescindedAt=now;offer.rescindReason='Rescinded after coaching change.';
        rescindedOffers++;
      }
    }
    if(!rescindedOffers)return {state,rescindedOffers:0};
    try{return {state:await writeLeagueState(env,state),rescindedOffers};}
    catch(error){
      if(error.status!==409 || attempt===15)throw error;
      await new Promise(resolve=>setTimeout(resolve,40+Math.random()*180));
    }
  }
}
