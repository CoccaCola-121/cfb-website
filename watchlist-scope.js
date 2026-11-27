(function(root){
  // Commissioner additions belong to the already-open class, not a new cycle.
  function classRoster(state){return (state.fullRoster || []).filter(p=>!p.supplementalClassEntry);}
  function classId(state){
    const rows=classRoster(state),first=rows[0] || {},last=rows.at(-1) || {};
    return [state.recruitingStage || 'hs',rows.length,first.metadataSeason || first.season || '',first.name || '',last.name || ''].join('|');
  }
  function key(state){return (state.watchlistCycleId ? state.watchlistCycleId+'|' : '')+classId(state);}
  function identity(state){return JSON.stringify([state.recruitingStage || 'hs',classRoster(state).map(p=>[p.rank,p.name,p.position,p.metadataSeason || p.season || ''])]);}
  root.NZCFLWatchlistScope={classRoster,classId,key,identity};
})(globalThis);
