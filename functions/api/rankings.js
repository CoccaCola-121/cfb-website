import '../../scholarship-history.js';
import {json} from '../_lib/auth.js';
import {teamKey} from '../_lib/teams-util.js';

const sheet = 'https://docs.google.com/spreadsheets/d/1PtllMf9W9eSQNKfzAP1N8ybNlDy4oT9oYjHIeRKdCTM/gviz/tq?tqx=out:csv&headers=1&gid=823322821&range=A1%3AD400';
const refreshMs = 5 * 60 * 1000;

export function parseRankings(csv) {
  const rows = globalThis.NZCFLScholarshipHistory.parseCsv(csv);
  const header = rows.shift()?.map(value => value.trim().toLowerCase());
  if (header?.[0] !== 'rank' || header[2] !== 'score' || header[3] !== '# of recruits') {
    throw Error('Unexpected 247 columns');
  }
  const teams = Object.create(null);
  for (const [rank, name, score, recruits] of rows) {
    const key = teamKey(name);
    if (!key || !Number.isSafeInteger(+rank) || +rank < 1 ||
        !score?.trim() || !Number.isFinite(+score) || +score < 0 ||
        !recruits?.trim() || !Number.isSafeInteger(+recruits) || +recruits < 0) continue;
    teams[key] = {rank: +rank, score: +score, recruits: +recruits};
  }
  if (!Object.keys(teams).length) throw Error('No 247 rankings');
  // The sheet numbers rows independently. Share the best place for a score
  // without closing gaps or changing places when the UI filters schools.
  const groups = new Map();
  for (const entry of Object.values(teams)) {
    const score = entry.recruits ? entry.score.toFixed(3) : '0.000';
    if (!groups.has(score)) groups.set(score, []);
    groups.get(score).push(entry);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const rank = Math.min(...group.map(entry => entry.rank));
    for (const entry of group) {
      entry.rank = rank;
      entry.tied = true;
    }
  }
  return teams;
}

export async function onRequestGet({request, waitUntil}) {
  const cache = globalThis.caches?.default;
  const key = new URL('/api/rankings/247-v2', request.url).href;
  let saved;
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) saved = await hit.json().catch(() => null);
  }
  if (saved && Date.now() - saved.fetchedAt < refreshMs) return json(saved);

  try {
    const response = await fetch(sheet, {signal: AbortSignal.timeout(8000)});
    if (!response.ok) throw Error('247 source unavailable');
    const teams = parseRankings(await response.text());
    const data = {ok: true, teams, fetchedAt: Date.now()};
    // Keep the last successful read for a day in case Sheets is temporarily down.
    if (cache) waitUntil(cache.put(key, json(data, {headers: {'cache-control': 'public, max-age=86400'}})).catch(() => {}));
    return json(data);
  } catch {
    if (saved) return json({...saved, stale: true});
    return json({ok: false, error: '247 rankings are temporarily unavailable.'}, {status: 503});
  }
}
