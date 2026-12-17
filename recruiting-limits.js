// Shared by the board, the auto-commit worker and the transactional API.
(function(root){
  const auto = root.NZCFLAutoCommits;
  const positions = ['QB','RB','WR','TE','OL','DL','LB','CB','S','K','P'];
  const types = {total:'Total', scholarship:'Scholarship', walkon:'Walk-on'};

  function fields(stage){
    const result = {};
    for(const row of ['all', ...positions, 'active']){
      for(const [kind, label] of Object.entries(types)){
        const active = row === 'active';
        if(active && kind === 'total') continue;
        if(stage === 'transfer' && kind !== (active ? 'scholarship' : 'total')) continue;
        const id = row + '-' + kind;
        const scope = row === 'all' ? '' : row === 'active' ? 'active ' : row + ' ';
        result[id] = {label:scope + label.toLowerCase() + (active ? ' offers' : ' commitments'),
          max:active ? null : kind === 'walkon' ? 15 : 200};
      }
    }
    return result;
  }

  function validate(stage, values){
    if(!values || typeof values !== 'object' || Array.isArray(values)) throw Error('Invalid recruiting limits.');
    const allowed = fields(stage);
    for(const [id, value] of Object.entries(values)){
      if(!Object.hasOwn(allowed,id)) throw Error('Unknown limit for this recruiting stage.');
      const {label,max} = allowed[id];
      if(!Number.isSafeInteger(value) || value < 0 || (max !== null && value > max))
        throw Error('Enter a whole number ' + (max === null ? 'of 0 or more' : 'from 0 to ' + max) + ' for ' + label + '.');
    }
  }

  // A commitment contributes to both its position and the class, and to
  // both the combined total and its own type within each of those rows.
  function buckets(position, kind){
    const pos = String(position || '').trim().toUpperCase();
    return [pos + '-' + kind, pos + '-total', 'all-' + kind, 'all-total'];
  }

  function tracker(state, {team, active = false} = {}){
    const limits = state.recruitingLimits || {};
    const usage = new Map();
    if(team) usage.set(auto.key(team), {});
    else for(const key of Object.keys(limits)) usage.set(key, {});
    const definitions = fields(state.recruitingStage);

    function addCommit(key, position, kind){
      const counts = usage.get(key);
      if(counts) for(const id of buckets(position,kind)) counts[id] = (counts[id] || 0) + 1;
    }
    function addOffer(key, kind){
      const counts = usage.get(key), id = 'active-' + kind;
      if(counts) counts[id] = (counts[id] || 0) + 1;
    }
    if(usage.size) for(const [id,p] of Object.entries(state.prospects || {})){
      if(p.commitTeam){
        const key = auto.key(p.commitTeam);
        if(usage.has(key)) addCommit(key, p.position, auto.commitKind(state,id,p));
      } else if(active){
        for(const offer of state.offersByProspect?.[id] || []){
          if(offer.rescinded) continue;
          const key = auto.key(offer.team);
          if(usage.has(key)) addOffer(key, auto.offerKind(state,p,offer));
        }
      }
    }
    // When validating an edit or a full board save, the candidate is already
    // in the count. Check room immediately before that offer or auto-commit.
    function reached(key, id, included = false){
      const cap = limits[key]?.values[id];
      if(cap == null || (usage.get(key)?.[id] || 0) - Number(included) < cap) return '';
      return definitions[id].label + ' (' + cap + ')';
    }
    function commitCap(key, position, kind, included = false){
      if(!limits[key]) return '';
      for(const id of buckets(position,kind)){
        const reason = reached(key,id,included);
        if(reason) return reason;
      }
      return '';
    }
    function offerError(key, position, kind, included = false){
      const reason = commitCap(key,position,kind) || reached(key,'active-' + kind,included);
      return reason ? 'Limit reached for ' + reason + '. Review your limits in the Rescind Center.' : '';
    }
    return {usage, addCommit, addOffer, commitCap, offerError};
  }

  function offerError(state, p, offer, included = false){
    const key = auto.key(offer.team);
    if(!p || !state.recruitingLimits?.[key]) return '';
    return tracker(state,{team:offer.team,active:true}).offerError(key,p.position,auto.offerKind(state,p,offer),included);
  }

  function targets(state, team){
    const limits = tracker(state,{team}), result = [];
    if(!limits.usage.size) return result;
    for(const [id,offers] of Object.entries(state.offersByProspect || {})){
      const p = state.prospects?.[id];
      if(!p || p.commitTeam) continue;
      for(const offer of offers){
        if(offer.rescinded) continue;
        const key = auto.key(offer.team);
        if(!limits.usage.has(key)) continue;
        const kind = auto.offerKind(state,p,offer);
        const reason = limits.commitCap(key,p.position,kind);
        if(reason) result.push({offer,playerId:id,name:p.name,kind,reason});
      }
    }
    return result;
  }

  function apply(state, now = Date.now()){
    if(!state.recruitingLimits) return [];
    const results = new Map();
    for(const {offer,reason} of targets(state)){
      offer.rescinded = true;
      offer.rescindedAt = now;
      offer.rescindReason = 'Commitment cap reached for ' + reason;
      if(!results.has(offer.team)) results.set(offer.team,{team:offer.team,rescinded:0});
      results.get(offer.team).rescinded++;
    }
    return [...results.values()];
  }

  root.NZCFLRecruitingLimits = {positions, types, fields, validate, tracker, offerError, targets, apply};
})(globalThis);
