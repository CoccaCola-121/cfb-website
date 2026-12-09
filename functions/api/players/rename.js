import {getCurrentUser,accessLevel,json} from '../../_lib/auth.js';
import {readLeagueState} from '../../_lib/league-state.js';
import {writeTransactionalState} from '../../_lib/transactional-state.js';
import {queueLeagueBackup} from '../../_lib/backup.js';
import '../../../watchlist-scope.js';
import '../../../cpr-rules.js';

function sameRosterPlayer(row,player){
 // A replacement class file can already contain the new name while the released
 // board still has the old one. Rank/position are checked by the caller; require
 // matching ratings when names differ, and never cross conflicting player IDs.
 if(row.exportPlayerId!=null && player.exportPlayerId!=null && String(row.exportPlayerId)!==String(player.exportPlayerId))return false;
 if(globalThis.NZCFLCprRules.playerNames(player).some(name=>globalThis.NZCFLCprRules.matchesName(row,name)))return true;
 return ['overall','potential'].every(key=>row[key]!=null && row[key]!=='' && player[key]!=null && player[key]!=='' && Number.isFinite(Number(row[key])) && Number(row[key])===Number(player[key]));
}

export async function onRequestPost({request,env,waitUntil}){
 const user=await getCurrentUser(request,env);
 if(!user || accessLevel(env,user)!=='commissioner')return json({ok:false,error:'Commissioner access required.'},{status:403});
 const body=await request.json().catch(()=>null);
 const name=typeof body?.name==='string'?body.name.trim():'';
 if(!name || name.length>200 || /[\p{Cc}\u2028\u2029]/u.test(name) || typeof body?.prospectId!=='string' || typeof body?.expectedName!=='string' || typeof body?.cycleKey!=='string')return json({ok:false,error:'Enter a name of 1–200 characters on one line.'},{status:400});
 if(!env.LEAGUE_DB)return json({ok:false,error:'Transactional storage is not configured.'},{status:503});
 for(let attempt=0;attempt<12;attempt++){
  try{
   const state=await readLeagueState(env);
   if(!state || globalThis.NZCFLWatchlistScope.key(state)!==body.cycleKey)return json({ok:false,error:'The recruiting class changed. Close this window and refresh before renaming.'},{status:409});
   const player=state.prospects?.[body.prospectId];
   if(!player)return json({ok:false,error:'Player not found.'},{status:404});
   if(player.name===name)return json({ok:true,state,changed:false});
   if(player.name!==body.expectedName)return json({ok:false,error:'This player was renamed by someone else. Close this window and refresh before trying again.'},{status:409});
   const rows=(state.fullRoster || []).filter(p=>String(p.rank)===String(player.rank) && p.position===player.position);
   if(rows.length>1 || rows.length===1 && !sameRosterPlayer(rows[0],player))return json({ok:false,error:'The roster identity changed. Refresh before renaming.'},{status:409});
   const next=structuredClone(state),oldName=player.name;
   const aliases=[...new Set([player,...rows].flatMap(p=>globalThis.NZCFLCprRules.playerNames(p)))];
   const rename=p=>{
    p.originalName ??= p.name;
    p.previousNames=[...new Set([...(p.previousNames || []),...aliases])];
    p.name=name;
   };
   rename(next.prospects[body.prospectId]);
   for(const row of next.fullRoster || [])if(rows.length && row.rank===rows[0].rank && row.position===rows[0].position)rename(row);
   for(const thread of next.threads || [])if(thread.prospectIds?.length===1 && thread.prospectIds[0]===body.prospectId && thread.title===oldName)thread.title=name;
   const override=next.manualCommitOverrides?.[body.prospectId];
   if(override?.name===oldName)override.name=name;
   // A rename is metadata only: do not run commitment or automatic rescind rules.
   const saved=await writeTransactionalState(env.LEAGUE_DB,next,state);
   queueLeagueBackup(env,saved,waitUntil,{source:'player-rename'});
   return json({ok:true,state:saved,changed:true});
  }catch(error){
   if(error.status===409 && attempt<11){await new Promise(resolve=>setTimeout(resolve,20+Math.random()*100));continue;}
   return json({ok:false,error:error.status===409?'The board is busy. Your name is kept; retry shortly.':'Could not rename player. Your name is kept; please retry.'},{status:error.status || 503});
  }
 }
}
