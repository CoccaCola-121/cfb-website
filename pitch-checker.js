(function(root){
  const clean=line=>String(line || '').replace(/[*_`]/g,'').trim();
  const normalize=text=>clean(text).normalize('NFC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ');
  const typeLine=/^(scholarship|walk\s*-?\s*on|wo)(?: offer)?\s*[.!:]?$/i;
  const visitLine=/^(coach|campus|school)\s+visit\b/i;

  // Advice only. Use the same parsers as submission and auto-commits, and
  // never modify the draft, submit a request, or evaluate promise wording.
  function check({state,team,prospect:p,text,aliases=[]}){
    const flags=[];
    if(!text.trim())return {flags,type:'',empty:true};
    const stage=state.recruitingStage || 'hs', hs=stage==='hs';
    const h=root.NZCFLOfferAmendments.header(text);
    const lines=h.lines.map(clean).filter(Boolean);
    const header=clean(h.lines[h.offerLine]);
    const match=header.match(/^(.+?)\s+offers?\s+(.+)/i);
    const example=team+' offers '+(hs?'#'+(p?.rank || '123')+' ':p?.position?p.position+' ':'')+(p?.name || 'Player Name');
    if(!match || header!==lines[0])flags.push('Start with a separate offer header, e.g. “'+example+'”.');
    if(match){
      const key=root.NZCFLAutoCommits.key;
      if(![team,...aliases].filter(Boolean).some(name=>key(name)===key(match[1])))
        flags.push('The header school differs from your team, '+team+'.');
      const number=match[2].match(/#\s*(\d+)\b/);
      if(hs && !number)flags.push('Add the recruit number after “offers”'+(p?' (#'+p.rank+')':'')+'.');
      if(hs && number && p && Number(number[1])!==Number(p.rank))flags.push('Use #'+p.rank+' for '+p.name+' instead of #'+number[1]+'.');
      if(p && !root.NZCFLCprRules.playerNames(p).some(name=>(' '+normalize(match[2])+' ').includes(' '+normalize(name)+' ')))
        flags.push('Check the name in the header. The selected player is '+p.name+'.');
      const pos=match[2].match(/^(?:#\s*\d+\s+)?(QB|RB|WR|TE|OL|DL|LB|CB|S|K|P)\s+/);
      if(pos && p?.position && pos[1]!==p.position && !match[2].startsWith(p.name))
        flags.push('Check the position. '+p.name+' plays '+p.position+'.');
    }
    if(!p)flags.push('No unique player match. Check the name and '+(hs?'recruit number.':'position.'));
    const markers=lines.filter(line=>typeLine.test(line));
    const scholarship=root.NZCFLCprRules.scholarshipOffer({text});
    const required=stage==='transfer' || (hs && p?.rank>0 && p.rank<=500) ||
      (stage==='cpr' && p && root.NZCFLCprRules.scholarshipRecruit(p,state.offersByProspect?.[p.id || 'r'+p.rank] || []));
    if(markers.length>1){
      flags.push('Keep just one offer type. Multiple Scholarship or Walk-On lines were found.');
    }else if(!h.type || h.typeLine<h.offerLine){
      flags.push('Put '+(required?'“Scholarship”':'“Scholarship” or “Walk-On”')+' on its own line immediately below the header.');
    }
    if(h.type==='walkon' && scholarship)flags.push('The header reads as a scholarship despite the Walk-On line. Remove the conflicting label.');
    if(required && !scholarship){
      flags.push(hs?'Ranks 1–500 require a scholarship. This draft will be upgraded when posted.':
        'This player requires a scholarship. A walk-on offer will be ineligible.');
    }
    if((scholarship || (hs && required)) && state.scholarshipCapacity && root.NZCFLAutoCommits.remaining(state,team,'scholarship')===0)
      flags.push('Your team has no scholarships left for this class.');
    if(lines.filter(line=>/^.{1,120}\boffers?\s+(?:#\s*\d+|[A-Z]{1,2}\s+\S+)/.test(line)).length>1)
      flags.push('This looks like more than one offer. Post one recruit at a time.');
    if(/\{\{\s*Dropdown\s+\d+\s*\}\}/i.test(text))flags.push('Choose wording for each remaining dropdown.');
    if(hs){
      const visits=lines.filter(line=>visitLine.test(line));
      if(visits.length>new Set(visits.map(line=>/^coach/i.test(line)?'coach':'campus')).size)
        flags.push('Keep only one line for each visit type.');
      const visitError=root.NZCFLVisitRules.error(state,{text});
      if(visitError)flags.push(visitError);
      const seen=new Set();
      const headings=root.NZCFLHSPitchLibrary.fields.map(f=>f.label);
      const headingAt=lines.map(line=>headings.find(name=>line.toLowerCase().startsWith(name.toLowerCase()+':')));
      for(const [index,line] of lines.entries()){
        const heading=headingAt[index];
        if(!heading)continue;
        if(seen.has(heading))flags.push('The '+heading+' heading appears twice.');
        seen.add(heading);
        const next=lines[index+1];
        if(line.length===heading.length+1 && (!next || headingAt[index+1] || visitLine.test(next)))
          flags.push('The '+heading+' section is empty.');
      }
      if(seen.size && lines.slice(headingAt.findIndex(Boolean)+1).some(line=>visitLine.test(line)))
        flags.push('Move visit lines above the pitch sections.');
    }
    const limit=root.NZCFLTransferRules.pitchLimitError(text,p,stage);
    if(limit)flags.push(limit);
    return {flags:[...new Set(flags)],type:scholarship?'Scholarship':h.type==='walkon'?'Walk-on':'Type unclear'};
  }

  function render(result,escape){
    if(result.empty)return '';
    const n=result.flags.length;
    return `<div class="rb-pitch-check ${n?'has-flags':'clear'}">
      <div><strong>Pitch check</strong><span>${result.type}</span>
      <b>${n?n+' flag'+(n===1?'':'s'):'✓ No flags'}</b></div>
      ${n?'<ul>'+result.flags.map(f=>'<li>'+escape(f)+'</li>').join('')+'</ul>':''}
    </div>`;
  }
  root.NZCFLPitchChecker={check,render};
})(globalThis);
