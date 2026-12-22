import { canModerate, getCurrentUser, json } from '../../_lib/auth.js';
import { readTeamClaim, teamKey, vacateTeam } from '../../_lib/teams-util.js';

export async function onRequestPost({ request, env }) {
  const admin = await getCurrentUser(request, env);
  if (!admin || !canModerate(env, admin)) {
    return json({ ok: false, error: 'Moderator access required.' }, { status: 403 });
  }
  const body = await request.json().catch(() => ({}));
  const requestedClaim = body.team && await readTeamClaim(env, body.team);
  const discordId = String(body.discordId || '').trim() || requestedClaim?.discordId;
  if (!discordId) return json({ ok: false, error: 'Enter a Discord ID or linked team.' }, { status: 400 });

  const userKey = `discord:user:${discordId}`;
  const user = await env.AUTH_KV.get(userKey, 'json');
  if (!user) return json({ ok: false, error: 'No linked account found.' }, { status: 404 });

  const oldTeam = user.team || body.team;
  if (body.team && teamKey(body.team) !== teamKey(oldTeam)) {
    return json({ ok: false, error: 'The linked team has changed. Refresh Teams before trying again.' }, { status: 409 });
  }
  const claim = body.team ? requestedClaim : oldTeam && await readTeamClaim(env, oldTeam);
  if (claim && claim.discordId !== discordId) {
    return json({ ok: false, error: 'The linked coach has changed. Refresh Teams before trying again.' }, { status: 409 });
  }
  if (!user.team && !claim) return json({ ok: true, user, rescindedOffers: 0 });
  await vacateTeam(env, oldTeam, discordId);
  user.team = '';
  user.updatedAt = Date.now();
  await env.AUTH_KV.put(userKey, JSON.stringify(user));

  return json({ ok: true, user, rescindedOffers: 0 });
}
