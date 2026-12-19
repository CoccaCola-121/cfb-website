import {getCurrentUser, canModerate, json} from '../../_lib/auth.js';
import {teamKey} from '../../_lib/teams-util.js';
import {ensureModLog, ownConditionalLogDetail, readableLogDetails} from '../../_lib/mod-log.js';

const PAGE_SIZE = 50;
const ACTOR_ID = "CAST(json_extract(actor, '$.id') AS TEXT)";
const LEGACY_SAVE = 'Published league changes';
const SETTINGS = 'Updated league settings';

function visibleEntry(row) {
  const actor = JSON.parse(row.actor);
  let details = JSON.parse(row.details);
  if (row.action === LEGACY_SAVE) {
    details = details.filter(detail => !ownConditionalLogDetail(detail, actor.team));
    // Old saves could contain only the moderator's own recruiting activity.
    if (!details.length || (row.status === 'completed' && actor.team && details.every(detail => {
      const match = detail.match(/^Changed offer: (.+?) → .+ \(([^)]+)\)$/);
      return match && teamKey(match[1]) === teamKey(actor.team) &&
        match[2].split(', ').every(field => ['rescinded','rescindedAt','rescindReason','conditionalRescindRuleId'].includes(field));
    }))) return null;
  }
  return {...row, actor, action:row.action === LEGACY_SAVE ? SETTINGS : row.action, details:readableLogDetails(details)};
}

async function readEntries(db, {moderator, action, before = Number.MAX_SAFE_INTEGER}, count) {
  const where = ["action <> 'League save attempt'", 'id < ?'];
  const filters = [];
  if (moderator) {
    where.push(ACTOR_ID + ' = ?');
    filters.push(moderator);
  }
  if (action) {
    where.push(action === SETTINGS ? 'action IN (?, ?)' : 'action = ?');
    filters.push(action);
    if (action === SETTINGS) filters.push(LEGACY_SAVE);
  }
  const query = db.prepare('SELECT * FROM moderation_log WHERE ' + where.join(' AND ') + ' ORDER BY id DESC LIMIT ?');
  const entries = [];
  // Paginate visible actions, even when an entire batch of older saves is hidden.
  while (entries.length < count) {
    const {results} = await query.bind(before, ...filters, PAGE_SIZE + 1).all();
    for (const row of results) {
      const entry = visibleEntry(row);
      if (entry) entries.push(entry);
      if (entries.length === count) break;
    }
    if (results.length <= PAGE_SIZE) break;
    before = results.at(-1).id;
  }
  return entries;
}

async function filterOptions(db) {
  // SQLite returns the actor from the MAX(id) row. Keep the latest name per Discord account.
  const {results} = await db.prepare(`
    SELECT MAX(id) AS id, actor, action FROM moderation_log
    WHERE action <> 'League save attempt'
    GROUP BY ${ACTOR_ID}, action ORDER BY id DESC
  `).all();
  const moderators = new Map(), actions = new Set();
  for (const row of results) {
    let actor = JSON.parse(row.actor);
    const id = String(actor.id || '');
    if (row.action === LEGACY_SAVE) {
      if (moderators.has(id) && actions.has(SETTINGS)) continue;
      // Don't expose an actor or action that only occurs on hidden legacy rows.
      const [visible] = await readEntries(db, {moderator:id, action:LEGACY_SAVE}, 1);
      if (!visible) continue;
      actor = visible.actor;
      actions.add(SETTINGS);
    } else {
      actions.add(row.action);
    }
    if (id && !moderators.has(id)) moderators.set(id, {id, name:actor.name || id});
  }
  return {moderators:[...moderators.values()].sort((a,b) => a.name.localeCompare(b.name)), actions:[...actions].sort()};
}

export async function onRequestGet({request,env}) {
  const user = await getCurrentUser(request,env);
  if (!user || !canModerate(env,user)) return json({ok:false,error:'Moderator access required.'},{status:403});
  try {
    await ensureModLog(env);
    const params = new URL(request.url).searchParams;
    const before = Number(params.get('before')) || undefined;
    const query = {before, moderator:params.get('moderator'), action:params.get('action')};
    const rows = await readEntries(env.LEAGUE_DB, query, PAGE_SIZE + 1);
    const entries = rows.slice(0, PAGE_SIZE);
    const next = rows.length > PAGE_SIZE ? entries.at(-1).id : null;
    const filters = before ? undefined : await filterOptions(env.LEAGUE_DB);
    return json({ok:true, entries, next, filters},{headers:{'cache-control':'private, no-store'}});
  } catch {
    return json({ok:false,error:'Could not load the moderation log.'},{status:503});
  }
}
