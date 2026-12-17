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
        const row={id,team:p.commitTeam,at,kind:'commit',action:'Committed to '+p.commitTeam};
        if(own===winner)result.wins.push({...row,action:typeLabel(auto.commitKind(state,id,p))});
        if(state.recruitingStage==='hs' && p.rank>0 && p.rank<=25)result.stars.push(row);
        if(watched.has(id))result.watch.push(row);
      }
      if(!watched.has(id))continue;
      for(const o of state.offersByProspect?.[id] || []){
        if(!o.team || auto.key(o.team)===own)continue;
        const event=(time,kind,action,offerType)=>{
          const at=timestamp(time);
          if(baseline && at<=since)return;
          const item={id,at,kind,team:o.team,action:o.team+' '+action,offerType};
          if(kind==='offer' && o.requestId)item.request=o.requestId;
          if(kind==='rescind' && /^mass rescind$/i.test(o.rescindReason))item.mass=true;
          result.watch.push(item);
        };
        const upgrade=(o.editHistory || []).find(e=>(e.changes || []).some(s=>/offer type:\s*walk[- ]?on\s*(?:→|->)\s*scholarship/i.test(s)));
        const current=auto.offerKind(state,p,o),initial=upgrade?'walkon':current;
        event(o.createdAt,'offer',initial==='scholarship'?'offered a scholarship':'offered a walk-on spot',initial);
        if(upgrade)event(upgrade.editedAt,'upgrade','upgraded to scholarship');
        if(o.rescinded)event(o.rescindedAt,'rescind','withdrew its offer',current);
      }
    }
    for(const rows of Object.values(result))rows.sort((a,b)=>b.at-a.at || state.prospects[a.id].rank-state.prospects[b.id].rank);
    return result;
  }

  // The input is newest first and already limited to the coach's flags and time window.
  // Form school batches first, then collect remaining activity per recruit. Keep
  // decisions on their own and show each original event in exactly one place.
  function groupWatch(events){
    const batches=new Map(),byPlayer=new Map(),membership=new Map(),lastMass=new Map();
    function add(map,key,event){
      if(!map.has(key))map.set(key,[]);
      const items=map.get(key);
      items.push(event);
      membership.set(event,items);
    }
    for(const e of events){
      const school=auto.key(e.team);
      if(e.kind==='rescind' && (e.at || e.mass)){
        // Older mass saves stamped each offer separately within the same loop.
        if(e.mass && (!lastMass.has(school) || lastMass.get(school)-e.at>1000))lastMass.set(school,e.at);
        add(batches,JSON.stringify([school,e.mass?'mass':'rescind',e.mass?lastMass.get(school):e.at]),e);
      }else if(e.kind==='offer' && (e.request || e.at)){
        add(batches,JSON.stringify([school,'offer',e.request || e.at]),e);
      }
    }
    for(const e of events){
      if(e.kind!=='commit' && !(membership.get(e)?.length>1))add(byPlayer,e.id,e);
    }
    const rows=[];
    for(const e of events){
      const items=membership.get(e);
      if(!items || items.length===1)rows.push(e);
      else if(items[0]===e)rows.push({...e,items,group:items===byPlayer.get(e.id)?'player':'school'});
    }
    return rows;
  }

  // Actual withdrawals survive deleted rules, repeated triggers and watchlist cleanup.
  function conditionalActivity(state,team,baseline){
    const own=auto.key(team),rules=new Map(),names=new Map();
    for(const rule of state.conditionalRescinds || []){
      if(rule.id && auto.key(rule.team)===own)names.set(rule.id,rule.name);
    }
    let count=0;
    for(const [id,offers] of Object.entries(state.offersByProspect || {})){
      const p=state.prospects?.[id];
      if(!p)continue;
      for(const o of offers || []){
        if(!o.rescinded || auto.key(o.team)!==own)continue;
        const recorded=String(o.rescindReason || '').match(/^Conditional rescind:\s*(.*)$/i);
        if(!o.conditionalRescindRuleId && !recorded)continue;
        const at=timestamp(o.rescindedAt);
        if(baseline && at<=baseline.at)continue;
        const name=recorded?.[1] || names.get(o.conditionalRescindRuleId) || 'Conditional rule';
        const key=o.conditionalRescindRuleId || name;
        if(!rules.has(key))rules.set(key,{key,name,items:[],at:0});
        const rule=rules.get(key);
        rule.at=Math.max(rule.at,at);
        rule.items.push({id,team,at,action:typeLabel(auto.offerKind(state,p,o))+' withdrawn'});
        count++;
      }
    }
    for(const rule of rules.values())rule.items.sort((a,b)=>b.at-a.at || state.prospects[a.id].rank-state.prospects[b.id].rank);
    return {count,rules:[...rules.values()].sort((a,b)=>b.at-a.at)};
  }

  const titles={wins:'Your commitments',watch:'Watchlist activity',stars:'Five-star commitments'};
  const short={wins:'Wins',watch:'Watchlist',stars:'5-star'};
  const empty={wins:'No new commitments for your team.',watch:'No new activity for your flagged recruits.',stars:'No new five-star commitments.'};
  const formatter=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const date=at=>formatter.format(at);
  const time=at=>at?'<time datetime="'+new Date(at).toISOString()+'">'+date(at)+'</time>':'';
  const flag='<svg aria-hidden="true" width="14" height="17" viewBox="0 0 16 18" fill="none"><path d="M2 17V2m0 1c5-4 7 3 12-1v8c-5 4-7-3-12 1" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  function render({state,team,watchlist,watchReady,watchError,recap,watchOnly,offersOnly,escape,brand}){
    const {baseline,full,collapsed,busy,error}=recap;
    const cutoff=full?null:baseline;
    const period=full || !baseline?'Class to date':baseline.seen?'Since '+date(baseline.at):
      `<time datetime="${new Date(baseline.at).toISOString()}" title="${date(baseline.at)}">Since last sign-in</time>`;
    const button=(action,label,extra='')=>`<button type="button" data-recap="${action}" ${extra}>${label}</button>`;
    const status=error?`<div role="alert" class="rb-recap-error">${escape(error)} ${button('retry','Retry')}</div>`:'';
    const activity=watchOnly?null:conditionalActivity(state,team,cutoff);
    const count=activity?.count || 0;
    const rescinds=count+' conditional rescind'+(count===1?'':'s');
    if(offersOnly){
      if(!count)return status;
      const open=!!recap.rulesOpen;
      const details=open?activity.rules.map(rule=>bundle(['rule',rule.key],rule.name,
        rule.items.length+' offer'+(rule.items.length===1?'':'s')+' withdrawn',rule.at,rule.items,'rules')).join(''):'';
      return `<section class="rb-recap rb-recap-rules">
        <button type="button" class="rb-recap-rule-toggle" data-recap="rules" aria-expanded="${open}">
          <span class="rb-recap-caret" aria-hidden="true"></span>
          <strong>${rescinds}</strong><span class="rb-recap-period">${period}</span>
        </button>${details}${status}</section>`;
    }
    const groups=watchOnly?['watch']:state.recruitingStage==='hs'?['wins','watch','stars']:['wins','watch'];
    const focus=groups.includes(recap.focus)?recap.focus:groups[0];
    const rows=collect(state,team,watchlist,cutoff);
    const eventCount=rows.watch.length;
    rows.watch=groupWatch(rows.watch);
    const title=watchOnly?'Watchlist activity':'Recruiting recap';
    const total=groups.reduce((n,k)=>n+rows[k].length,count);
    const review=count?button('review',rescinds+' <span aria-hidden="true">→</span>','class="rb-recap-review" title="Review in My Offers"'):'';
    const controls=baseline?button('period',full?'Recent updates':'Class to date'):'';
    const seen=!watchOnly && !full && total && watchReady?button('seen',busy?'Saving…':'Mark seen',busy?'disabled':''):'';
    const summary=`<div class="rb-recap-head">
      <button type="button" class="rb-recap-title" data-recap="toggle" aria-expanded="${!collapsed}">
        <span class="rb-recap-caret" aria-hidden="true"></span>${title}${watchOnly?' · '+rows.watch.length:''}
      </button><span class="rb-recap-period">${period}</span>
      ${review}<div class="rb-recap-controls">${controls}${seen}</div></div>`;
    if(collapsed)return `<section class="rb-recap">${summary}${status}</section>`;

    function badge(school,label){
      return `<span class="rb-recap-icon" style="--school:${primary(school)}">${escape(label)}</span>`;
    }
    function schoolBadge(name){
      const school=brand(name);
      return badge(school,school?.abbrev || name.slice(0,3).toUpperCase());
    }
    function row(r,group){
      const p=state.prospects[r.id];
      const rank=state.recruitingStage==='hs' && p.rank?'#'+p.rank:'';
      const ownStar=rank && p.rank>0 && p.rank<=25 && r.kind==='commit' && auto.key(r.team)===auto.key(team);
      const highlight=ownStar?(group==='wins'?'★ Five-star':'★ Your team'):'';
      const position=group==='wins' || group==='rules' || group==='school';
      const detail=group==='school'?typeLabel(r.offerType)+(r.kind==='rescind'?' withdrawn':' offered'):r.action;
      return `<a class="rb-recap-row${ownStar?' rb-recap-own-star':''}" data-open-prospect="${escape(r.id)}" href="/prospect/${encodeURIComponent(r.id)}">
        ${position?badge(null,p.position || '—'):schoolBadge(r.team)}
        <span class="rb-recap-player"><strong>${escape(p.name)}</strong>
          <small>${highlight?'<b>'+highlight+'</b> · ':''}${escape([rank,position?'':p.position,detail].filter(Boolean).join(' · '))}</small>
        </span>
        ${time(r.at)}
      </a>`;
    }
    function bundle(identity,name,description,at,items,group,icon=''){
      const key=JSON.stringify(identity),open=!!recap.openGroups?.has(key);
      return `<div class="rb-recap-bundle">
        <button type="button" class="rb-recap-row" data-recap="bundle" data-bundle="${escape(key)}" aria-expanded="${open}">
          ${icon}<span class="rb-recap-player"><strong>${escape(name)}</strong><small>${escape(description)}</small></span>
          ${time(at)}<span class="rb-recap-caret" aria-hidden="true"></span>
        </button>
        ${open?`<div class="rb-recap-children">${items.map(item=>row(item,group)).join('')}</div>`:''}
      </div>`;
    }
    function watchBundle(entry,all){
      const {id,items,at,kind}=entry,player=entry.group==='player';
      const p=state.prospects[id];
      const name=player?p.name:entry.team;
      const description=player?items.length+' updates · '+entry.action:
        (kind==='rescind'?'Withdrew ':'Made ')+items.length+' offers';
      const identity=[watchOnly?'watchlist':all?'list':'preview',entry.group,player?id:[entry.team,kind,at,entry.request]];
      return bundle(identity,name,description,at,items,player?'watch':'school',player?badge(null,p.position || '—'):schoolBadge(entry.team));
    }
    function list(group,all){
      const data=rows[group], size=all?15:group==='wins'?2:3;
      const last=Math.max(0,Math.ceil(data.length/size)-1);
      const page=all?Math.min(last,recap.page || 0):0;
      const start=page*size;
      if(group==='watch' && !watchReady)return '<p class="rb-recap-empty">'+(watchError?'Watchlist unavailable. '+button('reload','Retry'):'Waiting for your watchlist.')+'</p>';
      if(!data.length)return `<p class="rb-recap-empty">${group==='watch' && !watchlist.length?'Flag recruits to follow their offers and decisions.':empty[group]}</p>`;
      const controls=all && last?`<div class="rb-recap-pages">${button('prev','Previous',page?'':'disabled')}<span>${page+1} / ${last+1}</span>${button('next','Next',page<last?'':'disabled')}</div>`:'';
      const note=all && group==='watch' && data.length<eventCount?
        `<div class="rb-recap-note">${eventCount} updates in ${data.length} ${data.length===1?'entry':'entries'}</div>`:'';
      return note+data.slice(start,start+size).map(r=>r.items?watchBundle(r,all):row(r,group)).join('')+controls;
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
  root.NZCFLCoachRecap={collect,groupWatch,conditionalActivity,render};
})(globalThis);
