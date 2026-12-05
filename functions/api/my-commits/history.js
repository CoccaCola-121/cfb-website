import {getCurrentUser,json} from '../../_lib/auth.js';
import {legacyArchiveCoaches,personalArchive} from '../../_lib/coach-history.js';

const headers={'cache-control':'private, no-store'};
export async function onRequestGet({request,env}){
  const user=await getCurrentUser(request,env);
  if(!user)return json({ok:false,error:'Sign in to view your recruiting history.'},{status:401,headers});
  const id=new URL(request.url).searchParams.get('cycle');
  if(id && !/^\d{4}-(hs|cpr|transfer)$/.test(id))return json({ok:false,error:'Invalid recruiting cycle.'},{status:400,headers});
  try{
    if(!id){
      const rows=await env.LEAGUE_DB.prepare('SELECT id,season,stage,saved_at FROM recruiting_archives ORDER BY season DESC,CASE stage WHEN \'cpr\' THEN 0 WHEN \'transfer\' THEN 1 ELSE 2 END').all();
      return json({ok:true,ownerId:user.discordId,archives:rows.results,retention:20},{headers});
    }
    const rows=await env.LEAGUE_DB.prepare('SELECT a.season,a.stage,a.saved_at,c.content FROM recruiting_archives a JOIN recruiting_archive_chunks c ON c.archive_id=a.id WHERE a.id=? ORDER BY c.part').bind(id).all();
    if(!rows.results.length)return json({ok:false,error:'This cycle is no longer archived.'},{status:404,headers});
    const first=rows.results[0],payload=JSON.parse(rows.results.map(row=>row.content).join(''));
    const owners=await legacyArchiveCoaches(env,id,payload);
    const schools=personalArchive(payload,user,owners,first.stage);
    return json({ok:true,ownerId:user.discordId,cycle:{id,season:first.season,stage:first.stage,savedAt:first.saved_at},schools,total:schools.reduce((n,s)=>n+s.commits.length,0)},{headers});
  }catch(error){
    if(!id && String(error.message).includes('no such table'))return json({ok:true,ownerId:user.discordId,archives:[],retention:20},{headers});
    return json({ok:false,error:'Recruiting history is temporarily unavailable. Please retry.'},{status:503,headers});
  }
}
