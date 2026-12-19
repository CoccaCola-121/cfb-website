import '../../../offer-window.js';
import {getCurrentUser, json} from '../../_lib/auth.js';
import {teamKey} from '../../_lib/teams-util.js';
import {readLeagueState, writeLeagueState} from '../../_lib/league-state.js';
import {classKey, removedPlayer} from '../../_lib/removed-players.js';
import {applyConditionalRescinds} from '../../_lib/conditional-rescinds.js';
import {queueLeagueBackup} from '../../_lib/backup.js';
import {offerCoachId} from '../../_lib/coach-history.js';

const fail = (error, status=409) => json({ok:false, error}, {status});

export async function onRequestPost({request, env, waitUntil}){
  const user = await getCurrentUser(request, env);
  if (!user?.team) return fail('Sign in with your linked team.', 401);
  const body = await request.json().catch(()=>null);
  if (typeof body?.prospectId !== 'string' || typeof body.offerId !== 'string' ||
      !Object.hasOwn(body,'rescindedAt')) return fail('Select a rescinded offer.', 400);
  const {prospectId, offerId, rescindedAt} = body;
  for (let attempt=0; attempt<16; attempt++){
    try {
      const state = await readLeagueState(env);
      if (!state || body.classKey !== classKey(state)) return fail('The recruiting class changed. Refresh first.');
      const p = state.prospects?.[prospectId];
      const offers = state.offersByProspect?.[prospectId] || [];
      const own = o => teamKey(o.team) === teamKey(user.team);
      const offer = offers.find(o => o.id === offerId && own(o));
      if (!p || !offer || removedPlayer(state,p)) return fail('This offer is no longer available for your team.');
      const owner = offerCoachId(offer);
      if (offer.rescindReason === 'Rescinded after coaching change.' ||
          (owner && owner !== user.discordId && !user.coachHistoryIds?.includes(owner))){
        return fail('You cannot restore a previous coach’s offer.', 403);
      }
      // A retry can recover a lost response, but cannot undo a later rescind.
      if (!offer.rescinded){
        if (offer.editHistory?.some(edit => edit.restoredRescind?.at === rescindedAt)) return json({ok:true,state});
        return fail('This offer is already active.');
      }
      if ((offer.rescindedAt ?? null) !== rescindedAt) return fail('This offer changed. Refresh before restoring it.');
      if (p.commitTeam) return fail(p.name+' has already committed.');
      if (globalThis.NZCFLOfferWindow.locked(state)) return fail('Offers are locked.', 403);
      if (offers.some(o => own(o) && !o.rescinded)) return fail('Your team already has an active offer.');

      const auto = globalThis.NZCFLAutoCommits;
      if (auto.invalidOffer(state,p,offer)) return fail('This recruit now requires a scholarship.');
      const error = globalThis.NZCFLWalkonLimit.error(state,p,offer) ||
        globalThis.NZCFLRecruitingLimits.offerError(state,p,offer);
      if (error) return fail(error);
      const kind = auto.offerKind(state,p,offer);
      if (kind === 'scholarship' && auto.remaining(state,offer.team,kind) === 0) return fail('Your team has no scholarships left.');

      const restoredRescind = {at:rescindedAt, reason:offer.rescindReason, ruleId:offer.conditionalRescindRuleId, kind};
      offer.rescinded = false;
      delete offer.rescindedAt;
      delete offer.rescindReason;
      delete offer.conditionalRescindRuleId;
      delete offer.scholarshipCapRescind;
      // Check the same rules as a board write before recording any restoration.
      applyConditionalRescinds(state);
      if (offer.rescinded) return fail('A rule would immediately rescind this offer again. Review the Rescind Center. '+offer.rescindReason);
      offer.updatedAt = Date.now();
      offer.editHistory = [...(offer.editHistory || []), {
        id:'eh_'+crypto.randomUUID(), editedAt:offer.updatedAt, editor:user.team, restoredRescind,
        changes:['Offer restored after a rescind. Original terms unchanged.']
      }];
      const saved = await writeLeagueState(env,state);
      queueLeagueBackup(env,saved,waitUntil,{source:'coach-unrescind'});
      return json({ok:true,state:saved});
    } catch (error) {
      if (error.status !== 409 || attempt === 15) return fail('Could not confirm the restoration. Refresh My Offers before retrying.',error.status || 503);
      await new Promise(resolve=>setTimeout(resolve,40+Math.random()*180));
    }
  }
}
