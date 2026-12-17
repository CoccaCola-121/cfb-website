import {getCurrentUser, json} from '../_lib/auth.js';
import {teamKey} from '../_lib/teams-util.js';
import {classKey} from '../_lib/removed-players.js';
import {readLeagueState, writeLeagueState} from '../_lib/league-state.js';
import {queueLeagueBackup} from '../_lib/backup.js';

const fail = (error,status=400) => json({ok:false,error},{status});

export async function onRequestPost({request,env,waitUntil}){
  const user = await getCurrentUser(request,env);
  if(!user?.team) return fail('Sign in with a linked team.',401);
  if(!env.LEAGUE_DB) return fail('The league database is unavailable.',503);
  const body = await request.json().catch(()=>null);
  if(!body || !Number.isSafeInteger(body.version)) return fail('Invalid limit request.');
  const key = teamKey(user.team), limits = globalThis.NZCFLRecruitingLimits;
  if(teamKey(body.team)!==key) return fail('Your team changed. Refresh before saving limits.',409);
  for(let attempt=0; attempt<16; attempt++){
    try{
      const state = await readLeagueState(env);
      if(!state || body.classKey !== classKey(state)) return fail('The recruiting class changed. Refresh before saving limits.',409);
      limits.validate(state.recruitingStage,body.values);
      const old = state.recruitingLimits?.[key];
      if(JSON.stringify(old?.values || {}) === JSON.stringify(body.values)) return json({ok:true,state,rescinded:0});
      if(body.version !== (old?.version || 0)) return fail('Your limits changed in another tab. Reload saved limits before editing.',409);
      state.recruitingLimits ||= {};
      if(Object.keys(body.values).length){
        state.recruitingLimits[key] = {version:state.updatedAt+1,values:body.values};
      } else delete state.recruitingLimits[key];

      // A concurrent offer or commitment can change the list during confirmation.
      // Rebuild it after each version conflict, before writing any of the limits.
      const targets = limits.targets(state,user.team).map(({offer,...row})=>({...row,offerId:offer.id}));
      const token = JSON.stringify([body.values,targets]);
      if(targets.length && body.confirmImmediate !== token){
        return json({ok:false,needsConfirmation:true,preview:{targets,token}},{status:409});
      }
      const saved = await writeLeagueState(env,state);
      queueLeagueBackup(env,saved,waitUntil,{source:'recruiting-limits'});
      return json({ok:true,state:saved,rescinded:targets.length});
    }catch(error){
      if(error.status!==409) return fail(error.message || 'Could not save limits.',error.status || 400);
      await new Promise(resolve=>setTimeout(resolve,40+Math.random()*180));
    }
  }
  return fail('The board is busy. Please retry saving your limits.',409);
}
