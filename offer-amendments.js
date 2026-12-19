(function(root){
  const clean=line=>String(line).replace(/[*_`]/g,'').trim();
  function header(text){
    const lines=String(text || '').split(/\r?\n/);
    let end=0, offerLine=-1, typeLine=-1, type='';
    for(let i=0;i<lines.length;i++){
      const line=clean(lines[i]);
      if(!line){end=i+1;continue;}
      if(offerLine<0 && /^.{1,120}\boffers?\s+\S.+$/i.test(line)){offerLine=i;end=i+1;continue;}
      if(typeLine<0 && /^(?:scholarship(?: offer)?|walk\s*-?\s*on(?: offer)?|wo)\s*[.!:]?$/i.test(line)){
        typeLine=i;type=/^scholarship/i.test(line)?'scholarship':'walkon';end=i+1;continue;
      }
      break;
    }
    return {lines,end,offerLine,typeLine,type};
  }
  function missingNumberHeader(offer,p,stage){
    if(stage!=='hs' || !Number.isInteger(Number(p?.rank)) || Number(p.rank)<=500 || offer?.offerType==='scholarship')return '';
    const h=header(offer?.text);
    if(h.offerLine<0 || h.typeLine<=h.offerLine || h.type!=='walkon')return '';
    const line=h.lines[h.offerLine],match=/\boffers?\s+/i.exec(line);
    if(!match || /#\s*\d+\b|^\s*\d+\b/.test(line.slice(match.index+match[0].length)))return '';
    return line.slice(0,match.index+match[0].length)+'#'+p.rank+' '+line.slice(match.index+match[0].length);
  }
  function fixMissingNumber(offer,p,stage){
    const line=missingNumberHeader(offer,p,stage);
    if(!line)throw Error('This walk-on offer does not need a recruit number.');
    const text=String(offer.text),h=header(text);
    const match=[...text.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)][h.offerLine];
    return text.slice(0,match.index)+line+text.slice(match.index+match[0].replace(/(?:\r\n|\n|\r)$/,'').length);
  }
  function amend(text,action,team,p){
    text=String(text || '');const h=header(text);
    if(action==='header'){
      // Only prepend missing header lines; preserve the original text byte for byte.
      if(h.offerLine>=0 && h.typeLine>=0) throw Error('This offer already has a complete header.');
      if(h.offerLine<0) return team+' offers '+p.position+' '+p.name+'\n'+(h.typeLine<0?'Scholarship\n':'')+'\n'+text;
      const match=text.match(/^[\s\S]*?\boffers?[^\r\n]*(?:\r?\n|$)/i);
      if(!match) throw Error('Could not identify the offer header.');
      return text.slice(0,match[0].length)+'\nScholarship\n'+text.slice(match[0].length);
    }
    if(action==='upgrade'){
      if(!h.type) return amend(text,'header',team,p);
      if(h.type!=='walkon') throw Error('Only walk-on offers can be upgraded.');
      let index=0;
      const lines=text.match(/[^\n]*(?:\n|$)/g) || [];
      return lines.map(line=>index++===h.typeLine ? line.replace(/walk\s*-?\s*on|\bwo\b/i,'Scholarship') : line).join('');
    }
    throw Error('Unknown offer change.');
  }
  function allowed(before,after,team,p){
    return ['header','upgrade'].some(action=>{try{return amend(before,action,team,p)===after;}catch{return false;}});
  }
  // A quick walk-on can already have visit lines without a pitch. Only
  // recognize standalone visit metadata; any other text protects the body.
  function canAddUpgradePitch(offer){
    const h=header(offer?.text);
    if(h.type!=='walkon' || h.offerLine>h.typeLine || offer.offerType==='scholarship' || offer.promises?.length)return false;
    return h.lines.slice(h.end).every(raw=>{
      const line=clean(raw);
      if(!line || /^coach\s+visit(?:\s*\(\s*\d+\s*\/\s*10\s*\))?$/i.test(line))return true;
      const campus=line.match(/^(?:campus|school)\s+visit\b(?:\s*\(\s*\d+\s*\/\s*17\s*\))?(.*)$/i);
      return !!campus && root.NZCFLVisitRules.normalizeCampusLabel(campus[1]).ok;
    });
  }
  function upgrade(offer,p,stage,pitch=''){
    if(typeof pitch!=='string')throw Error('Enter the pitch as text.');
    const text=amend(offer.text,'upgrade',offer.team,p);
    const body=pitch.trim();
    if(!body)return text;
    if(!canAddUpgradePitch(offer))throw Error('Only a plain walk-on can receive a pitch during an upgrade. Existing pitches cannot be edited.');
    // The generic header parser also matches prose like "Our program offers…".
    const h=header(body),first=clean(h.lines[h.offerLine] || '').toLowerCase();
    const duplicateHeader=first && (/#\s*\d+/.test(first) || (p?.name && first.includes(p.name.toLowerCase())));
    if(h.type || duplicateHeader || /\b(?:coach|campus|school)\s+visit\b/i.test(body)){
      throw Error('Paste the pitch only. Keep the offer header and visits separate.');
    }
    const newline=text.includes('\r\n')?'\r\n':'\n';
    const result=text.trimEnd()+newline+newline+body;
    if(result.length>100000)throw Error('The upgraded offer exceeds 100,000 characters.');
    const error=root.NZCFLTransferRules.pitchLimitError(result,p,stage);
    if(error)throw Error(error);
    return result;
  }
  // Commissioner-approved exception for Montana's accidentally empty HS offer.
  // Existing pitches and all other offers retain their normal editing rules.
  function canAddMissingPitch(offer,p,stage){
    if(stage!=='hs' || offer?.id!=='o_4hmajnpk' || offer.team!=='Montana' ||
      offer.createdAt!==1791745926950 || p?.id!=='r197' || p.name!=='Sam Faraimo' ||
      offer.rescinded || p.commitTeam || offer.pitchCompletedAt)return false;
    const h=header(offer.text);
    return h.offerLine>=0 && h.end===h.lines.length;
  }
  function addMissingPitch(offer,p,stage,body){
    if(!canAddMissingPitch(offer,p,stage))throw Error('This offer is not approved for a missing-pitch correction.');
    if(typeof body!=='string' || !body.trim() || body.length>100000)throw Error('Paste the missing pitch.');
    const h=header(body);
    if(h.offerLine>=0)throw Error('The offer header is already saved. Paste only the missing text below it.');
    if(h.end===h.lines.length)throw Error('Add the pitch below the offer type.');
    const old=header(offer.text);
    if(h.type && old.type && h.type!==old.type)throw Error('Use the upgrade button to change the offer type.');
    if(/\b(?:coach|campus|school)\s+visit\b/i.test(body))throw Error('Add visits using Edit visits after saving your pitch.');
    return offer.text+'\n\n'+body.trim();
  }
  function insertVisit(text,phrase){
    text=String(text || '');
    const h=header(text),lines=text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g) || [];
    const offset=lines.slice(0,h.end).reduce((n,line)=>n+line.length,0);
    const prefix=text.slice(0,offset).trimEnd(),body=text.slice(offset);
    return (prefix?prefix+'\n\n':'')+phrase+'\n\n'+body;
  }
  function visitChanges(before={},after={}){
    const result=[],oldCampus=!!(before.campus || before.school),campus=!!(after.campus || after.school);
    const oldLabel=String(before.campusLabel || before.schoolLabel || '').trim(),label=String(after.campusLabel || after.schoolLabel || '').trim();
    if(!!before.coach!==!!after.coach)result.push(after.coach?'Added coach visit.':'Removed coach visit.');
    if(!oldCampus && campus)result.push('Added campus visit'+(label?': '+label:'')+'.');
    else if(oldCampus && !campus)result.push('Removed campus visit.');
    else if(campus && oldLabel!==label)result.push('Changed campus visit from '+(oldLabel || 'unspecified week')+' to '+(label || 'unspecified week')+'.');
    return result;
  }
  function readableEditChange(change){
    if(typeof change!=='string')return 'Offer updated.';
    if(!change.startsWith('Visits updated: '))return change;
    try{
      const v=JSON.parse(change.slice('Visits updated: '.length));
      const parts=[];
      if(v.coach)parts.push('coach visit');
      if(v.campus || v.school)parts.push('campus visit'+(v.campusLabel || v.schoolLabel?': '+(v.campusLabel || v.schoolLabel):''));
      return parts.length?'Visits saved: '+parts.join('; ')+'.':'No visits selected.';
    }catch{return 'Visits updated.';}
  }
  function canFixVisitPlacement(o,p,stage){
    return stage==='hs' && o?.id==='o_959185641613164604_f9308476-6e7f-47ac-8465-861a9e89ba5a' &&
      o.team==='Northwestern' && p?.id==='r59' && p.name==='Brian Koger' &&
      !o.rescinded && !p.commitTeam && !o.visitPlacementFixedAt && !!o.visits?.campus;
  }
  function fixVisitPlacement(o,p,stage){
    if(!canFixVisitPlacement(o,p,stage))throw Error('This offer is not eligible for this formatting correction.');
    const phrase='Campus Visit '+o.visits.campusLabel;
    const lines=o.text.split(/\r?\n/),matches=lines.map((line,i)=>line.trim()===phrase?i:-1).filter(i=>i>=0);
    if(matches.length!==1)throw Error('The visit text changed. Please ask a commissioner to review it.');
    // Replace only the misplaced visit line with a paragraph break. No pitch words change.
    lines[matches[0]]='';
    return insertVisit(lines.join('\n'),phrase);
  }
  function canCorrectBody(o,p,stage){
    return stage==='hs' && p?.id==='r32' && p.name==='Reuben Rains' && o?.id==='o_mwaji8b2' && o.team==='USC' && o.coach==='marthfromsmash' && o.createdAt===1791760070800 && !o.bodyCorrectedAt && !o.rescinded;
  }
  function correctBody(o,p,stage,body){
    if(!canCorrectBody(o,p,stage))throw Error('This one-time correction is not available.');
    body=String(body || '').trim();
    if(!body || body.length>100000)throw Error('Enter the corrected pitch body.');
    if(/\b(?:coach|campus)\s+visit\b/i.test(body) || header(body).end>0)throw Error('Edit only the pitch. Keep headers and visits out of this correction.');
    const h=header(o.text);
    return h.lines.slice(0,h.end).join('\n')+'\n'+body;
  }
  root.NZCFLOfferAmendments={missingNumberHeader,fixMissingNumber,canCorrectBody,correctBody,header,amend,allowed,canAddUpgradePitch,upgrade,canAddMissingPitch,addMissingPitch,insertVisit,visitChanges,readableEditChange,canFixVisitPlacement,fixVisitPlacement};
})(globalThis);
