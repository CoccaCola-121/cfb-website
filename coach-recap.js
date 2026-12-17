(function(root){
  const auto=root.NZCFLAutoCommits;
  function timestamp(value){
    const n=typeof value==='number'?value:Date.parse(value);
    return n>0 && n<=8.64e15?n:0;
  }
  const typeLabel=kind=>kind==='scholarship'?'Scholarship':'Walk-on';
  const primary=school=>/^#[0-9a-f]{6}$/i.test(school?.primary)?school.primary:'#667384';

  // Rebuild from the current private watchlist and board, never a public activity log.
  function collect(state, team, watchlist, baseline){
    const own=auto.key(team), watched=new Set(watchlist), since=baseline?.at || 0;
    const result={wins:[],watch:[],stars:[]};
    for(const [id,p] of Object.entries(state.prospects || {})){
      const winner=auto.key(p.commitTeam);
      if(winner && winner!==baseline?.commits?.[id]){
        const override=state.manualCommitOverrides?.[id];
        const at=auto.key(override?.team)===winner?timestamp(override.updatedAt):timestamp(p.commitSource?.timestamp);
        const row={id,team:p.commitTeam,at,action:'Committed to '+p.commitTeam};
        if(own===winner)result.wins.push({...row,action:typeLabel(auto.commitKind(state,id,p))});
        if(state.recruitingStage==='hs' && p.rank>0 && p.rank<=25)result.stars.push(row);
        if(watched.has(id))result.watch.push(row);
      }
      if(!watched.has(id))continue;
      for(const o of state.offersByProspect?.[id] || []){
        if(!o.team || auto.key(o.team)===own)continue;
        const event=(time,action)=>{
          const at=timestamp(time);
          if(!baseline || at>since)result.watch.push({id,at,team:o.team,action:o.team+' '+action});
        };
        const upgrade=(o.editHistory || []).find(e=>(e.changes || []).some(s=>/offer type:\s*walk[- ]?on\s*(?:→|->)\s*scholarship/i.test(s)));
        const initial=upgrade?'walkon':auto.offerKind(state,p,o);
        event(o.createdAt,initial==='scholarship'?'offered a scholarship':'offered a walk-on spot');
        if(upgrade)event(upgrade.editedAt,'upgraded to scholarship');
        if(o.rescinded)event(o.rescindedAt,'withdrew its offer');
      }
    }
    for(const rows of Object.values(result))rows.sort((a,b)=>b.at-a.at || state.prospects[a.id].rank-state.prospects[b.id].rank);
    return result;
  }

  const titles={wins:'Your commitments',watch:'Watchlist activity',stars:'Five-star commitments'};
  const short={wins:'Wins',watch:'Watchlist',stars:'5-star'};
  const empty={wins:'No new commitments for your team.',watch:'No new activity for your flagged recruits.',stars:'No new five-star commitments.'};
  const date=at=>new Date(at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const flag='<svg aria-hidden="true" width="14" height="17" viewBox="0 0 16 18" fill="none"><path d="M2 17V2m0 1c5-4 7 3 12-1v8c-5 4-7-3-12 1" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  function render({state,team,watchlist,watchReady,watchError,recap,watchOnly,escape,brand}){
    const {baseline,full,collapsed,busy,error}=recap;
    const groups=watchOnly?['watch']:state.recruitingStage==='hs'?['wins','watch','stars']:['wins','watch'];
    const focus=groups.includes(recap.focus)?recap.focus:groups[0];
    const rows=collect(state,team,watchlist,full?null:baseline);
    const period=full || !baseline?'Class to date':baseline.seen?'Since '+date(baseline.at):
      `<time datetime="${new Date(baseline.at).toISOString()}" title="${date(baseline.at)}">Since last sign-in</time>`;
    const button=(action,label,extra='')=>`<button type="button" data-recap="${action}" ${extra}>${label}</button>`;
    const status=error?`<div role="alert" class="rb-recap-error">${escape(error)} ${button('retry','Retry')}</div>`:'';
    const title=watchOnly?'Watchlist activity':'Recruiting recap';
    const total=groups.reduce((n,k)=>n+rows[k].length,0);
    const controls=baseline?button('period',full?'Recent updates':'Class to date'):'';
    const seen=!watchOnly && !full && total && watchReady?button('seen',busy?'Saving…':'Mark seen',busy?'disabled':''):'';
    const summary=`<div class="rb-recap-head">
      <button type="button" class="rb-recap-title" data-recap="toggle" aria-expanded="${!collapsed}">
        <span class="rb-recap-caret" aria-hidden="true"></span>${title}${watchOnly?' · '+rows.watch.length:''}
      </button><span class="rb-recap-period">${period}</span>
      <div class="rb-recap-controls">${controls}${seen}</div></div>`;
    if(collapsed)return `<section class="rb-recap">${summary}${status}</section>`;

    function row(r,group){
      const p=state.prospects[r.id];
      const rank=state.recruitingStage==='hs' && p.rank?'#'+p.rank:'';
      const school=brand(r.team);
      const icon=group==='wins'?escape(p.position || '—'):escape(school?.abbrev || r.team.slice(0,3).toUpperCase());
      const color=primary(school);
      return `<a class="rb-recap-row" data-open-prospect="${escape(r.id)}" href="/prospect/${encodeURIComponent(r.id)}">
        <span class="rb-recap-icon" style="--school:${color}">${icon}</span>
        <span class="rb-recap-player"><strong>${escape(p.name)}</strong>
          <small>${escape([rank,group==='wins'?'':p.position,r.action].filter(Boolean).join(' · '))}</small>
        </span>
        ${r.at?`<time datetime="${new Date(r.at).toISOString()}">${date(r.at)}</time>`:''}
      </a>`;
    }
    function list(group,all){
      const data=rows[group], size=all?15:group==='wins'?2:3;
      const last=Math.max(0,Math.ceil(data.length/size)-1);
      const page=all?Math.min(last,recap.page || 0):0;
      const start=page*size;
      if(group==='watch' && !watchReady)return '<p class="rb-recap-empty">'+(watchError?'Watchlist unavailable. '+button('reload','Retry'):'Waiting for your watchlist.')+'</p>';
      if(!data.length)return `<p class="rb-recap-empty">${group==='watch' && !watchlist.length?'Flag recruits to follow their offers and decisions.':empty[group]}</p>`;
      const controls=all && last?`<div class="rb-recap-pages">${button('prev','Previous',page?'':'disabled')}<span>${page+1} / ${last+1}</span>${button('next','Next',page<last?'':'disabled')}</div>`:'';
      return data.slice(start,start+size).map(r=>row(r,group)).join('')+controls;
    }
    if(watchOnly)return `<section class="rb-recap rb-recap-watch">${summary}${status}<div class="rb-recap-list">${list('watch',true)}</div></section>`;
    const tabs=groups.map(k=>button('focus-'+k,short[k]+' · '+rows[k].length,'aria-pressed="'+(focus===k)+'"')).join('');
    function card(k){
      const n=rows[k].length;
      const label=k==='watch'?flag:k==='stars'?'<span class="rb-recap-stars" aria-hidden="true">★★★★★</span>':'';
      const header=k==='wins'?`<div class="rb-recap-hero" style="--school:${primary(brand(team))}"><span class="rb-recap-score">${n}</span>
        <div><h3>${titles[k]}</h3><span>${escape(team)}</span></div></div>`:
        `<div class="rb-recap-label">${label}<h3>${titles[k]}</h3><span>${n}</span></div>`;
      const more=n>(k==='wins'?2:3)?button('expand-'+k,recap.expanded===k?'Close list':'View all '+n,'aria-expanded="'+(recap.expanded===k)+'"'):'';
      return `<section class="rb-recap-card rb-recap-${k}" data-focused="${focus===k}">${header}${list(k,false)}${more}</section>`;
    }
    const expanded=groups.includes(recap.expanded)?recap.expanded:'';
    return `<section class="rb-recap" aria-label="Recruiting recap">
      ${summary}${status}<div class="rb-recap-tabs">${tabs}</div>
      <div class="rb-recap-grid">${groups.map(card).join('')}</div>
      ${expanded?`<section class="rb-recap-list"><div class="rb-recap-label"><h3>${titles[expanded]}</h3>${button('close','Close list')}</div>${list(expanded,true)}</section>`:''}
    </section>`;
  }
  root.NZCFLCoachRecap={collect,render};
})(globalThis);
