import '../../cpr-rules.js';
import '../../auto-commits.js';
import '../../recruiting-limits.js';
function teamKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function overallValue(prospect) {
  const match = String((prospect && prospect.rating) || '').match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function starsForRank(rank) {
  const n = Number(rank);
  if (!n) return null;
  if (n <= 25) return 5;
  if (n <= 250) return 4;
  if (n <= 500) return 3;
  if (n <= 900) return 2;
  if (n <= 1700) return 1;
  return 0;
}

function ruleMatchesProspect(rule, prospect, offer) {
  if (!rule || !prospect) return false;
  if (rule.excludedPlayerIds?.includes(prospect.id)) return false;
  const selectedPlayers=rule.playerIds || rule.triggerIds;
  if(selectedPlayers?.length)return selectedPlayers.includes(prospect.id);
  const positions = Array.isArray(rule.positions)
    ? rule.positions.map((pos) => String(pos || '').trim().toUpperCase()).filter(Boolean)
    : String(rule.position || '').split(',').map((pos) => pos.trim().toUpperCase()).filter(Boolean);
  if (positions.length && !positions.includes(String(prospect.position || '').trim().toUpperCase())) return false;

  if (rule.stars !== '' && rule.stars != null) {
    const expectedStars = Number(rule.stars);
    if (Number.isFinite(expectedStars) && starsForRank(prospect.rank) !== expectedStars) return false;
  }

  const rankLimit = Number(rule.rankValue);
  if (Number.isFinite(rankLimit) && rankLimit > 0) {
    if (rule.rankMode === 'better') {
      if (Number(prospect.rank) > rankLimit) return false;
    } else if (rule.rankMode === 'worse') {
      if (Number(prospect.rank) <= rankLimit) return false;
    }
  }

  const overallLimit = Number(rule.overallValue);
  const overall = overallValue(prospect);
  if (Number.isFinite(overallLimit) && overallLimit > 0) {
    if (overall == null) return false;
    if (rule.overallMode === 'below') {
      if (overall >= overallLimit) return false;
    } else if (rule.overallMode === 'atMost' ? overall > overallLimit : overall < overallLimit) {
      return false;
    }
  }

  const scholarship = String(rule.scholarship || '').trim().toLowerCase();
  if (scholarship && globalThis.NZCFLAutoCommits.conditionalKind(prospect,offer) !== scholarship) return false;

  return true;
}

function normalizedRules(state) {
  return Array.isArray(state && state.conditionalRescinds) ? state.conditionalRescinds : [];
}

function activeOfferForTeam(offers, team) {
  return (offers || []).find((offer) => offer && !offer.rescinded && teamKey(offer.team) === teamKey(team)) || null;
}

export function previewConditionalRule(state,rule){
  const prospects=state.prospects || {},offers=state.offersByProspect || {};
  const commits=Object.values(prospects).filter(p=>teamKey(p.commitTeam)===teamKey(rule.team) && ruleMatchesProspect(rule,p,activeOfferForTeam(offers[p.id],rule.team)));
  const threshold=Math.max(1,Number(rule.count)||1),met=commits.length>=threshold;
  const targetRule=met?globalThis.NZCFLAutoCommits.rescindTargetRule(rule,commits,overallValue):null;
  const targets=[];
  if(targetRule)for(const p of Object.values(prospects)){
    if(p.commitTeam)continue;
    for(const offer of offers[p.id] || [])if(!offer.rescinded && teamKey(offer.team)===teamKey(rule.team) && ruleMatchesProspect(targetRule,p,offer))targets.push({id:offer.id,playerId:p.id,name:p.name});
  }
  const committed=commits.map(p=>({id:p.id,name:p.name}));
  return {met,count:commits.length,threshold,committed,targets,token:JSON.stringify([threshold,committed.map(p=>p.id).sort(),targets.map(o=>o.id).sort()])};
}

export function applyConditionalRescinds(state, options = {}) {
  const prospects = state.prospects || {};
  const offersByProspect = state.offersByProspect || {};
  const now = options.now || Date.now();
  const results = options.onlyRuleId ? [] : globalThis.NZCFLRecruitingLimits.apply(state, now);

  normalizedRules(state).forEach((rule) => {
    if (!rule || !rule.enabled || !rule.team || options.onlyRuleId && rule.id!==options.onlyRuleId) return;
    const threshold = Math.max(1, Number(rule.count) || 0);
    const team = rule.team;
    const matchingCommits = Object.keys(prospects).filter((pid) => {
      const prospect = prospects[pid];
      const offer = activeOfferForTeam(offersByProspect[pid], team);
      return prospect && teamKey(prospect.commitTeam) === teamKey(team) && ruleMatchesProspect(rule, prospect, offer);
    });

    if (matchingCommits.length < threshold) return;

    const targetRule = globalThis.NZCFLAutoCommits.rescindTargetRule(rule, matchingCommits.map(pid => prospects[pid]), overallValue);
    if (!targetRule) return;
    let rescinded = 0;
    const prospectOnlyRule = { ...targetRule, scholarship: '' };
    Object.keys(offersByProspect).forEach((pid) => {
      const prospect = prospects[pid];
      if (!prospect || prospect.commitTeam || !ruleMatchesProspect(prospectOnlyRule, prospect, null)) return;
      (offersByProspect[pid] || []).forEach((offer) => {
        if (!offer || offer.rescinded || teamKey(offer.team) !== teamKey(team)) return;
        if (!ruleMatchesProspect(targetRule, prospect, offer)) return;
        offer.rescinded = true;
        offer.rescindedAt = now;
        offer.rescindReason = `Conditional rescind: ${rule.name || 'rule met'}`;
        offer.conditionalRescindRuleId = rule.id || '';
        rescinded++;
      });
    });

    if (rescinded) {
      rule.lastTriggeredAt = now;
      rule.lastMatchedCommitCount = matchingCommits.length;
      rule.lastRescindedCount = rescinded;
      results.push({ ruleId: rule.id || '', team, matchedCommits: matchingCommits.length, rescinded });
    }
  });

  state.offersByProspect = offersByProspect;
  state.conditionalRescinds = normalizedRules(state);
  return results;
}
