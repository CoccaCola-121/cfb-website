import { accessLevel, canCommission, canModerate, getCurrentUser, json } from '../_lib/auth.js';
import { getAllTeams, teamKey, isContractedTeam } from '../_lib/teams-util.js';

async function listAllKeys(env, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await env.AUTH_KV.list({ prefix, cursor });
    keys.push(...page.keys);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return keys;
}

async function readRows(env, names) {
  const rows = new Map();
  // Workers KV supports up to 100 keys per bulk read.
  for (let i = 0; i < names.length; i += 100) {
    const batch = await env.AUTH_KV.get(names.slice(i, i + 100), 'json');
    for (const [key, row] of batch) rows.set(key, row);
  }
  return rows;
}

function linkRow(env, row) {
  return {
    team: row.team,
    discordId: row.discordId,
    displayName: row.displayName || row.username || '',
    username: row.username || '',
    avatar: row.avatar || '',
    accessLevel: accessLevel(env, row),
    isModerator: canModerate(env, row),
    isCommissioner: canCommission(env, row),
  };
}

export async function onRequestGet({ request, env }) {
  const [user, teamKeys, userKeys, teams] = await Promise.all([
    getCurrentUser(request, env), listAllKeys(env, 'team:'),
    listAllKeys(env, 'discord:user:'), getAllTeams(env),
  ]);
  const claims = await readRows(env, teamKeys.map(key => key.name));
  const profiles = new Set(userKeys.map(key => key.name));
  // A new claim can be visible before its profile appears in the key listing.
  for (const row of claims.values()) {
    if (row?.discordId) profiles.add('discord:user:' + row.discordId);
  }
  const users = await readRows(env, [...profiles]);
  const links = {};
  for (const key of teamKeys) {
    const row = claims.get(key.name);
    if (!row || !row.team || !row.discordId || isContractedTeam(row.team)) continue;
    const linkedUser = users.get(`discord:user:${row.discordId}`);
    links[teamKey(row.team)] = linkRow(env, {
      team: row.team,
      discordId: row.discordId,
      displayName: linkedUser ? (linkedUser.displayName || linkedUser.username || '') : '',
      username: linkedUser ? (linkedUser.username || '') : '',
      avatar: linkedUser ? (linkedUser.avatar || '') : '',
      accessLevel: linkedUser ? linkedUser.accessLevel : '',
      role: linkedUser ? linkedUser.role : '',
    });
  }
  for (const key of userKeys) {
    const row = users.get(key.name);
    if (!row || !row.team || !row.discordId || isContractedTeam(row.team)) continue;
    const keyName = teamKey(row.team);
    if (!links[keyName]) links[keyName] = linkRow(env, row);
  }
  const claimed = Object.keys(links).filter((key) => {
    return !user || links[key].discordId !== user.discordId;
  });
  return json({
    teams: teams.filter(t=>!isContractedTeam(t.region)),
    historicalTeams: teams.filter(t=>isContractedTeam(t.region)),
    claimedTeams: claimed,
    links,
  });
}
