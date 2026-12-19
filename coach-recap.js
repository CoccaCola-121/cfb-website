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
        const event=(time,kind,action,offerType,restoration)=>{
          const at=timestamp(time);
          if(baseline && at<=since)return;
          const item={id,at,kind,team:o.team,action:o.team+' '+action,offerType};
          if(kind==='offer' && !restoration && o.requestId)item.request=o.requestId;
          if(kind==='rescind' && /^mass rescind$/i.test(restoration?restoration.reason:o.rescindReason))item.mass=true;
          result.watch.push(item);
        };
        const upgrade=(o.editHistory || []).find(e=>(e.changes || []).some(s=>/offer type:\s*walk[- ]?on\s*(?:→|->)\s*scholarship/i.test(s)));
        const current=auto.offerKind(state,p,o),initial=upgrade?'walkon':current;
        event(o.createdAt,'offer',initial==='scholarship'?'offered a scholarship':'offered a walk-on spot',initial);
        if(upgrade)event(upgrade.editedAt,'upgrade','upgraded to scholarship');
        for(const edit of o.editHistory || []){
          const prior=edit.restoredRescind;
          if(!prior)continue;
          if(prior.at)event(prior.at,'rescind','rescinded its offer',prior.kind,prior);
          event(edit.editedAt,'offer','restored its '+typeLabel(prior.kind).toLowerCase()+' offer',prior.kind,prior);
        }
        if(o.rescinded)event(o.rescindedAt,'rescind','rescinded its offer',current);
      }
    }
    for(const rows of Object.values(result))rows.sort((a,b)=>b.at-a.at || state.prospects[a.id].rank-state.prospects[b.id].rank);
    return result;
  }

  const watchTypes={all:'All',commit:'Commits',offer:'Offers',upgrade:'Upgrades',rescind:'Rescinds'};
  function searchKey(value){
    return String(value || '').normalize('NFKD').toLowerCase().replace(/[\p{M}'’\.]/gu,'')
      .replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  }
  // Match individual events before grouping so a single player inside a bulk
  // action is searchable without pulling the rest of that action into the list.
  function filterWatch(events,state,brand,kinds=[],query=''){
    const terms=searchKey(query).split(' ').filter(Boolean);
    if(!terms.length && !kinds.length)return events;
    const players=new Map(),schools=new Map();
    return events.filter(event=>{
      if(kinds.length && !kinds.includes(event.kind))return false;
      if(!terms.length)return true;
      const {id,team}=event;
      if(!players.has(id)){
        const p=state.prospects[id];
        players.set(id,searchKey([p.name,p.originalName,...(p.previousNames || [])].join(' ')));
      }
      if(!schools.has(team)){
        const school=brand(team);
        schools.set(team,searchKey([team,school?.region,school?.displayName,school?.nickname,school?.abbrev].join(' ')));
      }
      return terms.every(term=>players.get(id).includes(term) || schools.get(team).includes(term));
    });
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

  // Actual rescinds survive deleted rules, repeated triggers and watchlist cleanup.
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
        rule.items.push({id,team,at,action:typeLabel(auto.offerKind(state,p,o))+' rescinded'});
        count++;
      }
    }
    for(const rule of rules.values())rule.items.sort((a,b)=>b.at-a.at || state.prospects[a.id].rank-state.prospects[b.id].rank);
    return {count,rules:[...rules.values()].sort((a,b)=>b.at-a.at)};
  }

  const titles={wins:'Your commitments',watch:'Watchlist activity',stars:'Five-star commitments'};
  const short={wins:'Wins',watch:'Watchlist',stars:'5-star'};
  const empty={watch:'No new watchlist activity',stars:'No new five-star commitments'};
  const formatter=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const date=at=>formatter.format(at);
  const time=at=>at?'<time datetime="'+new Date(at).toISOString()+'">'+date(at)+'</time>':'';
  const flag='<svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none"><path d="M8 31V5m0 2c8-7 12 5 21-1v14c-9 6-13-8-21 0" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  const star='<svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none"><path d="m18 3 4.5 9.6L33 14l-7.7 7.4L27.2 32 18 27l-9.2 5 1.9-10.6L3 14l10.5-1.4Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  const football='<svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-38 18 18)"><path d="M2 18Q7 8 18 8T34 18Q29 28 18 28T2 18Z"/><path d="M9 11v14m18-14v14M13 18h10m-8-2v4m3-4v4m3-4v4"/></g></svg>';
  const emptyIcons={wins:football,watch:flag,stars:star};
  // Decorative helmet, sideline flag and varsity star share the header's team tint.
  const headerArt={
    wins:`<g transform="rotate(-7 106 54)">
      <path d="M52 64C39 28 66 6 95 6C120 6 139 22 143 43L122 44Q114 44 115 51L120 78L105 86L89 72L58 70Z" fill="currentColor" fill-opacity=".22"/>
      <path d="M77 9Q114 2 130 40L137 40Q125 5 88 7Z" fill="currentColor" stroke="none"/>
      <path d="M54 59Q66 66 84 65L101 79M63 42L69 36M70 45L76 39" stroke-width="2"/>
      <circle cx="101" cy="55" r="6"/>
      <path d="M134 45L142 63L111 69L117 81L150 89Q156 90 157 84L161 67Q162 62 157 62L142 63M120 72L158 77M140 65L137 85M108 68L104 68" stroke-width="3.5"/>
      <path d="M117 81L128 94L144 95L151 89M108 76L128 94" stroke-width="2.5"/>
    </g>`,
    watch:`<g transform="skewX(-13)">
      <path d="M88 112V13" stroke-width="5"/>
      <circle cx="88" cy="11" r="3.5" fill="currentColor"/>
      <path d="M89 19C114 0 133 39 170 18L157 43L170 65C133 86 114 47 89 66Z" fill="currentColor" fill-opacity=".23"/>
      <path d="M89 27C112 11 133 45 164 29M89 58C112 42 133 76 164 59" stroke-width="2"/>
      <path d="M115 16Q136 23 125 46Q120 56 132 66L119 61Q112 53 119 42Q126 29 115 16Z" fill="currentColor" stroke="none" opacity=".8"/>
    </g>`,
    stars:`<g transform="translate(116 53) skewX(-10)">
      <path d="M-115 -14H-51L-42 -6H-85ZM-100 0H-36L-27 8H-69ZM-84 14H-29L-31 22H-57Z" stroke="none" fill="currentColor"/>
      <path d="M0 -48L14 -17L48 -14L22 9L30 42L0 24L-30 42L-22 9L-48 -14L-14 -17Z" fill="currentColor" fill-opacity=".18"/>
      <path d="M0 -29L9 -10L29 -8L13 6L18 26L0 15L-18 26L-13 6L-29 -8L-9 -10Z" fill="currentColor" fill-opacity=".52" stroke-width="2"/>
    </g>`
  };
  function render({state,team,watchlist,watchReady,watchError,recap,watchOnly,offersOnly,resultsOnly,escape,brand,rankingsLink=''}){
    const {baseline,full,collapsed,busy,error}=recap;
    const cutoff=full?null:baseline;
    const period=full || !baseline?'Class to date':baseline.seen?'Since '+date(baseline.at):
      `<time datetime="${new Date(baseline.at).toISOString()}" title="${date(baseline.at)}">Since last sign-in</time>`;
    const button=(action,label,extra='')=>`<button type="button" data-recap="${action}" ${extra}>${label}</button>`;
    const status=error?`<div role="alert" class="rb-recap-error">${escape(error)} ${button('retry','Retry')}</div>`:'';
    const activity=watchOnly || resultsOnly?null:conditionalActivity(state,team,cutoff);
    const count=activity?.count || 0;
    const rescinds=count+' conditional rescind'+(count===1?'':'s');
    if(offersOnly){
      if(!count)return status;
      const open=!!recap.rulesOpen;
      const details=open?activity.rules.map(rule=>bundle(['rule',rule.key],rule.name,
        rule.items.length+' offer'+(rule.items.length===1?'':'s')+' rescinded',rule.at,rule.items,'rules')).join(''):'';
      return `<section class="rb-recap rb-recap-rules">
        <button type="button" class="rb-recap-rule-toggle" data-recap="rules" aria-expanded="${open}">
          <span class="rb-recap-caret" aria-hidden="true"></span>
          <strong>${rescinds}</strong><span class="rb-recap-period">${period}</span>
        </button>${details}${status}</section>`;
    }
    const groups=watchOnly?['watch']:state.recruitingStage==='hs'?['wins','watch','stars']:['wins','watch'];
    const focus=groups.includes(recap.focus)?recap.focus:groups[0];
    const rows=collect(state,team,watchlist,cutoff);
    const events=rows.watch;
    const kinds=recap.watchKinds || [],query=recap.watchQuery || '';
    const filtering=kinds.length>0 || !!query.trim();
    if(resultsOnly)return list('watch',true);
    rows.watch=groupWatch(events);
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
      const detail=group==='school'?typeLabel(r.offerType)+(r.kind==='rescind'?' rescinded':' offered'):r.action;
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
        (kind==='rescind'?'Rescinded ':'Made ')+items.length+' offers';
      const identity=[watchOnly?'watchlist':all?'list':'preview',entry.group,player?id:[entry.team,kind,at,entry.request]];
      return bundle(identity,name,description,at,items,player?'watch':'school',player?badge(null,p.position || '—'):schoolBadge(entry.team));
    }
    function activityList(){
      const types=Object.entries(watchTypes).map(([value,label])=>
        `<button type="button" data-activity-kind="${value}" aria-pressed="${value==='all'?!kinds.length:kinds.includes(value)}">${label}</button>`).join('');
      return `<div class="rb-activity-filters">
        <div role="group" aria-label="Activity types, select one or more">${types}</div>
        <label><svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8.5" cy="8.5" r="6"/><path d="m13 13 5 5"/></svg>
          <input type="search" id="rb-activity-search" aria-label="Search activity by player or school" placeholder="Search player or school" autocomplete="off" value="${escape(query)}">
        </label>
        <button type="button" data-activity-reset ${filtering?'':'disabled'}>Reset</button>
      </div><div id="rb-activity-results">${list('watch',true)}</div>`;
    }
    function pagination(page,last,watch){
      const link=(action,label,target)=>button(action,label,`data-page="${target}"${page===target?' disabled':''}`);
      const current=watch?
        `<input type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" data-page-count="${last+1}"
          aria-label="Watchlist activity page, 1 to ${last+1}" value="${page+1}">`:page+1;
      return `<div class="rb-recap-pages" role="group" aria-label="Page navigation">
        ${watch?link('first','First',0):''}
        ${link('prev','Previous',Math.max(0,page-1))}
        <span>${current} / ${last+1}</span>
        ${link('next','Next',Math.min(last,page+1))}
        ${watch?link('last','Last',last):''}
      </div>`;
    }
    function emptyCard(group){
      let message=empty[group],link='';
      const arrow=' <span aria-hidden="true">→</span>';
      if(group==='wins'){
        const own=auto.key(team);
        const commits=cutoff?Object.values(state.prospects || {}).filter(p=>auto.key(p.commitTeam)===own).length:0;
        message=commits?'No new commitments':'No commitments yet';
        if(commits)link=button('commits',(commits===1?'1 commit':commits+' commits')+' this cycle'+arrow,'class="rb-recap-class-link"');
      }else if(group==='watch'){
        if(!watchlist.length)message='Flag recruits to follow their offers and decisions.';
        link=`<button type="button" class="rb-recap-class-link" data-nav="watchlist">My Watchlist${arrow}</button>`;
      }else{
        const board=state.threads?.find(t=>t.stars===5);
        if(board)link=`<button type="button" class="rb-recap-class-link" data-open-thread="${escape(board.id)}">Five-star board${arrow}</button>`;
      }
      return `<div class="rb-recap-empty"><span class="rb-recap-symbol">${emptyIcons[group]}</span>${message}</div>${link}`;
    }
    function list(group,all){
      const fullWatch=group==='watch' && all;
      const matches=fullWatch?filterWatch(events,state,brand,kinds,query):null;
      const data=fullWatch && (resultsOnly || filtering)?groupWatch(matches):rows[group];
      const size=all?15:3;
      const last=Math.max(0,Math.ceil(data.length/size)-1);
      const page=all?Math.min(last,recap.page || 0):0;
      const start=page*size;
      if(group==='watch' && !watchReady)return '<p class="rb-recap-empty">'+(watchError?'Watchlist unavailable. '+button('reload','Retry'):'Waiting for your watchlist.')+'</p>';
      if(fullWatch && !data.length && filtering)return '<p class="rb-recap-empty" role="status">No matching activity. Try another player, school or activity type.</p>';
      if(!data.length && !fullWatch)return emptyCard(group);
      if(!data.length)return `<p class="rb-recap-empty">${group==='watch' && !watchlist.length?'Flag recruits to follow their offers and decisions.':empty[group]}</p>`;
      const controls=all && last?pagination(page,last,fullWatch):'';
      const note=fullWatch && (filtering || data.length<matches.length)?
        `<div class="rb-recap-note" role="status">${matches.length}${filtering?' of '+events.length:''} ${events.length===1?'update':'updates'}${data.length<matches.length?' in '+data.length+(data.length===1?' entry':' entries'):''}</div>`:'';
      return note+data.slice(start,start+size).map(r=>r.items?watchBundle(r,all):row(r,group)).join('')+controls;
    }
    if(watchOnly)return `<section class="rb-recap rb-recap-watch">${summary}${status}<div class="rb-recap-list">${activityList()}</div></section>`;
    const expanded=groups.includes(recap.expanded)?recap.expanded:'';
    const tabs=groups.map(k=>{
      const label=expanded?`<span class="rb-recap-long">${titles[k]}</span><span class="rb-recap-short">${short[k]}</span>`:short[k];
      return button('focus-'+k,label+' · '+rows[k].length,'aria-pressed="'+((expanded || focus)===k)+'"');
    }).join('');
    if(expanded){
      return `<section class="rb-recap" aria-label="Recruiting recap">${summary}${status}
        <section class="rb-recap-list rb-recap-expanded" aria-label="${titles[expanded]}">
          <div class="rb-recap-list-bar">
            <div class="rb-recap-tabs" role="group" aria-label="Recap lists">${tabs}</div>
            ${button('close','<span class="rb-recap-long">Close list</span><span class="rb-recap-short" aria-hidden="true">×</span>','aria-label="Close list"')}
          </div>
          ${expanded==='watch'?activityList():list(expanded,true)}
        </section></section>`;
    }
    function card(k){
      const n=rows[k].length;
      const color=k==='wins'?primary(brand(team)):k==='watch'?'#803440':'#805d27';
      const sub=k==='wins'?`<span>${escape(team)}</span>${rankingsLink}`:k==='watch'?
        (watchReady?watchlist.length+' flagged recruit'+(watchlist.length===1?'':'s'):'My Watchlist'):
        '<span aria-hidden="true" class="rb-recap-stars">★★★★★</span> Around the league';
      const header=`<div class="rb-recap-hero" style="--school:${color}">
        <svg class="rb-recap-art" aria-hidden="true" viewBox="0 0 176 104" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${headerArt[k]}</svg>
        <span class="rb-recap-score${n>=100?' rb-recap-large-count':''}">${n}</span>
        <div><h3>${titles[k]}</h3><div class="rb-recap-sub">${sub}</div></div></div>`;
      const showMore=k==='watch'?n>0:n>=3;
      const action=k==='watch'?'View all '+n+' · Filter &amp; search':'View all '+n;
      const more=showMore?button('expand-'+k,action,'aria-expanded="false"'):'';
      return `<section class="rb-recap-card rb-recap-${k}" data-focused="${focus===k}">${header}${list(k,false)}${more}</section>`;
    }
    return `<section class="rb-recap" aria-label="Recruiting recap">
      ${summary}${status}<div class="rb-recap-tabs">${tabs}</div>
      <div class="rb-recap-grid">${groups.map(card).join('')}</div>
    </section>`;
  }
  root.NZCFLCoachRecap={collect,filterWatch,groupWatch,conditionalActivity,render};
})(globalThis);
