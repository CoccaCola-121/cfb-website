import {getCurrentUser,json} from '../_lib/auth.js';
import {teamKey} from '../_lib/teams-util.js';
import {readLeagueState} from '../_lib/league-state.js';
import '../../watchlist-scope.js';

// Private to the authenticated coach's linked team; never part of public league state.
// Lists are scoped to the current recruiting stage and class identity so recycled
// prospect IDs in a new class do not inherit another class's flags.
const cacheHeaders = {'cache-control':'private, no-store'};
function namespace(team, state) {
  return 'team-watchlist:v1:' + encodeURIComponent(teamKey(team)) + ':' + encodeURIComponent(globalThis.NZCFLWatchlistScope.key(state));
}
async function context(request, env) {
  const user = await getCurrentUser(request, env);
  if (!user?.team || !teamKey(user.team)) return {error:json({ok:false,error:'Sign in with a linked team.'},{status:401,headers:cacheHeaders})};
  if (!env.AUTH_KV) return {error:json({ok:false,error:'Watchlist storage is unavailable.'},{status:503,headers:cacheHeaders})};
  const state = await readLeagueState(env);
  if (!state) return {error:json({ok:false,error:'The recruiting board is unavailable.'},{status:503,headers:cacheHeaders})};
  return {state,team:user.team,key:namespace(user.team,state),cycleKey:globalThis.NZCFLWatchlistScope.key(state)};
}
function changedCycle(){return json({ok:false,error:'The recruiting cycle changed. Refresh the board before updating your watchlist.'},{status:409,headers:cacheHeaders});}
function present(ids, state) {
  return [...new Set(Array.isArray(ids) ? ids : [])].filter(id =>
    typeof id === 'string' && Object.prototype.hasOwnProperty.call(state.prospects || {},id));
}
// Flags belong to a class. Auto-removal choices follow the team into its next class.
function readRow(ctx,db){
  return db.prepare(`SELECT w.ids,w.version,p.committed,p.rescinded
    FROM private_watchlists w LEFT JOIN private_watchlist_preferences p ON p.team=?
    WHERE w.key=?`).bind(teamKey(ctx.team),ctx.key).first();
}
async function stored(ctx,env){
  const db=env.LEAGUE_DB;
  if(!db)throw Error('D1 is required for watchlist saves.');
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS private_watchlists (key TEXT PRIMARY KEY, ids TEXT NOT NULL, version INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS private_watchlist_preferences (team TEXT PRIMARY KEY, committed INTEGER NOT NULL, rescinded INTEGER NOT NULL)')
  ]);
  let row=await readRow(ctx,db);
  if(!row){
    const ids=present(await env.AUTH_KV.get(ctx.key,'json'),ctx.state);
    await db.prepare('INSERT OR IGNORE INTO private_watchlists(key,ids,version) VALUES(?,?,0)').bind(ctx.key,JSON.stringify(ids)).run();
    row=await readRow(ctx,db);
  }
  return row;
}
function fail(error,status=400){
  return json({ok:false,error},{status,headers:cacheHeaders});
}

// Enforce the settings on every load and edit, including changes made while
// the coach was offline. Persist removals so switching off won't restore flags.
async function syncList(ctx,env,body){
  const db=env.LEAGUE_DB,own=teamKey(ctx.team);
  const setting=body?.action==='auto-remove',cleanup=body?.action==='cleanup';
  let remove;
  if(body){
    if((cleanup || setting) && teamKey(body.team)!==own)return fail('Your team changed. Refresh your watchlist.',409);
    const valid=id=>typeof id==='string' && Object.hasOwn(ctx.state.prospects || {},id);
    if(setting){
      if(!['committed','rescinded'].includes(body.group) || typeof body.enabled!=='boolean')return fail('Choose a valid auto-removal setting.');
    }else if(cleanup || body.action==='add-many'){
      if(!Array.isArray(body.ids) || body.ids.length>5000 || !body.ids.every(valid))return fail('Select valid players and an action.');
      if(cleanup){
        if(!['committed','rescinded','both'].includes(body.group) || !body.ids.length)return fail('Select a group to remove.');
        // Recheck only the confirmed players. Leave unrelated flags alone.
        const groups=globalThis.NZCFLWatchlistScope.cleanupGroups(ctx.state,body.ids,ctx.team,teamKey);
        remove=new Set(groups[body.group]);
      }
    }else if(body.action!=='clear' && (body.action || !valid(body.prospectId) || typeof body.flagged!=='boolean')){
      return fail('Select valid players and an action.');
    }
  }

  let row=await stored(ctx,env);
  for(let attempt=0;attempt<8;attempt++){
    const ids=present(JSON.parse(row.ids),ctx.state);
    const autoRemove={committed:!!row.committed,rescinded:!!row.rescinded};
    let next=ids;
    if(setting)autoRemove[body.group]=body.enabled;
    else if(cleanup)next=ids.filter(id=>!remove.has(id));
    else if(body?.action==='clear')next=[];
    else if(body?.action==='add-many')next=[...new Set([...ids,...body.ids])];
    else if(body)next=body.flagged?[...new Set([...ids,body.prospectId])]:ids.filter(id=>id!==body.prospectId);

    if(autoRemove.committed || autoRemove.rescinded){
      next=next.filter(id=>!globalThis.NZCFLWatchlistScope.shouldRemove(ctx.state,id,own,teamKey,autoRemove));
    }
    const response={ok:true,ids:next,autoRemove,cycleKey:ctx.cycleKey,version:row.version};
    if(!body && ids.length===next.length)return json(response,{headers:cacheHeaders});

    // The preference change and removals share one transaction and version
    // guard. On a concurrent flag edit, recompute from the winning row.
    const update=db.prepare('UPDATE private_watchlists SET ids=?,version=version+1 WHERE key=? AND version=?')
      .bind(JSON.stringify(next),ctx.key,row.version);
    let result;
    if(setting){
      const save=db.prepare(`INSERT INTO private_watchlist_preferences(team,committed,rescinded)
        SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM private_watchlists WHERE key=? AND version=?)
        ON CONFLICT(team) DO UPDATE SET committed=excluded.committed,rescinded=excluded.rescinded`)
        .bind(own,Number(autoRemove.committed),Number(autoRemove.rescinded),ctx.key,row.version);
      [,result]=await db.batch([save,update]);
    }else result=await update.run();
    if(result.meta.changes){
      response.version++;
      if(cleanup || setting)response.removed=ids.length-next.length;
      return json(response,{headers:cacheHeaders});
    }
    row=await readRow(ctx,db);
  }
  return fail('Watchlist changed elsewhere. Please retry.',409);
}
export async function onRequestGet({request,env}){
 try{
  const ctx=await context(request,env);if(ctx.error)return ctx.error;
  const expected=new URL(request.url).searchParams.get('cycleKey');
  if(expected!==null && expected!==ctx.cycleKey)return changedCycle();
  return await syncList(ctx,env,null);
 }catch{return fail('Could not load your team watchlist.',503);}
}
export async function onRequestPost({request,env}){
 try{
  const ctx=await context(request,env);if(ctx.error)return ctx.error;
  const body=await request.json().catch(()=>null);
  if(body?.cycleKey!==ctx.cycleKey)return changedCycle();
  return await syncList(ctx,env,body);
 }catch{return fail('Could not save your team watchlist. Try again.',503);}
}
