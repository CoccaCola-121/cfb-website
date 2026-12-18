import {getCurrentUser, json, readSession} from '../_lib/auth.js';
import {readLeagueState} from '../_lib/league-state.js';
import {teamKey} from '../_lib/teams-util.js';
import '../../watchlist-scope.js';

const reply = (data,status=200) => json(data,{status,headers:{'cache-control':'private, no-store'}});
const fail = (error,status) => reply({ok:false,error},status);

// Some commitments have no timestamp. Save just the winning team per player,
// outside league state, so imports and manual awards also show up on return.
function snapshot(state,seen){
  const commits = {};
  for(const [id,p] of Object.entries(state.prospects || {})){
    if(p.commitTeam) commits[id]=teamKey(p.commitTeam);
  }
  return JSON.stringify({at:Date.now(),commits,seen});
}

export async function onRequestPost({request,env}){
  try{
    const user=await getCurrentUser(request,env);
    if(!user?.discordId || !teamKey(user.team)) return fail('Sign in with a linked team.',401);
    const db=env.LEAGUE_DB;
    if(!db) return fail('Recap storage unavailable.',503);
    const body=await request.json().catch(()=>null);
    if(!['open','seen'].includes(body?.action)) return fail('Invalid recap request.',400);
    const session=await readSession(request,env);
    if(session?.discordId!==user.discordId)return fail('Sign in again to view your recap.',401);
    const state=await readLeagueState(env);
    if(!state) return fail('Board unavailable.',503);
    const cycleKey=globalThis.NZCFLWatchlistScope.key(state);
    if(body.cycleKey!==cycleKey || teamKey(body.team)!==teamKey(user.team) || body.owner!==user.discordId)
      return fail('Your team or class changed. Refresh the board.',409);
    const key=JSON.stringify([user.discordId,teamKey(user.team),cycleKey]);
    await db.prepare('CREATE TABLE IF NOT EXISTS private_coach_recaps (owner TEXT PRIMARY KEY, login INTEGER NOT NULL, opened TEXT NOT NULL, baseline TEXT, version INTEGER NOT NULL)').run();
    const current=snapshot(state,body.action==='seen');
    if(body.action==='open'){
      // Session expiration is signed and fixed at login. Refreshing the page,
      // opening another tab or revisiting from an older session cannot advance it.
      await db.prepare(`INSERT INTO private_coach_recaps(owner,login,opened,version) VALUES(?,?,?,1)
        ON CONFLICT(owner) DO UPDATE SET baseline=opened, opened=excluded.opened,
        login=excluded.login, version=version+1 WHERE excluded.login>login`)
        .bind(key,session.exp,current).run();
    }else{
      if(body.boardVersion!==state.updatedAt || !Number.isSafeInteger(body.version))
        return fail('The board changed. Refresh before marking updates as seen.',409);
      // An older, still signed-in device can explicitly acknowledge the same
      // checkpoint it reviewed. Never move the latest login backward.
      const reviewedAt=Number.isSafeInteger(body.reviewedAt)?body.reviewedAt:null;
      const result=await db.prepare(`UPDATE private_coach_recaps SET baseline=?, opened=?, version=version+1
        WHERE owner=? AND version=? AND (login=? OR json_extract(baseline,'$.at')=?)`)
        .bind(current,current,key,body.version,session.exp,reviewedAt).run();
      if(!result.meta.changes) return fail('Your recap changed. Refresh to review it.',409);
    }
    const row=await db.prepare('SELECT baseline,version FROM private_coach_recaps WHERE owner=?').bind(key).first();
    return reply({ok:true,cycleKey,version:row.version,baseline:row.baseline?JSON.parse(row.baseline):null});
  }catch{
    return fail('Could not load your recruiting recap.',503);
  }
}
