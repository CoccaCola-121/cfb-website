import { offerCoachId } from './coach-history.js';
import { previewConditionalRule } from './conditional-rescinds.js';
import { readLastCoach, readTeamClaim, teamKey } from './teams-util.js';

// The move from Hawaii to Iowa State rescinded this single batch at departure.
// The D1 repair loop checks the board version and retries against fresh commits.
const cycle = '64b8a169-374d-4b3e-a905-ac079fc13618';
const coach = '1370632179465322496';
const departure = 1797913487416;
const correction = 'hawaii-vacancy-' + departure;

export async function repairHawaiiVacancy(env, state, now = Date.now()) {
  if (state?.recruitingStage !== 'hs' || state.watchlistCycleId !== cycle || !env.AUTH_KV) return null;
  const reported = state.offersByProspect?.r31?.find(o => o.id === 'o_1370632179465322496_5a14896f-4477-4523-b96a-34e7bb568d10');
  if (state.prospects?.r31?.name !== 'Dustin Gumbs' || reported?.createdAt !== 1797903989013 ||
      reported.editHistory?.some(edit => edit.id === correction)) return null;

  const candidates = [];
  for (const [pid, offers] of Object.entries(state.offersByProspect)) {
    if (offers.some(o => o.team === 'Hawaii' && o.editHistory?.some(edit => edit.id === correction))) return null;
    const p = state.prospects[pid];
    if (!p || p.commitTeam || offers.some(o => !o.rescinded && teamKey(o.team) === 'hawaii')) continue;
    const offer = offers.find(o => o.team === 'Hawaii' && o.rescinded && o.rescindedAt === departure &&
      o.rescindReason === 'Rescinded after coaching change.' && offerCoachId(o) === coach &&
      o.createdAt < departure && !(o.updatedAt > departure) && !o.conditionalRescindRuleId && !o.scholarshipCapRescind);
    if (offer) candidates.push({pid, offer});
  }
  if (!candidates.length) return null;
  const [claim, previous] = await Promise.all([readTeamClaim(env, 'Hawaii'), readLastCoach(env, 'Hawaii')]);
  if ((claim && claim.discordId !== coach) || (previous && previous !== coach)) return null;

  // Preview current limits against the restored pitches without running a
  // league-wide rescind or changing unrelated offers on a read.
  const auto = globalThis.NZCFLAutoCommits;
  const totals = auto.counts(state);
  const limits = globalThis.NZCFLRecruitingLimits.tracker(state, 'Hawaii');
  const next = {...state, offersByProspect: {...state.offersByProspect}};
  for (const {pid, offer} of candidates) {
    const p = state.prospects[pid];
    const kind = auto.offerKind(state, p, offer);
    if (auto.remaining(state, 'Hawaii', kind, totals) === 0 || limits.commitCap('hawaii', p.position, kind)) continue;
    const restored = {...offer, rescinded: false, updatedAt: now};
    delete restored.rescindReason;
    delete restored.rescindedAt;
    restored.editHistory = [...(offer.editHistory || []), {
      id: correction, editedAt: now, editor: 'RecruitHQ',
      changes: ['Restored the original offer. Hawaii’s coach left and no new coach had taken over.'],
    }];
    next.offersByProspect[pid] = state.offersByProspect[pid].map(o => o === offer ? restored : o);
  }
  for (const rule of state.conditionalRescinds || []) {
    if (!rule?.enabled || teamKey(rule.team) !== 'hawaii') continue;
    for (const {playerId} of previewConditionalRule(next, rule).targets) {
      next.offersByProspect[playerId] = state.offersByProspect[playerId];
    }
  }
  return candidates.some(({pid}) => next.offersByProspect[pid] !== state.offersByProspect[pid]) ? next : null;
}
