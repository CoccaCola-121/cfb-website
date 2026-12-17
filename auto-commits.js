(function(root){
  const aliases={'alabama birmingham':'uab','texas christian':'tcu','california':'cal','brigham young':'byu','southern methodist':'smu'};
  const key=value=>{const k=String(value || '').toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,' ').trim();return aliases[k] || k;};
  const copy=value=>JSON.parse(JSON.stringify(value));
  function rating(p,part=0){
    const raw=part ? p.potential : p.overall;
    const value=raw == null ? String(p.rating || '').split('/')[part] : raw;
    if(value==null || String(value).trim()==='')return null;
    const n=Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function order(a,b){return (rating(a) ?? Infinity)-(rating(b) ?? Infinity) || (rating(a,1) ?? Infinity)-(rating(b,1) ?? Infinity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);}
  function offerKind(state,p,o){
    if(root.NZCFLCprRules.scholarshipOffer(o)) return 'scholarship';
    return 'walkon';
  }
  function conditionalKind(p,o){return p?.offerMode==='pitch'?'scholarship':o?offerKind({},p,o):p?.commitType || null;}
  function scholarshipOnly(state,p){return state.recruitingStage==='transfer' || state.recruitingStage==='cpr' && root.NZCFLCprRules.scholarshipRecruit(p,state.offersByProspect?.[p.id] || []);}
  function invalidOffer(state,p,o){return !!p && scholarshipOnly(state,p) && offerKind(state,p,o)==='walkon';}

  function commitKind(state,id,p){
    if(['scholarship','walkon'].includes(p.commitType)) return p.commitType;
    const winning=(state.offersByProspect?.[id] || []).find(o=>key(o.team)===key(p.commitTeam) && !o.rescinded);
    return winning ? offerKind(state,p,winning) : (state.recruitingStage==='cpr' && !root.NZCFLCprRules.scholarshipRecruit(p) ? 'walkon' : 'scholarship');
  }
  function counts(state){
    const totals={scholarship:{},walkon:{}};
    for(const [id,p] of Object.entries(state.prospects || {})) if(p.commitTeam){const kind=commitKind(state,id,p),t=key(p.commitTeam);totals[kind][t]=(totals[kind][t] || 0)+1;}
    return totals;
  }
  function remaining(state,team,kind,totals=counts(state)){
    const t=key(team);
    if(kind==='walkon') return Math.max(0,15-(totals.walkon[t] || 0));
    const source=state.scholarshipCapacity;
    const row=source?.teams?.[t];
    if(!row || source.stage!==state.recruitingStage || !Number.isInteger(row.open) || state.recruitingStage==='hs' && source.sourceColumn!=='D') return null;
    const bucks=state.bucksRemaining?.[t] ?? 3;
    if(!Number.isInteger(bucks) || bucks<0 || bucks>3) return null;
    const early=source.earlyDeclarees?.counts?.[t] ?? 0;
    if(!Number.isSafeInteger(early) || early<0)return null;
    return Math.max(0,row.open+bucks+early-(totals.scholarship[t] || 0)+(source.includedCommits?.[t] || 0));
  }
  const scholarshipCapReason='Automatic rescind: scholarship cap reached.';
  function markScholarshipCap(state,offer,now){
    offer.rescinded=true;offer.rescindedAt=now;offer.rescindReason=scholarshipCapReason;
    offer.scholarshipCapRescind={batchId:[state.recruitingStage,key(offer.team),now].join(':'),stage:state.recruitingStage,at:now};
  }
  // Legacy cap rescinds (including Colorado's) can be identified by their exact
  // server-written reason and timestamp; never infer a cap rescind from status alone.
  function scholarshipCapRecovery(state,team){
    const room=remaining(state,team,'scholarship');
    const offers=[];
    for(const [prospectId,rows] of Object.entries(state.offersByProspect || {})){
      const p=state.prospects?.[prospectId];if(!p || p.commitTeam)continue;
      for(const o of rows){
        if(key(o.team)!==key(team) || !o.rescinded || o.rescindReason!==scholarshipCapReason ||
           !Number.isFinite(o.rescindedAt) || o.conditionalRescindRuleId || offerKind(state,p,o)!=='scholarship')continue;
        const record=o.scholarshipCapRescind;
        if(record && (record.at!==o.rescindedAt || record.stage!==state.recruitingStage))continue;
        offers.push({prospectId,offerId:o.id,team:o.team,name:p.name,at:o.rescindedAt,
          batchId:record?.batchId || [state.recruitingStage,key(o.team),o.rescindedAt].join(':')});
      }
    }
    return {remaining:room,canRestore:room!==null && room>0,offers};
  }
  // Used by the early-declaree import only when that import frees more spots.
  function restoreScholarshipCapRescinds(state,team,{batchIds}={},now=Date.now()){
    const preview=scholarshipCapRecovery(state,team);
    if(!preview.canRestore)throw Error('Confirmed open scholarship spots are required before restoring cap rescinds.');
    const selected=preview.offers.filter(row=>!batchIds || batchIds.includes(row.batchId));
    for(const row of selected){
      const o=state.offersByProspect[row.prospectId].find(o=>o.id===row.offerId);
      o.scholarshipCapHistory ||= [];
      o.scholarshipCapHistory.push({batchId:row.batchId,rescindedAt:o.rescindedAt,reason:o.rescindReason,restoredAt:now});
      o.rescinded=false;delete o.rescindedAt;delete o.rescindReason;delete o.scholarshipCapRescind;
      o.updatedAt=now;
    }
    return {restored:selected};
  }
  function applyScholarshipCap(state,now=Date.now()){
    const totals=counts(state);let changed=0;
    for(const [id,offers] of Object.entries(state.offersByProspect || {})){
      const p=state.prospects?.[id];if(!p || p.commitTeam)continue;
      for(const offer of offers){
        if(offer.rescinded || offerKind(state,p,offer)!=='scholarship' || remaining(state,offer.team,'scholarship',totals)!==0)continue;
        markScholarshipCap(state,offer,now);changed++;
      }
    }
    return changed;
  }
  function parseCapacitySheet(csv,stage='cpr'){
    if(!['hs','cpr','transfer'].includes(stage))throw Error('Choose a valid recruiting stage.');
    const rows=root.NZCFLScholarshipHistory.parseCsv(csv),header=rows.shift() || [];
    const index=stage==='hs'?3:4,column=stage==='hs'?'D':'E';
    const expected=stage==='hs'?/^Scholarships Available(?:\s*\(upcoming class\))?$/i:/^Total Scholarships Remaining/i;
    if(!expected.test(String(header[index] || '').trim())) throw Error('Column '+column+' must be '+(stage==='hs'?'Scholarships Available (upcoming class).':'Total Scholarships Remaining (includes Seniors).'));
    const teams={};
    for(const row of rows){
      const name=String(row[0] || '').trim();if(!name || !String(row[1] || '').trim())continue;
      const raw=String(row[index] || '').trim();
      if(!/^-?\d+$/.test(raw)) throw Error('Invalid scholarship count for '+name+' in column '+column+'.');
      const t=key(name);if(teams[t])throw Error('Duplicate scholarship team: '+name+'.');
      teams[t]={team:name,open:Number(raw)};
    }
    if(!Object.keys(teams).length) throw Error('No scholarship counts found in column '+column+'.');
    return teams;
  }
  function fingerprint(state){
    return JSON.stringify([state.recruitingStage,!!state.offersLocked,state.offerSchedule || null,state.prospects || {},state.offersByProspect || {},state.scholarshipCapacity || null,state.bucksRemaining || {},state.conditionalRescinds || [],state.recruitingLimits || {}]);
  }
  function validate(state){
    for(const [team,value] of Object.entries(state.bucksRemaining || {})) if(!Number.isInteger(value)||value<0||value>3)return 'Bucks spots for '+team+' must be a whole number from 0 to 3.';
    const cap=state.scholarshipCapacity;if(!cap)return '';
    if(!['hs','cpr','transfer'].includes(cap.stage))return 'Scholarship capacity must belong to a recruiting stage.';
    if(state.recruitingStage==='hs' && cap.stage==='hs' && cap.sourceColumn!=='D')return 'Refresh and read high-school scholarship counts from column D before saving.';
    for(const row of Object.values(cap.teams || {}))if(!Number.isInteger(row.open))return 'Scholarship counts must be whole numbers.';
    for(const value of Object.values(cap.includedCommits || {}))if(!Number.isInteger(value)||value<0)return 'Included scholarship commitments must be nonnegative whole numbers.';
    if(cap.earlyDeclarees){
      const values=cap.earlyDeclarees.counts;
      if(!values || typeof values!=='object' || Array.isArray(values))return 'Early-declaree counts must list teams and whole numbers.';
      for(const [team,value] of Object.entries(values)){
        if(!Object.hasOwn(cap.teams || {},team))return 'Unknown early-declaree team: '+team+'.';
        if(!Number.isSafeInteger(value) || value<0)return 'Early-declaree counts must be nonnegative whole numbers.';
      }
    }
    return '';
  }
  function parseEarlyDeclarees(csv,state){
    const cap=state.scholarshipCapacity;
    if(!cap || cap.stage!==state.recruitingStage)throw Error('Read scholarship starting counts for this class before importing early declarees.');
    const error=validate(state);if(error)throw Error(error);
    const rows=root.NZCFLScholarshipHistory.parseCsv(String(csv).replace(/^\uFEFF/,'')),header=rows.shift() || [];
    if(!/^team$/i.test(String(header[7] || '').trim()) || !/^(?:EEs|early declarees|early entries)$/i.test(String(header[8] || '').trim()))throw Error('Upload the full CSV export with Team in column H and EEs in column I.');
    const values={};
    rows.forEach((row,index)=>{
      const name=String(row[7] || '').trim(),raw=String(row[8] || '').trim();
      if(!name && !raw)return;
      const t=key(name),line=index+2;
      if(!name)throw Error('Row '+line+': column H needs a team name.');
      if(!Object.hasOwn(cap.teams || {},t))throw Error('Row '+line+': unknown team or missing scholarship balance for '+name+'.');
      if(!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))throw Error('Row '+line+': '+name+' needs a nonnegative whole number in column I.');
      if(Object.hasOwn(values,t))throw Error('Row '+line+': duplicate early-declaree team '+name+'.');
      values[t]=Number(raw);
    });
    if(!Object.keys(values).length)throw Error('No early-declaree counts found in columns H and I.');
    return values;
  }
  function applyEarlyDeclarees(state,csv,fileName='',now=Date.now()){
    // Parse and validate the entire file before changing any balances or offers.
    const values=parseEarlyDeclarees(csv,state),cap=state.scholarshipCapacity;
    const previous=cap.earlyDeclarees?.counts || {},totals=counts(state);
    const rows=[...new Set([...Object.keys(previous),...Object.keys(values)])].map(t=>({
      key:t,team:cap.teams[t].team,previous:previous[t] || 0,count:values[t] || 0,
      before:remaining(state,t,'scholarship',totals),restored:0
    })).sort((a,b)=>a.team.localeCompare(b.team));
    if(!cap.earlyDeclarees || rows.some(row=>row.count!==row.previous))cap.earlyDeclarees={counts:values,fileName,importedAt:now};
    const restored=[];
    for(const row of rows){
      row.after=remaining(state,row.key,'scholarship',totals);
      if(row.count>row.previous && row.after>0){
        const result=restoreScholarshipCapRescinds(state,row.key,{},now);
        row.restored=result.restored.length;restored.push(...result.restored);
      }
    }
    const rescinded=applyScholarshipCap(state,now);
    return {rows,restored,rescinded,total:Object.values(values).reduce((sum,n)=>sum+n,0)};
  }
  function preview(state,kind,now=Date.now()){
    const result={kind,commits:[],rescinds:[],errors:[],contested:0};
    if(!['scholarship','walkon'].includes(kind)){result.errors.push('Choose scholarships or walk-ons.');return result;}
    if(!root.NZCFLOfferWindow.locked(state,now)){result.errors.push('Close offers before producing auto-commits.');return result;}
    const invalid=validate(state);if(invalid){result.errors.push(invalid);return result;}
    if(kind==='walkon' && state.recruitingStage==='transfer'){result.errors.push('Transfer recruiting has no walk-on autos.');return result;}
    if(!state.scholarshipCapacity || state.scholarshipCapacity.stage!==state.recruitingStage){result.errors.push('Read scholarship counts for this class first.');return result;}
    // Walk-ons run only after the scholarship pass is applied. Contested scholarships
    // remain ineligible for walk-on autos, even if they also have walk-on offers.
    if(kind==='walkon'){
      const schol=preview(state,'scholarship',now);
      if(schol.errors.length){result.errors=schol.errors;return result;}
      if(schol.commits.length || schol.rescinds.length){result.errors.push('Run scholarship autos first. Scholarship and walk-on limits are separate.');return result;}
    }
    const work=copy(state);
    const limits=work.recruitingLimits && root.NZCFLRecruitingLimits.tracker(work);
    const players=Object.entries(work.prospects || {}).map(([id,p])=>({...p,id})).sort(order);
    const totals=counts(work),teams=new Map(),offerInfo=new Map(),committed=new Map();
    for(const p of players){
      if(p.commitTeam){const t=key(p.commitTeam);if(!committed.has(t))committed.set(t,[]);committed.get(t).push(p);}
      for(const o of work.offersByProspect?.[p.id] || []){
        const team=key(o.team),type=offerKind(work,p,o);
        offerInfo.set(o,{team,type});
        if(!teams.has(team))teams.set(team,[]);
        teams.get(team).push({p,o});
      }
    }
    const missing=new Set();
    for(const rows of teams.values()){
      const active=rows.find(({p,o})=>!p.commitTeam && !o.rescinded);
      if(active && remaining(work,active.o.team,'scholarship',totals)===null)missing.add(active.o.team);
    }
    if(missing.size){result.errors.push('Missing scholarship counts or Bucks allowances: '+[...missing].sort().join(', ')+'.');return result;}
    function rescind(p,o,reason,ruleId){
      if(o.rescinded)return;o.rescinded=true;o.rescindedAt=now;o.rescindReason=reason;
      result.rescinds.push({prospectId:p.id,offerId:o.id,team:o.team,reason,...(ruleId?{conditionalRescindRuleId:ruleId}:{})});
    }
    function applyLimits(team){
      const groups=team===undefined?teams.values():[teams.get(team) || []];
      for(const rows of groups)for(const {p,o} of rows){
        if(work.prospects[p.id].commitTeam || o.rescinded)continue;
        const {type,team:teamId}=offerInfo.get(o);
        if(type==='scholarship' && remaining(work,o.team,'scholarship',totals)===0)rescind(p,o,'Automatic rescind: scholarship cap reached.');
        if(kind==='walkon' && type==='walkon' && remaining(work,o.team,'walkon',totals)===0)rescind(p,o,'Automatic rescind: 15 walk-on commitments reached.');
        const cap=limits?.commitCap(teamId,p.position,type);
        if(cap)rescind(p,o,'Commitment cap reached for '+cap);
      }
    }
    function conditionalRules(team){
      const stars=p=>p.rank<=25?5:p.rank<=250?4:p.rank<=500?3:p.rank<=900?2:p.rank<=1700?1:0;
      function matches(rule,p,o){
        if(rule.excludedPlayerIds?.includes(p.id))return false;
        const ids=rule.playerIds || rule.triggerIds;
        if(ids?.length)return ids.includes(p.id);
        const positions=Array.isArray(rule.positions)?rule.positions:String(rule.position || '').split(',').map(x=>x.trim()).filter(Boolean);
        if(positions.length && !positions.includes(p.position))return false;
        if(rule.stars!=='' && rule.stars!=null && stars(p)!==Number(rule.stars))return false;
        if(Number(rule.rankValue)>0 && (rule.rankMode==='better'?p.rank>Number(rule.rankValue):p.rank<=Number(rule.rankValue)))return false;
        if(Number(rule.overallValue)>0 && (rating(p)===null || (rule.overallMode==='below'?rating(p)>=Number(rule.overallValue):rule.overallMode==='atMost'?rating(p)>Number(rule.overallValue):rating(p)<Number(rule.overallValue))))return false;
        return !rule.scholarship || conditionalKind(p,o)===rule.scholarship;
      }
      for(const rule of work.conditionalRescinds || []){
        if(!rule.enabled || !rule.team)continue;
        const t=key(rule.team);
        if(team!==undefined && team!==t)continue;
        const won=(committed.get(t) || []).filter(p=>matches(rule,p,(work.offersByProspect?.[p.id] || []).find(o=>!o.rescinded && offerInfo.get(o).team===t)));
        if(won.length<Math.max(1,Number(rule.count)||0))continue;
        const targetRule=rescindTargetRule(rule,won);
        if(!targetRule)continue;
        for(const {p,o} of teams.get(t) || [])if(!work.prospects[p.id].commitTeam && !o.rescinded && matches(targetRule,p,o))rescind(p,o,'Conditional rescind: '+(rule.name || 'rule met'),rule.id);
      }
    }
    function candidates(p){
      const all=(work.offersByProspect?.[p.id] || []).filter(o=>!o.rescinded);
      const scholarships=all.filter(o=>offerInfo.get(o).type==='scholarship');
      if(kind==='walkon' && (scholarshipOnly(work,p) || scholarships.length))return [];
      const eligible=kind==='scholarship'?scholarships:all.filter(o=>offerInfo.get(o).type==='walkon');
      return [...new Map(eligible.map(o=>[offerInfo.get(o).team,o])).values()];
    }
    // Only the winning team's counts and conditional triggers can change after
    // a commitment. Keep the league-wide ordering when looking for the next auto.
    let changedTeam;
    while(true){
      applyLimits(changedTeam);conditionalRules(changedTeam);
      const p=players.find(p=>!work.prospects[p.id].commitTeam && candidates(p).length===1);
      if(!p)break;
      if(rating(p)===null){result.errors.push('Missing overall for '+p.name+'. Correct it before producing autos.');result.commits=[];result.rescinds=[];return result;}
      const offer=candidates(p)[0];
      work.prospects[p.id].commitTeam=offer.team;work.prospects[p.id].commitType=kind;
      changedTeam=offerInfo.get(offer).team;
      limits?.addCommit(changedTeam,p.position,kind);
      totals[kind][changedTeam]=(totals[kind][changedTeam] || 0)+1;
      if(!committed.has(changedTeam))committed.set(changedTeam,[]);
      committed.get(changedTeam).push(p);
      result.commits.push({prospectId:p.id,name:p.name,position:p.position,overall:rating(p),potential:rating(p,1),team:offer.team,offerId:offer.id,kind});
    }
    result.contested=players.filter(p=>!work.prospects[p.id].commitTeam && candidates(p).length>1).length;
    return result;
  }
  function apply(state,kind,now=Date.now()){
    const result=preview(state,kind,now);if(result.errors.length)throw Error(result.errors.join(' '));
    state.manualCommitOverrides ||= {};
    for(const row of result.commits){
      const p=state.prospects[row.prospectId];p.commitTeam=row.team;p.commitType=kind;
      state.manualCommitOverrides[row.prospectId]={team:row.team,name:p.name,stage:state.recruitingStage,updatedAt:now,commitType:kind,source:'auto'};
    }
    for(const row of result.rescinds){const o=(state.offersByProspect[row.prospectId] || []).find(o=>o.id===row.offerId);if(o){o.rescinded=true;o.rescindedAt=now;o.rescindReason=row.reason;if(row.reason===scholarshipCapReason)markScholarshipCap(state,o,now);if(row.conditionalRescindRuleId)o.conditionalRescindRuleId=row.conditionalRescindRuleId;}}
    if(result.commits.length)state.commitUpdatedAt=now;
    return result;
  }
  function relativeOverall(mode){ return mode==='belowCommit' || mode==='atMostCommit'; }
  function rescindTargetRule(rule, commits, getOverall=rating){
    rule={...rule,triggerIds:undefined,playerIds:rule.targetIds || [],excludedPlayerIds:rule.excludeIds || []};
    if (!relativeOverall(rule.overallMode)) return rule;
    const values=commits.map(p=>getOverall(p));
    if (!values.length || values.some(v=>v==null || !Number.isFinite(v))) return null;
    return {...rule,overallMode:rule.overallMode==='belowCommit'?'below':'atMost',overallValue:Math.min(...values)};
  }
  root.NZCFLAutoCommits={parseEarlyDeclarees,applyEarlyDeclarees,scholarshipCapRecovery,restoreScholarshipCapRescinds,applyScholarshipCap,conditionalKind,invalidOffer,relativeOverall,rescindTargetRule,key,rating,offerKind,commitKind,counts,remaining,parseCapacitySheet,validate,fingerprint,preview,apply};
})(globalThis);
