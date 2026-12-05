import {teamKey} from './teams-util.js';

const nameKey=value=>String(value || '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export function coachNames(user){return [...new Set([user?.username,user?.displayName,...(user?.coachNames || [])].map(nameKey).filter(Boolean))];}
export function offerCoachId(offer){
  return String(offer?.coachDiscordId || '').trim() || String(offer?.id || '').match(/^o_(\d{17,20})_/)?.[1] || '';
}

// Offer ownership is set by the authenticated writer, never a submitted coach ID.
// Keep the original owner when another coach takes over a team or edits its offer.
export function stampOfferCoaches(previous,incoming,user){
  const prior=new Map([...Object.values(previous?.offersByProspect || {}).flat(),...(previous?.unmatched || [])].map(o=>[o.id,o]));
  for(const offer of [...Object.values(incoming.offersByProspect || {}).flat(),...(incoming.unmatched || [])]){
    const old=prior.get(offer.id);
    const owner=old ? old.coachDiscordId : teamKey(offer.team)===teamKey(user.team)?user.discordId:'';
    if(owner)offer.coachDiscordId=owner;else delete offer.coachDiscordId;
  }
}

export async function coachDirectory(env){
  const names=new Map();let cursor;
  do{
    const page=await env.AUTH_KV.list({prefix:'discord:user:',...(cursor?{cursor}:{})});
    for(let start=0;start<page.keys.length;start+=20){
      const users=await Promise.all(page.keys.slice(start,start+20).map(key=>env.AUTH_KV.get(key.name,'json')));
      for(const user of users){
        if(!user?.discordId)continue;
        for(const name of coachNames(user)){
          if(!names.has(name))names.set(name,new Set());
          names.get(name).add(String(user.discordId));
        }
      }
    }
    cursor=page.list_complete?null:page.cursor;
  }while(cursor);
  return new Map([...names].filter(([,ids])=>ids.size===1).map(([name,ids])=>[name,[...ids][0]]));
}

export async function attributeArchiveCoaches(env,payload){
  const offers=Object.values(payload.offers || {}).flat();
  if(!offers.some(o=>!offerCoachId(o) && nameKey(o.coach)))return payload;
  const directory=await coachDirectory(env);
  for(const offer of offers){
    const owner=offerCoachId(offer) || directory.get(nameKey(offer.coach));
    if(owner)offer.coachDiscordId=owner;
  }
  return payload;
}

export async function legacyArchiveCoaches(env,archiveId,payload){
  const db=env.LEAGUE_DB;
  await db.prepare('CREATE TABLE IF NOT EXISTS recruiting_archive_coaches (archive_id TEXT NOT NULL, coach_name TEXT NOT NULL, discord_id TEXT NOT NULL, PRIMARY KEY(archive_id,coach_name))').run();
  const saved=await db.prepare('SELECT coach_name,discord_id FROM recruiting_archive_coaches WHERE archive_id=?').bind(archiveId).all();
  const owners=new Map(saved.results.map(row=>[row.coach_name,row.discord_id]));
  const missing=[...new Set(Object.values(payload.offers || {}).flat().filter(o=>!offerCoachId(o)).map(o=>nameKey(o.coach)).filter(name=>name && !owners.has(name)))];
  if(missing.length){
    const directory=await coachDirectory(env);
    const writes=missing.filter(name=>directory.has(name)).map(name=>db.prepare('INSERT OR IGNORE INTO recruiting_archive_coaches (archive_id,coach_name,discord_id) VALUES (?,?,?)').bind(archiveId,name,directory.get(name)));
    for(let start=0;start<writes.length;start+=50)await db.batch(writes.slice(start,start+50));
    // Read the winning mapping if simultaneous requests resolved the same name.
    const current=await db.prepare('SELECT coach_name,discord_id FROM recruiting_archive_coaches WHERE archive_id=?').bind(archiveId).all();
    for(const row of current.results)owners.set(row.coach_name,row.discord_id);
  }
  return owners;
}

function archivedHighSchoolRank(player,id){
  const rank=Number(player.rank);
  if(Number.isSafeInteger(rank) && rank>0)return rank;
  // High school prospect IDs were created from the original recruit rank,
  // including in older snapshots that omitted the separate rank field.
  const saved=Number(String(id).match(/^r([1-9]\d*)$/)?.[1]);
  return Number.isSafeInteger(saved)?saved:null;
}
function archivedOverall(player){
  const value=player.overall ?? String(player.rating || '').split('/')[0];
  const overall=String(value).trim()?Number(value):NaN;
  return Number.isFinite(overall) && overall>=0?overall:-Infinity;
}

export function personalArchive(payload,user,legacyOwners=new Map(),stage=''){
  const ids=new Set([String(user.discordId),...(user.coachHistoryIds || []).map(String)]),schools=new Map();
  for(const [id,player] of Object.entries(payload.prospects || {})){
    if(!player.commitTeam)continue;
    const teamOffers=(payload.offers?.[id] || []).filter(o=>teamKey(o.team)===teamKey(player.commitTeam));
    const active=teamOffers.filter(o=>!o.rescinded),winning=active.length?active:teamOffers;
    // Never credit someone just because they now coach the committed school.
    const offers=winning.filter(o=>ids.has(offerCoachId(o) || legacyOwners.get(nameKey(o.coach))));
    if(!offers.length)continue;
    const key=teamKey(player.commitTeam);
    if(!schools.has(key))schools.set(key,{team:player.commitTeam,commits:[]});
    const commit={...player,id,offers};
    if(stage==='hs')commit.rank=archivedHighSchoolRank(player,id);
    schools.get(key).commits.push(commit);
  }
  const result=[...schools.values()].sort((a,b)=>a.team.localeCompare(b.team));
  for(const school of result)school.commits.sort((a,b)=>(Number(a.rank)||Infinity)-(Number(b.rank)||Infinity) || (stage==='hs'?archivedOverall(b)-archivedOverall(a):0) || a.name.localeCompare(b.name));
  return result;
}
