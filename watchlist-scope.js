(function(root){
  // Commissioner additions belong to the already-open class, not a new cycle.
  function classRoster(state){return (state.fullRoster || []).filter(p=>!p.supplementalClassEntry);}
  function sourceName(player){return player.originalName ?? player.name;}
  function classId(state){
    const rows=classRoster(state),first=rows[0] || {},last=rows.at(-1) || {};
    return [state.recruitingStage || 'hs',rows.length,first.metadataSeason || first.season || '',sourceName(first) || '',sourceName(last) || ''].join('|');
  }
  function key(state){return (state.watchlistCycleId ? state.watchlistCycleId+'|' : '')+classId(state);}
  function identity(state){return JSON.stringify([state.recruitingStage || 'hs',classRoster(state).map(p=>[p.rank,sourceName(p),p.position,p.metadataSeason || p.season || ''])]);}
  function teamRescinded(state,id,own,teamKey){
    if(!own)return false;
    let rescinded=false;
    for(const offer of state.offersByProspect?.[id] || []){
      if(teamKey(offer?.team)!==own)continue;
      if(!offer.rescinded)return false;
      rescinded=true;
    }
    return rescinded;
  }
  function shouldRemove(state,id,own,teamKey,settings){
    return !!((settings?.committed && state.prospects?.[id]?.commitTeam) ||
      (settings?.rescinded && teamRescinded(state,id,own,teamKey)));
  }
  // Use all flags, including players hidden by the current board filters.
  function cleanupGroups(state,ids,team,teamKey){
    const groups={committed:[],rescinded:[],both:[]}, own=teamKey(team);
    for(const id of new Set(ids)){
      const player=state.prospects?.[id];
      if(!player)continue;
      const rescinded=teamRescinded(state,id,own,teamKey);
      if(player.commitTeam)groups.committed.push(id);
      if(rescinded)groups.rescinded.push(id);
      if(player.commitTeam || rescinded)groups.both.push(id);
    }
    return groups;
  }
  root.NZCFLWatchlistScope={classRoster,sourceName,classId,key,identity,cleanupGroups,shouldRemove};
})(globalThis);
