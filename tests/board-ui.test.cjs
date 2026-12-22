const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const rootDir = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
const boot = script.lastIndexOf('\napplyRoute(routeFromPath(window.location.pathname));');
assert(boot > 0, 'The app bootstrap must be identifiable without executing network requests.');
const source = script.slice(0, boot) + `
  globalThis.app = { DB, UI, committedPromiseOffers, massRescindMatches, confirmMassRescind, saveRescinds, archiveCurrentCycle, archiveSeasonValue, currentOfferAutoPreview, autoPreviewStatus, updateConditionalRulePreview, importEarlyDeclarees, renderEarlyDeclareesSettings, expireSuspendedRequests, saveSuspendedOffer, restoreSuspendedOffer, renderProspectDetail, renderProspectVisits, syncLeagueState, syncSubmitModalLock, offerRequest, watchlistNumbers, renderWatchlist, submitHighSchoolOffer, ownOfferTypeBadge, renderOwnTypeFilter, mergeLeagueState, renderOfferAmendments, captureOfferDraft, readOfferDraft, clearOfferDraft, offerDraftKey, applyConditionalRescinds, readRescindRuleForm, validateRescindRuleDraft, requestQuickWalkon, renderQuickWalkonConfirm, canQuickOfferWalkon, quickOfferWalkon, renderQuickWalkon, renderProspectBoardCard, scheduleSummaryCountdown, dismissSummaryBanner, bindFloatingSubmit, extractPromises, cleanDisplayPromises, readCprBoard, updateBucksEntries, renderBucksSettings, renderCprProfile, cprPreviousSchool, ensureCprScholarshipThreads, renderAutoCommitSettings, stageAutoCommits, readScholarshipCapacity, buildPromiseArchive, parseCsvRows, offerCountForProspect, refreshScholarshipHistory, submitCprOffer, renderSubmitModal, createCprPlayer, loadClassData, resetOfferWindow, setOffersLocked, offersLocked, pendingCommitChanges, restoreSettingsDraft, renderOfferBlock, renderRescindFilterFields, renderVisitLedger, visibleBoardProspectIds, setRecruitingStage, requestReset, approveDangerReset, beginSettingsDraft, hasSettingsChanges, canLeaveSettings, saveSettingsChanges, saveDBNow, leagueStatePayload, mergeSettingsValue, updateCommitsFromSheet, runBackupNow, setTransferFilter, renderTransferFilters, renderClassSetup, requestManualCommitOverride, applyManualCommitOverride, requestClearCommit, clearManualCommitOverride, applyManualCommitOverrides, clearRecruitingBoard, findProspectFromSheetRow, transferCardStyle, parseFullClass, prospectFromRosterRow, confirmTransferImport, releaseSingleStageBoard, addOfferDirect, render, renderNav, navigateTo, applyRoute, setReady(){ dbReady = true; sessionReady = true; }, renderFeed, renderBoardSearchResults, renderTeamsPage,
    renderThreadProspectList, renderProspectDetail, builtInTeamBranding, getTeamBranding, allTeamBrands, activeTeamBrands, isTeamAvailable, teamMatchesForQuery, updatePitchCheck,
    loadWatchlist, toggleWatchlist, requestWatchlistBulk, confirmWatchlistBulk, syncWatchlistScope, watchlistCycleKey, renderWatchlistFlag, setWatchlistAuto, loadCprMetadata, renderMyCommits, renderCoachHistory, loadCoachHistory, openPlayerRename, renderPlayerRename, savePlayerRename,
    mobileRecruitName, renderRecruitName, renderMyOffers, renderCommitsForTeam, renderTeamOffers, renderConditionalRescinds, renderRecruitValues, teamBorderColor, bindEvents, applyDefaultClassData, releaseWave1, releaseWave2,
    openHeaderEdit, renderHeaderEditModal, saveHeaderEdit, syncHSVisitDraft, renderEditOfferModal, saveOfferEdit, currentHSPitches, findHSPitchPlayer, renderHSPitchEditor, renderHSPitchBuilder, buildHSPitchDraft, applyHSVisits, hsBuilderVisits, parseOfferSheet, bindHSPitches, fitHSPitchOptions,
    amendOwnOffer, requestUnrescind, confirmSingleRescind, refreshRankings, readBootLeague, setBootProgress, waitForBoot, setSession(value){ SESSION = value; } };
})();`;

function element(attributes = {}) {
  return { style: {}, value: '', classList: { toggle(){} },
    getAttribute(name){ return attributes[name] ?? null; },
    setAttribute(name, value){ attributes[name] = value; } };
}

// Only the DOM surface used by these handlers is needed; no live account,
// browser, storage, or API is involved in these rendering regressions.
function harness() {
  const elements = { 'rb-app': element() };
  let cards = [];
  let commitLinks = [];
  const results = element();
  let resultHTML = '';
  Object.defineProperty(results, 'innerHTML', {
    get(){ return resultHTML; },
    set(html){
      resultHTML = html;
      function nodes(attribute) {
        return [...html.matchAll(new RegExp('<[^>]+\\b' + attribute + '="[^"]*"[^>]*>', 'g'))]
          .map(match => element(Object.fromEntries([...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]]))));
      }
      cards = nodes('data-prospect-card');
      commitLinks = nodes('data-open-team-commits');
    }
  });
  const document = {
    getElementById(id){ return elements[id] || null; },
    querySelector(){ return null; },
    querySelectorAll(selector){
      if (selector === '[data-open-prospect]' || selector === '[data-prospect-card]') return cards;
      if (selector === '[data-open-team-commits]') return commitLinks;
      return [];
    }
  };
  const window = {
    location: { protocol: 'file:', pathname: '/', search: '' },
    localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} },
    history: { pushState(){}, replaceState(){} }, scrollTo(){}, addEventListener(){}
  };
  const context = vm.createContext({ window, document, navigator: {}, console,
    setTimeout(){ return 0; }, clearTimeout(){}, setInterval(){ return 0; }, clearInterval(){},
    fetch(){ throw new Error('Regression checks must not contact a live API.'); }
  });
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'offer-amendments.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'team-branding.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'team-status.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'watchlist-scope.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'cpr-rules.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'walkon-limit.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'scholarship-history.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'offer-window.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'auto-commits.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'recruiting-limits.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'transfer-rules.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'promise-lists.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'hs-pitch-library.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'visit-rules.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'coach-recap.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'pitch-checker.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'archive-season.js'), 'utf8'), context);
  vm.runInContext(source, context);
  const { app } = context;
  app.setSession({ team: 'Michigan State', username: 'Test coach', discordId: 'fixture', accessLevel: 'coach' });
  app.DB.prospects = {
    r1: { id: 'r1', rank: 1, name: 'Jordan Able', position: 'QB', hometown: 'Akron, OH', commitTeam: 'Boise State' },
    r2: { id: 'r2', rank: 2, name: 'Morgan Baker', position: 'WR', hometown: 'Austin, TX', commitTeam: '' },
    r3: { id: 'r3', rank: 3, name: 'Casey Cole', position: 'RB', hometown: 'Boston, MA', commitTeam: '' }
  };
  app.DB.threads = [
    { id: 'wave1', title: '5 Star Recruiting Board', stars: 5, prospectIds: ['r1', 'r2'] },
    { id: 'wave2', title: '4 Star Recruiting Board', stars: 4, prospectIds: ['r3', 'missing'] }
  ];
  return { app, context, elements, results, getCards: () => cards, getCommitLinks: () => commitLinks };
}

function prospectIDs(html) {
  return [...html.matchAll(/data-prospect-card="1"[^>]*data-open-prospect="([^"]+)"/g)].map(match => match[1]);
}

test('recap links to recruits on the board and is hidden after an account change',()=>{
  const {app,elements}=harness();
  app.setReady();
  app.UI.view='feed';
  app.syncWatchlistScope();
  app.UI.watchlistIds=['r1'];
  app.UI.watchlistLoaded=true;
  app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',app.watchlistCycleKey()]),version:1,baseline:null};
  app.render();
  const board=elements['rb-app'].innerHTML;
  assert.match(board,/Recruiting recap/);
  assert.match(board,/Class to date/);
  assert.match(board,/Watchlist activity/);
  assert.match(board,/Five-star commitments/);
  assert.match(board,/href="\/prospect\/r1"/);
  assert.doesNotMatch(board,/wvu-stadium/);
  app.setSession({team:'Michigan State',discordId:'different',accessLevel:'coach'});
  app.render();
  assert.doesNotMatch(elements['rb-app'].innerHTML,/Recruiting recap/);
});

test('empty recap distinguishes a new class from a quiet period and only links to existing commits',()=>{
  const {app,elements}=harness();
  app.setReady();app.UI.view='feed';app.syncWatchlistScope();
  app.UI.watchlistLoaded=true;
  const baseline={at:200,commits:{r1:'boise state'}};
  app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',app.watchlistCycleKey()]),version:1,baseline};
  app.render();
  assert.match(elements['rb-app'].innerHTML,/No commitments yet/);
  assert.equal(elements['rb-app'].innerHTML.match(/class="rb-recap-hero"/g).length,3);
  assert.equal(elements['rb-app'].innerHTML.match(/class="rb-recap-art" aria-hidden="true"/g).length,3);
  assert.equal(elements['rb-app'].innerHTML.match(/class="rb-recap-symbol"/g).length,3);
  assert.match(elements['rb-app'].innerHTML,/class="rb-recap-rankings" href="https:\/\/docs.google.com\/spreadsheets\/[^"]+#gid=823322821" target="_blank"[^>]*><span id="rb-recap-rank" data-team="michigan state">247 Rankings<\/span>/);
  assert.doesNotMatch(elements['rb-app'].innerHTML,/data-recap="commits"/);
  app.DB.prospects.r2.commitTeam='Michigan State';
  baseline.commits.r2='michigan state';
  app.render();
  assert.match(elements['rb-app'].innerHTML,/No new commitments/);
  assert.match(elements['rb-app'].innerHTML,/data-recap="commits"[^>]*>1 commit this cycle/);
  app.UI.coachRecap.expanded='wins';
  app.render();
  assert.match(elements['rb-app'].innerHTML,/aria-label="Close list"/);
  assert.doesNotMatch(elements['rb-app'].innerHTML,/rb-recap-rankings/);
  app.UI.coachRecap.expanded='';
  app.render();
  assert.match(elements['rb-app'].innerHTML,/rb-recap-rankings/);
});

test('recap highlights only home five-stars, keeps three cards and routes recent rule details to My Offers',()=>{
  const {app,elements}=harness();
  app.setReady();
  app.UI.view='feed';
  app.DB.prospects.r2.commitTeam='Michigan State';
  app.DB.offersByProspect.r3=[{id:'o3',team:'Michigan State',text:'Scholarship',rescinded:true,
    rescindedAt:202,conditionalRescindRuleId:'rule',rescindReason:'Conditional rescind: WR <limit>'}];
  app.syncWatchlistScope();app.UI.watchlistLoaded=true;
  const recap=app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',app.watchlistCycleKey()]),version:1,baseline:{at:200,commits:{}}};
  app.render();
  const board=elements['rb-app'].innerHTML;
  assert.equal((board.match(/class="rb-recap-card /g) || []).length,3);
  assert.equal((board.match(/rb-recap-own-star/g) || []).length,2);
  assert.match(board,/rb-recap-own-star" data-open-prospect="r2"/);
  assert.doesNotMatch(board,/rb-recap-own-star" data-open-prospect="r1"/);
  assert.match(board,/★ Your team/);
  assert.match(board,/1 conditional rescind/);
  recap.rulesOpen=true;app.UI.myOffersFilter='active';
  const offers=app.renderMyOffers();
  assert.match(offers,/WR &lt;limit&gt;/);
  assert.doesNotMatch(offers,/WR <limit>/);
  assert.match(offers,/Since last sign-in/);
  recap.baseline.at=202;
  assert.doesNotMatch(app.renderMyOffers(),/rb-recap-rules/);
});

test('Mark seen refreshes a conflicting recap without clearing unseen changes or carrying errors across tabs',async()=>{
 const {app,context,elements}=harness();
 app.setReady();app.UI.view='feed';app.UI.leagueVerified=true;
 context.window.location.protocol='https:';
 const cycleKey=app.watchlistCycleKey();
 const recap=app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',cycleKey]),version:3,baseline:{at:100,commits:{}}};
 const button={dataset:{recap:'seen'}},doc=context.document,other=doc.querySelectorAll;
 doc.querySelectorAll=s=>s==='[data-recap]'?[button]:other(s);
 const requests=[];
 context.fetch=async(url,opts)=>{
  if(url.startsWith('/api/league/state'))return {ok:true,status:200,json:async()=>({state:{...app.DB,updatedAt:555}})};
  if(url!=='/api/coach-recap')return {ok:true,status:200,json:async()=>({ok:true,ids:[],cycleKey})};
  const body=JSON.parse(opts.body);requests.push(body);
  if(body.action==='open')return {ok:true,status:200,json:async()=>({ok:true,cycleKey,version:4,baseline:{at:200,commits:{}}})};
  return {ok:false,status:requests.length===1?409:503,json:async()=>({error:'Recap conflict'})};
 };
 app.render();await button.onclick();
 assert.deepEqual(requests.map(x=>x.action),['seen','open']);
 assert.equal(requests[0].reviewedAt,100);assert.equal(recap.version,4);assert.equal(recap.error,'');
 await button.onclick();assert.equal(requests[2].reviewedAt,200);
 assert.match(elements['rb-app'].innerHTML,/Recap conflict/);
 app.navigateTo('myoffers');await new Promise(resolve=>setImmediate(resolve));
 assert.doesNotMatch(elements['rb-app'].innerHTML,/Recap conflict/);
 assert.equal(requests.at(-1).action,'open');
});

test('View all and activity page changes keep the pager in place without scrolling to the list',async()=>{
  const {app,context,elements}=harness();
  app.setReady();
  app.UI.view='feed';
  app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',app.watchlistCycleKey()]),version:1,baseline:null,page:0};
  const buttons=[['expand-watch'],['close'],['next','1'],['last','3'],['prev','2'],['first','0']].map(([recap,page])=>({
    dataset:{recap,page},focus(options){assert.equal(options.preventScroll,true);}
  }));
  const doc=context.document, queryAll=doc.querySelectorAll;
  const pager={
    getBoundingClientRect(){
      const top=(app.UI.coachRecap.page===3?460:760)-context.window.scrollY;
      return {top,bottom:top+50};
    },
    querySelector:selector=>buttons.find(b=>selector==='[data-recap="'+b.dataset.recap+'"]')
  };
  doc.querySelectorAll=selector=>selector==='[data-recap]'?buttons:queryAll(selector);
  doc.querySelector=selector=>selector==='.rb-recap-list'?{scrollIntoView(){assert.fail('Unexpected scroll to list');}}:
    selector==='.rb-recap-pages'?pager:pager.querySelector(selector) || null;
  context.window.innerHeight=700;
  context.window.scrollY=400;
  context.window.scrollTo=position=>{context.window.scrollY=position.top;};
  context.window.scrollBy=position=>{context.window.scrollY+=position.top;};
  app.render();
  await buttons[0].onclick();
  assert.equal(app.UI.coachRecap.expanded,'watch');
  assert.doesNotMatch(elements['rb-app'].innerHTML,/rb-recap-grid/);
  assert.equal(elements['rb-app'].innerHTML.match(/data-recap="close"/g).length,1);
  await buttons[1].onclick();
  assert.equal(app.UI.coachRecap.expanded,'');
  assert.match(elements['rb-app'].innerHTML,/rb-recap-grid/);
  assert.equal(context.window.scrollY,400);
  await buttons[0].onclick();
  elements['rb-activity-results']={querySelectorAll:()=>[]};
  for(const button of buttons.slice(2)){
    await button.onclick();
    assert.equal(app.UI.coachRecap.page,Number(button.dataset.page));
    assert.equal(pager.getBoundingClientRect().top,360);
  }
});

test('activity page field accepts complete numbers on Enter or blur and cancels on Escape',()=>{
  const {app,context,elements}=harness();
  app.UI.view='watchlist';
  const recap=app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',app.watchlistCycleKey()]),version:1,page:1};
  const input={dataset:{pageCount:'17'},defaultValue:'2',blur(){this.onblur();}};
  elements['rb-activity-results']={querySelectorAll:()=>[]};
  const doc=context.document, queryAll=doc.querySelectorAll;
  doc.querySelectorAll=selector=>selector==='[data-page-count]'?[input]:queryAll(selector);
  app.bindEvents();
  input.onfocus();
  assert.equal(input.value,'');
  assert.equal(input.placeholder,'2');
  for(const [text,key,expected] of [['12','Enter',12],['5','blur',5],['8','Escape',2],['','blur',2],
    ['0','Enter',1],['999','blur',17],['1.5','Enter',2],['invalid','blur',2]]){
    recap.page=1;
    input.value=text;
    if(key==='blur')input.blur();
    else input.onkeydown({key,preventDefault(){}});
    assert.equal(recap.page,expected-1);
    assert.equal(input.value,String(expected));
  }
});

test('activity types toggle independently, All retains the search and Reset clears both',()=>{
  const {app,context,elements}=harness();
  app.setReady();
  app.UI.view='watchlist';
  app.syncWatchlistScope();
  app.UI.watchlistIds=['r1','r2','r3'];
  app.UI.watchlistLoaded=true;
  const recap=app.UI.coachRecap={scope:JSON.stringify(['fixture','michigan state',app.watchlistCycleKey()]),version:1,page:4};
  app.DB.offersByProspect={r2:[{team:'Boise State',text:'Scholarship',createdAt:10,rescinded:true,rescindedAt:20}]};
  const input=elements['rb-activity-search']={value:'',focus(){}};
  const results=elements['rb-activity-results']={querySelectorAll:()=>[]};
  const reset=element(),doc=context.document,queryAll=doc.querySelectorAll;
  const buttons=Object.fromEntries(['all','commit','offer','upgrade','rescind'].map(activityKind=>
    [activityKind,{...element(),dataset:{activityKind}}]));
  doc.querySelectorAll=selector=>selector==='[data-activity-kind]'?Object.values(buttons):queryAll(selector);
  doc.querySelector=selector=>selector==='[data-activity-reset]'?reset:null;
  app.bindEvents();
  buttons.commit.onclick();buttons.rescind.onclick();
  input.value='boise';input.oninput();
  assert.equal(recap.page,0);
  assert.match(results.innerHTML,/Committed to Boise State/);
  assert.match(results.innerHTML,/Boise State rescinded its offer/);
  assert.doesNotMatch(results.innerHTML,/offered a scholarship/);
  buttons.commit.onclick();
  assert.doesNotMatch(results.innerHTML,/Committed to Boise State/);
  assert.equal(buttons.rescind.getAttribute('aria-pressed'),'true');
  buttons.rescind.onclick();
  assert.equal(buttons.all.getAttribute('aria-pressed'),'true');
  buttons.offer.onclick();buttons.all.onclick();
  assert.equal(input.value,'boise');
  assert.equal(buttons.offer.getAttribute('aria-pressed'),'false');
  buttons.upgrade.onclick();reset.onclick();
  assert.equal(input.value,'');
  assert.equal(buttons.all.getAttribute('aria-pressed'),'true');
  assert.equal(reset.disabled,true);
});

test('pitch check updates the warning without rewriting a draft or disabling posting',()=>{
  const {app,elements}=harness();
  app.UI.submitTargetId='r2';
  assert.match(app.renderSubmitModal(),/id="rb-pitch-check"/);
  const result=elements['rb-pitch-check']=element();
  const field=elements['rb-sheet-text']=element();
  const button=elements['rb-submit-sheet-btn']=element();
  const draft='Michigan State offers #2 Morgan Baker\nWalk-On';
  field.value=draft;
  app.updatePitchCheck();
  assert.match(result.innerHTML,/require a scholarship/);
  assert.equal(field.value,draft);
  assert.ok(!button.disabled);
  field.value=draft.replace('Walk-On','Scholarship');
  app.updatePitchCheck();
  assert.match(result.innerHTML,/No flags/);
  field.value='';
  app.updatePitchCheck();
  assert.equal(result.innerHTML,'');
});

test('opening the board renders summaries without hidden recruit cards', () => {
  const { app } = harness();
  const html = app.renderFeed();
  assert.equal((html.match(/data-open-thread=/g) || []).length, 2);
  assert.deepEqual(prospectIDs(html), []);
  assert.match(html, /3 prospects/);
  assert.match(html, /#1&ndash;2/);
  assert.match(html, /id="rb-board-player-results"[^>]*><\/div>/);
});

test('search matches names, ranks and hometowns without rendering unrelated recruits', () => {
  const { app } = harness();
  for (const [query, expected] of [[' MORGAN ', ['r2']], ['#1', ['r1']], ['boston', ['r3']], ['2', ['r2']], ['o', ['r1', 'r2', 'r3']]]) {
    assert.deepEqual(prospectIDs(app.renderBoardSearchResults(query)), expected);
  }
  assert.equal(app.renderBoardSearchResults('  '), '');
  assert.match(app.renderBoardSearchResults('unknown prospect'), /No recruits match that search/);
});

test('search respects committed/uncommitted filters and fresh league updates', () => {
  const { app } = harness();
  app.UI.boardCommitFilter = 'committed';
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('o')), ['r1']);
  app.UI.boardCommitFilter = 'uncommitted';
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('o')), ['r2', 'r3']);
  app.DB.prospects.r2.commitTeam = 'Michigan State';
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('morgan')), []);
  app.UI.boardCommitFilter = 'all';
  app.DB.prospects.r2.name = 'Renamed Recruit';
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('morgan')), []);
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('renamed')), ['r2']);
});

test('single-board recruiting stages still expose their recruits immediately', () => {
  const { app } = harness();
  app.DB.recruitingStage = 'transfer';
  app.DB.threads = [app.DB.threads[0]];
  const html = app.renderFeed();
  assert.match(html, /data-thread-search="wave1"/);
  assert.deepEqual(prospectIDs(html), ['r1', 'r2']);
});

test('dynamically rendered results retain recruit, commitment and offer-detail actions', () => {
  const h = harness();
  h.elements['rb-board-search'] = element();
  h.elements['rb-board-cards'] = element();
  h.elements['rb-board-player-results'] = h.results;
  h.app.bindEvents();
  const input = h.elements['rb-board-search'];
  input.value = 'jordan'; input.oninput();
  assert.equal(h.elements['rb-board-cards'].style.display, 'none');
  assert.deepEqual(prospectIDs(h.results.innerHTML), ['r1']);
  assert.equal(typeof h.getCards()[0].onclick, 'function');
  assert.equal(typeof h.getCommitLinks()[0].onclick, 'function');
  const event = { preventDefault(){}, stopPropagation(){}, target: { closest(){ return null; } } };
  h.getCommitLinks()[0].onclick(event);
  assert.equal(h.app.UI.view, 'teamcommits');
  assert.equal(h.app.UI.teamCommitsTeam, 'Boise State');
  assert.equal(h.app.UI.teamCommitsReturn.view, 'feed');
  h.app.UI.view = 'feed';
  h.getCards()[0].onclick({ ...event, target: { closest(){ return {}; } } });
  assert.equal(h.app.UI.view, 'feed', 'Expanding an offer must not navigate to its recruit.');
  h.getCards()[0].onclick(event);
  assert.equal(h.app.UI.view, 'prospect');
  assert.equal(h.app.UI.prospectId, 'r1');
  input.value = ''; input.oninput();
  assert.equal(h.elements['rb-board-cards'].style.display, 'flex');
  assert.equal(h.results.style.display, 'none');
  assert.equal(h.results.innerHTML, '');
});

test('cached built-in branding preserves live overrides, aliases and replacements', () => {
  const { app, context } = harness();
  const first = app.builtInTeamBranding();
  assert.equal(app.builtInTeamBranding(), first);
  assert.equal(app.getTeamBranding('California').region, 'Cal');
  app.DB.teamBranding.cal = { region: 'Cal', primary: '#abcdef' };
  assert.equal(app.getTeamBranding('Cal').primary, '#abcdef');
  app.DB.teamBranding.cal.primary = '#123456';
  assert.equal(app.getTeamBranding('California').primary, '#123456');
  app.DB.teamBranding = {};
  assert.equal(app.getTeamBranding('Cal').primary, first.cal.primary);
  context.window.NZCFL_TEAM_BRANDS = [{ region: 'Test School', primary: '#123abc' }];
  assert.equal(app.getTeamBranding('Test School').primary, '#123abc');
  assert.equal(app.activeTeamBrands().length, 1);
});

test('team borders remain visible for every built-in school, including navy and black', () => {
  const { app, context } = harness();
  function luminance(hex) {
    const rgb = hex.match(/[\da-f]{2}/gi).map(part => parseInt(part, 16) / 255);
    const linear = rgb.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return linear.reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  }
  const background = luminance('#1c1d1f');
  for (const brand of context.window.NZCFL_TEAM_BRANDS) {
    const color = app.teamBorderColor(brand);
    assert.match(color, /^#[\da-f]{6}$/i);
    assert((luminance(color) + 0.05) / (background + 0.05) >= 3, brand.region);
  }
  assert.equal(app.teamBorderColor({ primary: '#ffffff' }), '#ffffff');
  assert.equal(app.teamBorderColor({ primary: '#fff' }), '#ffffff');
  assert.equal(app.teamBorderColor({ primary: 'invalid' }), '#85888b');
});

test('a slow team lookup advances through 90% and only completion can reach 100%',async()=>{
  const {app,context,elements}=harness();
  let elapsed=0,tick,stopped=false,finish;
  context.Date={now:()=>elapsed};
  context.setInterval=fn=>{tick=fn;return 123;};
  context.clearInterval=id=>{stopped=id===123;};
  const bar=elements['rb-boot-progress']=element({'aria-valuenow':'78'});
  bar.firstElementChild=element();
  elements['rb-boot-percent']=element();
  elements['rb-boot-message']=element();
  const pending=app.waitForBoot(new Promise(resolve=>{finish=resolve;}),84,99,'Loading teams…');
  elapsed=1200;tick();
  assert.equal(bar.getAttribute('aria-valuenow'),'90');
  elapsed=4000;tick();
  assert.ok(Number(bar.getAttribute('aria-valuenow'))>90);
  elapsed=15000;tick();
  assert.ok(Number(bar.getAttribute('aria-valuenow'))<99);
  finish('done');
  assert.equal(await pending,'done');
  assert.ok(stopped);
});

test('boot progress follows decoded league bytes and never reverses on a late response', async () => {
  const {app, context, elements} = harness();
  Object.assign(context, {TransformStream, Response});
  const progress = [];
  const bar = elements['rb-boot-progress'] = element({'aria-valuenow':'15'});
  bar.firstElementChild = element();
  elements['rb-boot-message'] = element();
  elements['rb-boot-percent'] = {set textContent(value){ progress.push(value); }};
  const {onRequestGet} = await import('../functions/api/league/state.js');
  const response = await onRequestGet({env:{AUTH_KV:{get:async()=>({updatedAt:3, label:'Hércules'})}}});
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(Number(response.headers.get('x-league-bytes')), bytes.length);
  const stream = new ReadableStream({start(controller){
    controller.enqueue(bytes.slice(0, Math.ceil(bytes.length/2)));
    controller.enqueue(bytes.slice(Math.ceil(bytes.length/2)));
    controller.close();
  }});
  const data = await app.readBootLeague(new Response(stream, {headers:response.headers}));
  assert.equal(data.state.label, 'Hércules');
  assert.deepEqual(progress, ['30%', '52%', '75%']);
  app.setBootProgress(100, 'Ready');
  app.setBootProgress(75, 'Late');
  assert.equal(bar.getAttribute('aria-valuenow'), '100');
  assert.equal(bar.firstElementChild.style.width, '100%');
  assert.equal(elements['rb-boot-message'].textContent, 'Ready');
  assert.deepEqual(await app.readBootLeague(Response.json(data)), data);
});

test('the recap alone loads the team’s 247 rank and shares cached ranks with My Commits', async () => {
  for(const [entry,label] of [[{rank:9},'#9 on 247'],[{rank:91,tied:true},'T-91 on 247'],[null,'247 Rankings']]){
    const {app,context,elements}=harness();
    context.window.location.protocol='https:';
    let loads=0;
    context.fetch=async url=>{
      assert.equal(url,'/api/rankings');
      loads++;
      return {ok:true,json:async()=>({ok:true,teams:{'michigan state':entry,ucla:{rank:1}}})};
    };
    await app.refreshRankings();
    assert.equal(loads,0);
    const recap=elements['rb-recap-rank']={dataset:{team:'michigan state'}};
    await app.refreshRankings();
    assert.equal(recap.textContent,label);
    delete elements['rb-recap-rank'];
    elements['rb-ranking-status']=element();
    const own=elements['rb-commit-rank']={dataset:{team:'michigan state'}};
    app.bindEvents();
    assert.equal(own.textContent,entry?label.split(' ')[0]:'');
    assert.equal(loads,1);
  }
});

test('247 shows the current school rank on My Commits and leaves past cycles alone', async () => {
  const {app, context, elements} = harness();
  assert.match(app.renderTeamsPage(), /data-team-sort="rank"/);
  assert.match(app.renderMyCommits(), /id="rb-commit-rank" data-team="michigan state"/);
  const badge = elements['rb-commit-rank'] = {dataset:{team:'michigan state'}};
  const status = elements['rb-ranking-status'] = element();
  context.window.location.protocol = 'https:';
  context.fetch = async url => {
    assert.equal(url, '/api/rankings');
    return {ok:true, json:async () => ({ok:true, stale:true, teams:{'michigan state':{rank:10,tied:true}, ucla:{rank:1}}})};
  };
  await app.refreshRankings();
  assert.equal(badge.textContent, 'T-10');
  assert.match(status.textContent, /cached/);
  app.UI.myCommitsTab = 'history';
  assert.doesNotMatch(app.renderMyCommits(), /rb-commit-rank/);
});

test('coached and uncoached teams share row sizing and retain commissioner controls', () => {
  const { app } = harness();
  app.setSession({ team: 'Michigan State', accessLevel: 'commissioner' });
  app.UI.teamLinks = { 'bowling green': { team: 'Bowling Green', discordId: 'coach-1', displayName: 'adm', accessLevel: 'moderator' } };
  const html = app.renderTeamsPage();
  const openings = [...html.matchAll(/<div class="rb-card rb-team-card"[^>]+>/g)].map(match => match[0]);
  assert.equal(openings.length, 100);
  assert(openings.every(tag => !/padding:|height:|border-color:/.test(tag)), 'Team rows must share CSS sizing instead of per-team dimensions.');
  assert.match(html, /data-admin-unlink-team="Bowling Green"/);
  assert.match(html, /data-admin-change-team="coach-1"/);
  assert.match(html, /data-admin-access-level="coach-1"/);
  assert.match(html, /No Discord linked/);
});

test('moderators can review, save or discard pending coach changes on mobile', () => {
  const { app } = harness();
  app.setSession({ team: 'Michigan State', accessLevel: 'moderator' });
  app.UI.teamLinks = { hawaii: { team: 'Hawaii', discordId: 'coach-1', displayName: 'Coach' } };
  const initial = app.renderTeamsPage();
  assert.match(initial, /<button [^>]*aria-haspopup="dialog"[^>]*data-mobile-team-admin-team="Hawaii"/);
  assert.doesNotMatch(initial, /id="rb-save-team-changes"/);
  app.UI.teamPending.unlinks.hawaii = { team: 'Hawaii', discordId: 'coach-1' };
  const pending = app.renderTeamsPage();
  assert.match(pending, /1 unsaved team change/);
  assert.match(pending, /Pending removal/);
  assert.match(pending, /class="rb-card rb-team-save"><button class="rb-btn" id="rb-discard-team-changes"/);
  assert.match(pending, /id="rb-save-team-changes">Save changes/);
  app.UI.savingTeams = true;
  const saving = app.renderTeamsPage();
  assert.match(saving, /Saving changes/);
  assert.doesNotMatch(saving, /id="rb-(save|discard)-team-changes"/);
});

test('team offers show the rescind before expansion and announce visible positions as selected', () => {
  const { app } = harness();
  app.UI.teamOffersTeam = 'Hawaii';
  app.DB.offersByProspect.r2 = [{ id: 'o2', team: 'Hawaii', text: 'Scholarship', rescinded: true }];
  const html = app.renderTeamOffers();
  const summary = html.match(/<summary class="rb-offer-summary rb-team-offer-summary">(.*?)<\/summary>/)[1];
  assert.match(summary, /rb-rescinded-badge">Rescinded/);
  assert.match(html, /data-position-bucket="WR" aria-pressed="true"/);
  app.UI.positionFilters['offers:hawaii'] = { WR: true };
  assert.match(app.renderTeamOffers(), /data-position-bucket="WR" aria-pressed="false"/);
});

test('contracted schools stay off Teams and team selection even with stale coach links and branding overrides',()=>{
 const {app,context}=harness();
 app.UI.teamLinks={toledo:{team:'Toledo',discordId:'old'},princeton:{team:'Princeton',discordId:'another'}};
 app.DB.teamBranding={toledo:{...app.getTeamBranding('Toledo'),logoUrl:'/historical-toledo.svg'}};
 const html=app.renderTeamsPage();
 assert.match(html,/100 teams · 0 linked Discord accounts/);
 assert.match(html,/Northern Illinois/);
 assert.equal(app.allTeamBrands().length,120);
 for(const name of context.NZCFLTeamStatus.contracted){
  assert.ok(!html.includes('data-open-team-commits="'+name+'"'),name);
  assert.equal(app.isTeamAvailable(name),false);
  assert.equal(app.isTeamAvailable(app.getTeamBranding(name).abbrev),false);
  assert.ok(app.teamMatchesForQuery(name).every(brand=>!context.NZCFLTeamStatus.isContracted(brand.region)));
 }
 assert.equal(app.isTeamAvailable('NIU'),true);
 assert.equal(app.teamMatchesForQuery('Northern Illinois')[0].region,'Northern Illinois');
 app.setSession({team:'Michigan State',accessLevel:'commissioner'});
 assert.match(app.renderClassSetup(),/100 default teams loaded/);
 assert.doesNotMatch(app.renderClassSetup(),/120 default teams loaded/);
});

test('contracted team logos remain on transfer and CPR profiles and historical commitments',()=>{
 const {app,context}=harness();
 for(const team of context.NZCFLTeamStatus.contracted){
  const brand=app.getTeamBranding(team),p=app.DB.prospects.r1;
  Object.assign(p,{grade:'JR',yearsLeft:2,transferFrom:team,previousTeam:team,commitTeam:team});
  app.UI.prospectId='r1';app.DB.recruitingStage='transfer';
  assert.ok(app.renderProspectDetail().includes(brand.logoUrl.replace(/&/g,'&amp;')),team+' transfer logo');
  app.DB.recruitingStage='cpr';
  assert.ok(app.renderCprProfile(p).includes(brand.logoUrl.replace(/&/g,'&amp;')),team+' CPR logo');
  assert.ok(app.renderCommitsForTeam(team).includes(p.name),team+' commitment');
 }
});

test('the full bundled class stays lightweight before a search', () => {
  const { app, context } = harness();
  app.DB.threads = []; app.DB.prospects = {};
  vm.runInContext(fs.readFileSync(path.join(rootDir, 'default-class-2062.js'), 'utf8'), context);
  assert(app.applyDefaultClassData(context.window.NZCFL_DEFAULT_CLASS_CSV));
  app.releaseWave1(); app.releaseWave2();
  assert(Object.keys(app.DB.prospects).length > 2000);
  const html = app.renderFeed();
  assert.deepEqual(prospectIDs(html), []);
  assert(Buffer.byteLength(html) < 10000, 'Board markup must not include a hidden copy of the full class.');
});

test('a recruit committed to the viewing coach gets the gold title and explicit indicator', () => {
  const { app } = harness();
  app.UI.prospectId = 'r1';
  app.setSession({ team: 'Boise State', accessLevel: 'coach' });
  const html = app.renderProspectDetail();
  assert.match(html, /class="rb-h rb-prospect-title-owned"[^>]*>#1 Jordan Able<\/div>/);
  assert.match(html, /Committed to your team/);
  assert.match(html, /data-open-team-commits="Boise State"/);
  assert(!html.includes('data-open-submit='));
  app.DB.prospects.r1.commitTeam = 'Cal';
  app.setSession({ team: 'California', accessLevel: 'coach' });
  assert.match(app.renderProspectDetail(), /Committed to your team/);
});

test('own-commit styling clears when the viewer or recruit commitment changes', () => {
  const { app } = harness();
  app.UI.prospectId = 'r1';
  for (const session of [null, { team: '' }, { team: 'Michigan State' }]) {
    app.setSession(session);
    const html = app.renderProspectDetail();
    assert(!html.includes('rb-prospect-title-owned'));
    assert(!html.includes('Committed to your team'));
  }
  app.setSession({ team: 'Boise State' });
  assert.match(app.renderProspectDetail(), /Committed to your team/);
  app.DB.prospects.r1.commitTeam = '';
  const html = app.renderProspectDetail();
  assert(!html.includes('rb-prospect-title-owned'));
  assert(!html.includes('Committed to your team'));
  assert.match(html, /data-open-submit="r1"/);
});


test('mobile names abbreviate first names without losing surnames or suffixes', () => {
  const { app } = harness();
  for (const [full, compact] of [['Shane Starks', 'S. Starks'], ['Pharaoh Lizotte', 'P. Lizotte'], ['John James Smith Jr.', 'J. Smith Jr.'], ['Alex de la Cruz', 'A. de la Cruz'], ['Prince', 'Prince']]) {
    assert.equal(app.mobileRecruitName(full), compact);
    const html = app.renderRecruitName(full);
    assert.ok(html.includes('rb-desktop-only">' + full));
    assert.ok(html.includes('rb-mobile-only">' + compact));
  }
  assert.ok(!app.renderRecruitName('<img> Smith').includes('<img>'));
});

test('mobile presentation preserves full-name search, recruit details, and commitment actions', () => {
  const { app } = harness();
  app.DB.prospects.r1.name = 'Pharaoh Lizotte';
  app.DB.prospects.r1.rating = 91;
  const html = app.renderBoardSearchResults('Pharaoh Lizotte');
  assert.match(html, /rb-mobile-only">P\. Lizotte/);
  assert.match(html, /QB<span class="rb-recruit-rating"> &middot; 91/);
  assert.match(html, /aria-label="Committed to Boise State"/);
  assert.match(html, /data-open-team-commits="Boise State"/);
  app.UI.prospectId = 'r1';
  assert.match(app.renderProspectDetail(), /#1 Pharaoh Lizotte<\/div>/);
});

test('offer and commit lists keep balanced markup and full data with mobile names', () => {
  const { app } = harness();
  app.DB.offersByProspect.r1 = [{ id: 'o1', team: 'Boise State', text: 'Welcome', visits: {}, promises: [] }];
  app.setSession({ team: 'Boise State', username: 'Coach', accessLevel: 'coach' });
  app.UI.teamOffersTeam = 'Boise State';
  for (const html of [app.renderMyOffers(), app.renderTeamOffers(), app.renderCommitsForTeam('Boise State', 'Commits')]) {
    assert.match(html, /rb-mobile-only">J\. Able/);
    for (const tag of ['span', 'div', 'strong', 'details', 'summary']) {
      const tokens = html.match(new RegExp('<\\/?' + tag + '(?:\\s[^>]*|)>', 'g')) || [];
      let depth = 0;
      for (const token of tokens) {
        depth += token.startsWith('</') ? -1 : 1;
        assert.ok(depth >= 0, tag + ' closes before opening');
      }
      assert.equal(depth, 0, tag + ' must stay balanced');
    }
  }
  const rescind = app.renderConditionalRescinds();
  for (const prefix of ['rb-cond', 'rb-mass']) {
    for (const field of ['stars', 'scholarship', 'overall-mode', 'overall-value']) {
      assert.ok(rescind.includes('id="' + prefix + '-' + field + '"'));
    }
  }
});


test('switching tabs preserves the horizontal navigation scroll after replacing the page', () => {
  const { app, elements } = harness();
  app.setReady();
  app.DB.unmatched = [];
  let markup = '';
  Object.defineProperty(elements['rb-app'], 'innerHTML', {
    get(){ return markup; },
    set(html){
      markup = html;
      elements['rb-main-nav'] = { scrollLeft: 0 };
    }
  });
  elements['rb-main-nav'] = { scrollLeft: 137 };
  app.navigateTo('myoffers');
  assert.equal(elements['rb-main-nav'].scrollLeft, 137);
  assert.match(markup, /data-nav="myoffers" aria-current="page"/);
  elements['rb-main-nav'].scrollLeft = 64;
  app.navigateTo('mycommits');
  assert.equal(elements['rb-main-nav'].scrollLeft, 64);
  app.render();
  assert.equal(elements['rb-main-nav'].scrollLeft, 64);
});

test('navigation keeps desktop labels and supplies compact mobile labels', () => {
  const { app } = harness();
  const html = app.renderNav();
  assert.match(html, /rb-desktop-only">My Offers<\/span><span class="rb-mobile-only">Offers/);
  assert.match(html, /rb-desktop-only">My Commits<\/span><span class="rb-mobile-only">Commits/);
  assert.match(html, /rb-desktop-only">Prospect Board<\/span><span class="rb-mobile-only">Board/);
  assert.match(html, />Teams<\/button>/);
});


test('transfer board opens directly in source order with metadata and no values or tiers', () => {
  const { app } = harness();
  app.DB.recruitingStage = 'transfer';
  app.DB.prospects.r1 = { ...app.DB.prospects.r1, transferFrom: 'UAB', grade: 'RS JR', yearsLeft: 2, brokenPromise: 'Start every game', prompt: 'Explain your plan.', sourceOrder: 0, values: {coach: 0.9} };
  app.DB.prospects.r2 = { ...app.DB.prospects.r2, transferFrom: 'Baylor', sourceOrder: 1 };
  app.DB.prospects.r3 = { ...app.DB.prospects.r3, transferFrom: 'Missouri', sourceOrder: 2 };
  const html = app.renderFeed();
  assert.deepEqual(prospectIDs(html), ['r1','r2','r3']);
  assert.doesNotMatch(html, /data-open-thread=/);
  assert.match(html, /Previous team:<\/span> <strong>UAB/);
  assert.match(html, /RS JR · 2 years left/);
  assert.match(html, /Start every game/);
  app.UI.prospectId = 'r1';
  const detail = app.renderProspectDetail();
  assert.match(detail, /Explain your plan\./);
  assert.doesNotMatch(detail, /rb-values-grid|rb-star/);
});

test('transfer roster metadata survives release and oversized pitches never enter offers', () => {
  const { app } = harness();
  app.DB.recruitingStage = 'transfer';
  const p = app.prospectFromRosterRow({rank: 9, name: 'John Smith', transferFrom: 'UAB', grade: 'SR', yearsLeft: 1, brokenPromise: 'Stay', prompt: 'Tell me why', sourceOrder: 3}, 'r9');
  assert.equal(p.transferFrom, 'UAB');
  assert.equal(p.grade, 'SR');
  assert.equal(p.yearsLeft, 1);
  assert.equal(p.prompt, 'Tell me why');
  assert.equal(p.stars, null);
  app.DB.prospects.r9 = p;
  app.DB.offersLocked = false;
  const result = app.addOfferDirect('r9', 'Michigan State', 'Coach', 'word '.repeat(801), [], {});
  assert.equal(result.ok, false);
  assert.match(result.error, /801 words/);
  assert.equal(app.DB.offersByProspect.r9, undefined);
});


test('transfer overrides cannot leak from a previous season with reused IDs', () => {
  const { app } = harness();
  app.DB.recruitingStage = 'transfer';
  app.DB.prospects.r1.commitTeam = 'Michigan State';
  app.DB.manualCommitOverrides = {r1:{team:'Michigan State'}};
  app.applyManualCommitOverrides();
  assert.equal(app.DB.prospects.r1.commitTeam, undefined);
  assert.equal(app.DB.manualCommitOverrides.r1, undefined);
  app.DB.manualCommitOverrides.r1 = {team:'Michigan State',name:'Jordan Able',stage:'transfer'};
  app.applyManualCommitOverrides();
  assert.equal(app.DB.prospects.r1.commitTeam,'Michigan State');
  app.clearRecruitingBoard();
  assert.equal(Object.keys(app.DB.manualCommitOverrides).length,0);
});

test('transfer search excludes eligibility while retaining grade filters', () => {
  const { app } = harness();
  app.DB.recruitingStage = 'transfer';
  Object.assign(app.DB.prospects.r1,{grade:'RS JR',yearsLeft:2,transferFrom:'South Carolina'});
  const html=app.renderFeed();
  assert.match(html,/data-transfer-filter-mode="grade"/);
  assert.match(html,/id="rb-transfer-slider"/);
  assert.doesNotMatch(html,/>#1<|placeholder="[^"]*rank/);
  app.UI.prospectId='r1';
  assert.doesNotMatch(app.renderProspectDetail(),/>#1 /);
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('rs jr')),[]);
  assert.deepEqual(prospectIDs(app.renderBoardSearchResults('2 years left')),[]);
  assert.equal(app.findProspectFromSheetRow(['1','Wrong Name'],0,1),null);
  assert.equal(app.findProspectFromSheetRow(['999','Jordan Able'],0,1).id,'r1');
  assert.match(app.transferCardStyle({transferFrom:'South Carolina',commitTeam:'Michigan State'}),/linear-gradient/);
});


test('transfer settings select players by name and apply/clear the selected commitment', async () => {
  const {app,elements} = harness();
  app.DB.recruitingStage = 'transfer';
  app.setSession({team:'Michigan State',accessLevel:'commissioner'});
  app.DB.prospects.r2.transferFrom = 'South Carolina';
  app.UI.commitOverrideRank = '2';
  const html = app.renderClassSetup();
  assert.match(html, /<input type="hidden" id="rb-commit-override-rank" value="2"/);
  assert.match(html, /id="rb-commit-player-search" role="combobox"/);
  assert.match(html, /id="rb-commit-player-options" role="listbox"/);
  elements['rb-commit-override-rank'] = {...element(),value:'2'};
  elements['rb-commit-override-team'] = {...element(),value:'Michigan State'};
  app.requestManualCommitOverride();
  assert.equal(app.UI.pendingCommitOverride.name,'Morgan Baker');
  await app.applyManualCommitOverride();
  assert.equal(app.DB.prospects.r2.commitTeam,'Michigan State');
  assert.equal(app.DB.manualCommitOverrides.r2.name,'Morgan Baker');
  assert.equal(app.UI.commitOverrideRank,'');
  assert.equal(app.UI.commitOverrideTeam,'');
  app.requestClearCommit();
  assert.equal(app.UI.pendingClearCommit.name,'Morgan Baker');
  await app.clearManualCommitOverride();
  assert.equal(app.DB.prospects.r2.commitTeam,'');
  assert.equal(app.DB.manualCommitOverrides.r2,undefined);
  elements['rb-commit-override-rank'].value='';
  app.requestClearCommit();
  assert.match(app.UI.commitOverrideError,/Select the player/);
});


test('transfer sliders use fixed stops and only one eligibility filter at a time', () => {
  const {app} = harness();
  app.setTransferFilter('years',4);
  assert.equal(app.UI.transferYears,'4');
  assert.equal(app.UI.transferGrade,'');
  assert.match(app.renderTransferFilters(),/type="range" min="1" max="4"/);
  app.setTransferFilter('grade',null);
  assert.equal(app.UI.transferYears,'');
  const html = app.renderTransferFilters();
  assert.equal((html.match(/type="range"/g)||[]).length,1);
  for(const grade of ['FR','RS FR','SO','RS SO','JR','RS JR','SR','RS SR']) assert.ok(html.includes('>'+grade+'</span>'));
  assert.match(html,/type="range" min="0" max="7"/);
  for (const [index, grade] of ['FR','RS FR','SO','RS SO','JR','RS JR','SR','RS SR'].entries()) {
    app.setTransferFilter('grade',index);
    assert.equal(app.UI.transferGrade,grade);
  }
  app.setTransferFilter('grade',5);
  assert.equal(app.UI.transferGrade,'RS JR');
  assert.equal(app.UI.transferYears,'');
  app.setTransferFilter('years',null);
  assert.equal(app.UI.transferGrade,'');
  assert.equal(app.UI.transferYears,'');
});


test('settings drafts make no writes and leaving can cancel or discard all changes', async () => {
  const {app,context} = harness();
  app.setSession({team:'Michigan State',accessLevel:'commissioner'});
  app.UI.view='setup';
  const original=app.DB.offersLocked;
  app.beginSettingsDraft();
  app.DB.offersLocked=!original;
  let writes=0;
  context.window.localStorage.setItem=()=>{writes++;};
  context.window.location.protocol='https:';
  context.fetch=()=>{throw Error('No requests allowed before Save');};
  await app.saveDBNow();
  await app.updateCommitsFromSheet();
  await app.runBackupNow();
  assert.equal(writes,0);
  assert.equal(app.hasSettingsChanges(),true);
  context.window.confirm=()=>false;
  assert.equal(app.canLeaveSettings('feed'),false);
  assert.equal(app.DB.offersLocked,!original);
  context.window.confirm=()=>true;
  app.UI.commitOverrideRank='1'; app.UI.commitOverrideTeam='Michigan State';
  assert.equal(app.canLeaveSettings('feed'),true);
  assert.equal(app.DB.offersLocked,original);
  assert.equal(app.UI.commitOverrideRank,'');
  assert.equal(app.UI.commitOverrideTeam,'');
  assert.equal(writes,0);
});

test('Save settings is the write boundary and keeps drafts after a server failure', async () => {
  const {app,context} = harness();
  app.setSession({team:'Michigan State',accessLevel:'commissioner'});
  app.UI.view='setup';
  app.setReady();
  app.beginSettingsDraft();
  const live=JSON.parse(JSON.stringify(app.leagueStatePayload()));
  app.DB.offersLocked=true;app.DB.currentWeek=12;
  context.window.location.protocol='https:';
  let puts=0;
  context.fetch=async(url,options={})=>{
    if(options.method==='PUT') { puts++; return {ok:false,json:async()=>({error:'Test save failed'})}; }
    return {ok:true,json:async()=>({state:live})};
  };
  await app.saveSettingsChanges();
  assert.equal(puts,1);
  assert.equal(app.hasSettingsChanges(),true);
  assert.match(app.UI.settingsError,/Test save failed/);
  context.fetch=async(url,options={})=>{
    if(options.method==='PUT') { puts++; return {ok:true,json:async()=>({state:JSON.parse(options.body).state})}; }
    return {ok:true,json:async()=>({state:live})};
  };
  await app.saveSettingsChanges();
  assert.equal(puts,2);
  assert.equal(app.hasSettingsChanges(),false);
  assert.equal(app.DB.offersLocked,true);
});

test('settings merge preserves unrelated live changes and rejects conflicting edits', () => {
  const {app}=harness();
  const base={offersLocked:false,prospects:{r1:{commitTeam:''},r2:{commitTeam:''}}};
  const draft={offersLocked:true,prospects:{r1:{commitTeam:''},r2:{commitTeam:''}}};
  const live={offersLocked:false,prospects:{r1:{commitTeam:'UAB'},r2:{commitTeam:''}}};
  const result=app.mergeSettingsValue(base,draft,live);
  assert.equal(result.offersLocked,true);
  assert.equal(result.prospects.r1.commitTeam,'UAB');
  draft.prospects.r1.commitTeam='Michigan State';
  assert.throws(()=>app.mergeSettingsValue(base,draft,live),/league changed/);
});

for (const stage of ['transfer','cpr']) test(stage + ' position counts follow slider changes and restore on Show all', () => {
  const {app, context, elements, results, getCards} = harness();
  app.DB.recruitingStage = stage;
  Object.assign(app.DB.prospects.r1, {grade:'JR', yearsLeft:2});
  Object.assign(app.DB.prospects.r2, {grade:'RS SO', yearsLeft:3});
  const key = 'board:wave1';
  const chips = ['QB','WR'].map(pos => {
    const chip = element({'data-position-filter':key, 'data-position-bucket':pos});
    chip.count = {};
    chip.querySelector = () => chip.count;
    return chip;
  });
  results.innerHTML = app.renderThreadProspectList(app.DB.threads[0]);
  assert.match(results.innerHTML, /id="rb-transfer-slider"/);
  const original = context.document.querySelectorAll;
  context.document.querySelectorAll = selector => selector === '[data-position-filter]' ? chips : original(selector);
  elements['rb-board-result-count'] = element();
  elements['rb-transfer-filter-controls'] = element();
  elements['rb-transfer-slider'] = element();
  elements['rb-transfer-filter-reset'] = element();
  app.bindEvents();
  const counts = () => chips.map(chip => chip.count.textContent);
  assert.deepEqual(counts(), ['1','1']);
  assert.equal(elements['rb-board-result-count'].textContent, '2 players');
  app.setTransferFilter('grade',null);
  elements['rb-transfer-slider'].value = '4';
  elements['rb-transfer-slider'].oninput();
  assert.deepEqual(counts(), ['1','0']);
  assert.equal(elements['rb-board-result-count'].textContent, '1 player');
  elements['rb-transfer-slider'].value = '3';
  elements['rb-transfer-slider'].oninput();
  assert.deepEqual(counts(), ['0','1']);
  assert.equal(getCards()[0].style.display,'none');
  app.setTransferFilter('years',null);
  elements['rb-transfer-slider'].value = '4';
  elements['rb-transfer-slider'].oninput();
  assert.deepEqual(counts(), ['0','0']);
  assert.equal(elements['rb-board-result-count'].textContent, '0 players');
  elements['rb-transfer-filter-reset'].onclick();
  assert.deepEqual(counts(), ['1','1']);
  assert.equal(elements['rb-board-result-count'].textContent, '2 players');
});

 test('two distinct commissioners must approve resets and stage switches; coaches cannot', async () => {
  const {app,context} = harness();
  app.DB.fullRoster=[{name:'Current recruit',season:2064}];
  context.fetch=async url=>{assert.equal(url,'/api/admin/archive-cycle');return {ok:true,json:async()=>({ok:true,season:2064,stage:'hs'})};};
  app.setRecruitingStage('transfer');
  assert.ok(!app.UI.confirmReset);
  app.setSession({accessLevel:'commissioner',discordId:'test'});
  app.beginSettingsDraft();
  app.setRecruitingStage('transfer');
  assert.equal(app.UI.confirmReset,'stage:transfer');
  await app.approveDangerReset();
  assert.equal(app.DB.recruitingStage,'hs');
  await app.approveDangerReset();
  assert.equal(app.DB.recruitingStage,'hs');
  app.setSession({accessLevel:'commissioner',discordId:'second'});
  await app.approveDangerReset();
  assert.equal(app.DB.recruitingStage,'transfer');
  assert.equal(Object.keys(app.DB.prospects).length,0);
  assert.equal(app.hasSettingsChanges(),true);
  app.DB.offersByProspect = {r1:[{team:'Test'}]};
  app.requestReset('offers');
  await app.approveDangerReset();
  assert.equal(Object.keys(app.DB.offersByProspect).length,1);
  app.setSession({accessLevel:'commissioner',discordId:'test'});
  await app.approveDangerReset();
  assert.equal(Object.keys(app.DB.offersByProspect).length,0);
});

test('commissioners can click outside an approved stage change without losing the approval or executing it',async()=>{
 const {app,elements}=harness();
 app.setReady();
 app.setSession({accessLevel:'commissioner',discordId:'first',username:'First'});
 app.beginSettingsDraft();app.setRecruitingStage('transfer');
 assert.match(elements['rb-app'].innerHTML,/id="rb-reset-overlay" data-dismiss-reset="0"/);
 await app.approveDangerReset();
 assert.match(elements['rb-app'].innerHTML,/id="rb-reset-overlay" data-dismiss-reset="1"/);
 assert.match(elements['rb-app'].innerHTML,/id="rb-cancel-reset">Close<\/button>/);
 const before=JSON.stringify(app.DB);
 const overlay=elements['rb-reset-overlay']=element({'data-dismiss-reset':'1'});
 app.bindEvents();
 overlay.onclick({target:{}});assert.equal(app.UI.confirmReset,'stage:transfer','Clicks inside the dialog must not dismiss it');
 app.UI.archiveSaving=true;overlay.onclick({target:overlay});assert.equal(app.UI.confirmReset,'stage:transfer');app.UI.archiveSaving=false;
 overlay.onclick({target:overlay});
 assert.equal(app.UI.confirmReset,null);assert.equal(JSON.stringify(app.DB),before);
 assert.equal(app.hasSettingsChanges(),true);assert.equal(app.DB.recruitingStage,'hs');
 app.setRecruitingStage('transfer');
 assert.match(elements['rb-app'].innerHTML,/Commissioner approvals: 1\/2/);
 assert.match(elements['rb-app'].innerHTML,/id="rb-confirm-reset" disabled>Approved/);
});

for(const stage of ['hs','transfer','cpr'])for(const kind of ['class','offers'])test('testing '+kind+' reset in '+stage+' keeps its stage, closes without discarding approval and executes without an archive',async()=>{
 const {app,context,elements}=harness();app.setReady();app.UI.view='setup';
 vm.runInContext(fs.readFileSync(path.join(rootDir,'default-class-2062.js'),'utf8'),context);
 app.DB.recruitingStage=stage;
 app.setSession({accessLevel:'commissioner',discordId:'first'});
 app.DB.fullRoster=[{name:'Test recruit',rank:1}];
 app.DB.offersByProspect={r1:[{id:'test-offer',team:'Boise State',text:'Scholarship'}]};
 const original=JSON.stringify(app.leagueStatePayload());
 let requests=0;context.fetch=async()=>{requests++;throw Error('Testing resets must not request an archive.');};
 app.beginSettingsDraft();app.requestReset(kind);
 assert.match(elements['rb-app'].innerHTML,/id="rb-cancel-reset">Close<\/button>/);
 assert.doesNotMatch(elements['rb-app'].innerHTML,/rb-reset-archive-season|The current cycle must be archived/);
 await app.approveDangerReset();await app.approveDangerReset();
 assert.equal(Object.keys(app.DB.dangerApprovals[kind].approvals).length,1);
 assert.equal(app.DB.offersByProspect.r1.length,1,'One commissioner cannot execute the reset');
 assert.match(elements['rb-app'].innerHTML,/id="rb-reset-overlay" data-dismiss-reset="1"/);
 const beforeClose=JSON.stringify(app.DB);
 elements['rb-cancel-reset']=element();app.bindEvents();elements['rb-cancel-reset'].onclick();
 assert.equal(app.UI.confirmReset,null);assert.equal(JSON.stringify(app.DB),beforeClose);
 app.requestReset(kind);
 assert.match(elements['rb-app'].innerHTML,/Commissioner approvals: 1\/2/);
 app.setSession({accessLevel:'commissioner',discordId:'second'});
 await app.approveDangerReset();
 assert.equal(requests,0);assert.equal(app.UI.confirmReset,null);assert.equal(app.UI.resetError,null);
 assert.equal(Object.keys(app.DB.offersByProspect).length,0);
 assert.equal(Object.keys(app.DB.prospects).length,kind==='class'?0:3);
 assert.equal(app.DB.recruitingStage,stage);
 if(kind==='offers')assert.equal(JSON.stringify(app.DB.fullRoster),JSON.stringify(JSON.parse(original).fullRoster));
 else if(stage==='hs')assert.ok(app.DB.fullRoster.length>1,'High school can reload its bundled class');
 else assert.equal(app.DB.fullRoster.length,0,'Transfers and CPR must stay empty for their next class upload');
 assert.equal(app.hasSettingsChanges(),true);assert.match(app.UI.settingsStatus,/Press Save changes/);
 let saved=null;context.window.location.protocol='https:';
 context.fetch=async(url,options={})=>{
  assert.equal(url,'/api/league/state','Testing resets must not request an archive when saved');
  if(options.method==='PUT')saved=JSON.parse(options.body).state;
  return {ok:true,json:async()=>({ok:true,state:saved || JSON.parse(original)})};
 };
 await app.saveSettingsChanges();
 assert.equal(app.UI.settingsError,null);assert.equal(app.hasSettingsChanges(),false);
 assert.equal(saved.recruitingStage,stage);assert.equal(app.DB.recruitingStage,stage);
 assert.equal(Object.keys(saved.offersByProspect).length,0);
});

test('two saved approvals can retry a failed archive, enter the season in the dialog, then publish the stage change',async()=>{
 const {app,context,elements}=harness();app.setReady();app.UI.view='setup';
 app.setSession({accessLevel:'commissioner',discordId:'first',username:'First'});
 app.DB.updatedAt=15;app.DB.fullRoster=[{name:'Current recruit',rank:1}];
 app.DB.offersByProspect={r1:[{id:'winning',team:'Boise State',text:'Scholarship',promises:[{text:'Start as a junior.'}]}]};
 const approvals={kind:'stage:transfer',requestedAt:Date.now(),approvals:{first:{name:'First',approvedAt:Date.now()-1000},second:{name:'Second',approvedAt:Date.now()-500}}};
 app.DB.dangerApprovals={'stage:transfer':approvals};
 const before=JSON.stringify(app.leagueStatePayload());let live=JSON.parse(before);live.updatedAt=15;
 app.beginSettingsDraft();app.setRecruitingStage('transfer');
 const html=()=>elements['rb-app'].innerHTML;
 assert.match(html(),/Commissioner approvals: 2\/2/);
 assert.match(html(),/id="rb-confirm-reset" >Switch to Transfers/);
 assert.match(html(),/id="rb-reset-archive-season"[^>]*value=""/);
 let archives=0,writes=0;
 context.window.location.protocol='https:';
 context.fetch=async(url,options={})=>{
  if(url==='/api/admin/archive-cycle'){
   archives++;const body=JSON.parse(options.body);assert.equal(body.season,2064);assert.equal(body.expectedUpdatedAt,15);
   assert.equal(JSON.stringify(app.leagueStatePayload()),before,'No class, offer, promise or approval may change before archiving succeeds');
   return archives===1?{ok:false,json:async()=>({ok:false,error:'Archive storage is temporarily unavailable.'})}:{ok:true,json:async()=>({ok:true,season:2064,stage:'hs'})};
  }
  assert.equal(url,'/api/league/state');
  if(options.method==='PUT'){
   writes++;const body=JSON.parse(options.body);assert.equal(archives,2);assert.equal(body.expectedUpdatedAt,15);
   assert.equal(body.state.recruitingStage,'transfer');assert.deepEqual(body.state.prospects,{});assert.deepEqual(body.state.offersByProspect,{});
   live={...body.state,updatedAt:16};
  }
  return {ok:true,json:async()=>({ok:true,state:live})};
 };
 await app.approveDangerReset();
 assert.equal(archives,0);assert.equal(JSON.stringify(app.leagueStatePayload()),before);
 assert.match(html(),/role="alert"[^>]*>Enter the recruiting season before archiving/);
 assert.match(html(),/id="rb-confirm-reset" >Switch to Transfers/);
 elements['rb-reset-archive-season']=element();elements['rb-archive-season']=element();app.bindEvents();
 elements['rb-reset-archive-season'].value='2064';elements['rb-reset-archive-season'].oninput();
 assert.equal(elements['rb-archive-season'].value,'2064');assert.equal(app.archiveSeasonValue(),'2064');
 await app.approveDangerReset();
 assert.equal(archives,1);assert.equal(JSON.stringify(app.leagueStatePayload()),before);
 assert.match(html(),/role="alert"[^>]*>Archive storage is temporarily unavailable/);
 assert.match(html(),/id="rb-confirm-reset" >Switch to Transfers/);
 assert.equal(app.UI.resetBusy,false);
 // Either original approver can retry; neither approval needs to be replaced.
 app.setSession({accessLevel:'commissioner',discordId:'second',username:'Second'});
 await app.approveDangerReset();
 assert.equal(archives,2);assert.equal(writes,0);assert.equal(app.DB.recruitingStage,'transfer');
 assert.equal(app.UI.confirmReset,null);assert.equal(app.DB.dangerApprovals['stage:transfer'],undefined);
 assert.equal(app.hasSettingsChanges(),true);assert.match(app.UI.settingsStatus,/Press Save changes/);
 await app.saveSettingsChanges();
 assert.equal(writes,1);assert.equal(app.DB.updatedAt,16);assert.equal(app.hasSettingsChanges(),false);
 assert.equal(app.UI.settingsStatus,'Settings changes saved.');
});

test('stage execution cannot be duplicated or dismissed while its archive is in flight',async()=>{
 const {app,context,elements}=harness();app.setReady();app.UI.view='setup';
 app.setSession({accessLevel:'commissioner',discordId:'second'});
 app.DB.fullRoster=[{name:'Current recruit',season:2064}];
 app.DB.dangerApprovals={'stage:transfer':{requestedAt:Date.now(),approvals:{first:{name:'First'},second:{name:'Second'}}}};
 app.beginSettingsDraft();app.setRecruitingStage('transfer');
 let finish,calls=0;context.fetch=async()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
 const work=app.approveDangerReset();assert.equal(calls,1);assert.equal(app.UI.resetBusy,true);
 assert.match(elements['rb-app'].innerHTML,/id="rb-confirm-reset" disabled>Preparing change/);
 assert.match(elements['rb-app'].innerHTML,/id="rb-cancel-reset" disabled>Close/);
 await app.approveDangerReset();assert.equal(calls,1);
 elements['rb-cancel-reset']=element();elements['rb-reset-overlay']=element({'data-dismiss-reset':'1'});app.bindEvents();
 elements['rb-cancel-reset'].onclick();elements['rb-reset-overlay'].onclick({target:elements['rb-reset-overlay']});
 assert.equal(app.UI.confirmReset,'stage:transfer');assert.equal(app.DB.recruitingStage,'hs');
 finish({ok:true,json:async()=>({ok:true,season:2064,stage:'hs'})});await work;
 assert.equal(app.DB.recruitingStage,'transfer');assert.equal(app.UI.resetBusy,false);assert.equal(app.UI.confirmReset,null);
});

test('only high school settings expose commit sheets; all stages retain manual overrides', () => {
  for (const stage of ['hs','transfer','cpr']) {
    const {app} = harness();
    app.setSession({accessLevel:'commissioner'});
    app.DB.recruitingStage = stage;
    app.DB.commitSheetUrl = '';
    const html = app.renderClassSetup();
    assert.equal(html.includes('id="rb-commit-sheet-url"'),stage === 'hs');
    assert.ok(html.includes('id="rb-apply-commit-override"'));
    assert.equal(html.includes('id="rb-update-commits"'),stage === 'hs');
    assert.ok(!html.includes('or published CSV URL'));
  }
});

test('stage controls and public offer filtering match each recruiting stage', () => {
  for (const stage of ['hs','transfer','cpr']) {
    const {app} = harness();
    app.DB.recruitingStage = stage;
    const fields = app.renderRescindFilterFields('test',true);
    assert.equal(fields.includes('test-stars'),stage === 'hs');
    assert.equal(fields.includes('test-rank-value'),false);
    assert.equal(app.renderVisitLedger() === '',stage !== 'hs');
    app.DB.offersByProspect = {
      r1:[{team:'Michigan State',text:'Scholarship'}],
      r2:[{team:'Michigan State',text:'Scholarship',rescinded:true},{team:'Alabama',text:'Scholarship'}]
    };
    app.UI.boardOfferFilter = 'offered';
    const visible=()=>Array.from(app.visibleBoardProspectIds(app.DB.threads[0]));
    assert.deepEqual(visible(),['r1','r2'],stage);
    app.UI.boardOfferFilter='unoffered';
    assert.deepEqual(visible(),[],stage);
    app.UI.boardOfferFilter='offered';
    app.DB.offersByProspect.r2[1].rescinded=true;
    if(stage==='transfer')app.DB.offersByProspect.r2.push({team:'UCLA',text:'Walk-On'});
    assert.deepEqual(visible(),['r1'],stage);
    app.UI.boardOfferFilter = 'unoffered';
    assert.deepEqual(visible(),['r2'],stage);
    app.UI.boardCommitFilter = 'committed';
    assert.deepEqual(visible(),[],stage);
    app.UI.boardOfferFilter='offered';
    assert.deepEqual(visible(),['r1'],stage);
  }
});

test('public transfer offer counts exclude headers and update with pitch text', () => {
  const {app} = harness();
  app.DB.recruitingStage = 'transfer';
  const prospect = {name:'Bob Jones'};
  const offer = {team:'Michigan State',text:'Michigan State offers Bob Jones\nScholarship\nHello Bob'};
  for (const opts of [{collapsed:true},{expanded:true},{hideHeader:true}]) {
    assert.match(app.renderOfferBlock(offer,{...opts,prospect}),/2 \/ 800 words/);
  }
  offer.text += ' welcome';
  assert.match(app.renderOfferBlock(offer,{prospect}),/3 \/ 800 words/);
  offer.rescinded = true;
  assert.doesNotMatch(app.renderOfferBlock(offer,{prospect}),/800 words/);
  offer.rescinded = false;
  app.DB.recruitingStage = 'hs';
  assert.doesNotMatch(app.renderOfferBlock(offer,{prospect}),/800 words/);
});

test('transfer pages omit visits and offer-type and competing-scholarship filters while HS keeps them',()=>{
 const {app}=harness();app.UI.prospectId='r2';
 app.DB.prospects.r2.rank=501;
 app.DB.offersByProspect.r2=[{id:'mine',team:'Michigan State',text:'Scholarship\nPitch',visits:{coach:true,campus:true,campusLabel:'Week 4'}},{id:'other',team:'UCLA',text:'Scholarship'}];
 app.DB.recruitingStage='hs';
 assert.match(app.renderProspectDetail(),/aria-label="Visit summary"/);
 assert.match(app.renderMyOffers(),/id="rb-other-scholarship-filter"/);
 assert.match(app.renderMyOffers(),/Other scholarships: UCLA/);
 assert.match(app.renderOwnTypeFilter('commits'),/data-own-type="walkon"/);
 app.DB.recruitingStage='transfer';
 assert.doesNotMatch(app.renderProspectDetail(),/aria-label="Visit summary"/);
 assert.doesNotMatch(app.renderMyOffers(),/rb-own-type-filter|rb-other-scholarship-filter|Other scholarships:|Scholarships:|walk-on ·/);
 app.DB.prospects.r2.commitTeam='Michigan State';
 assert.doesNotMatch(app.renderCommitsForTeam('Michigan State','My Commits'),/rb-own-type-filter|rb-other-scholarship-filter/);
 app.UI.teamOffersTeam='Michigan State';
 assert.doesNotMatch(app.renderTeamOffers(),/rb-own-type-filter/);
});

test('hidden transfer offer filters cannot hide players using selections left over from high school',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='transfer';
 app.UI.ownTypeFilters={offers:'walkon',commits:'walkon',teamoffers:'walkon'};app.UI.otherScholarshipFilter='with';
 const card=element({'data-search':'transfer recruit','data-position-bucket':'QB','data-own-offer-type':'scholarship','data-other-scholarships':'false'});
 const original=context.document.querySelectorAll;
 context.document.querySelectorAll=selector=>selector==='[data-my-offer-card]' || selector==='[data-my-commit-card]'?[card]:original(selector);
 elements['rb-my-offer-search']=element();elements['rb-my-commit-search']=element();app.bindEvents();
 for(const id of ['rb-my-offer-search','rb-my-commit-search']){
  elements[id].value='transfer';elements[id].oninput();assert.equal(card.style.display,'');
  elements[id].value='unmatched';elements[id].oninput();assert.equal(card.style.display,'none');
 }
});

test('Settings and Mod Log keep the shared title and subtitle rows', () => {
  const {app,elements} = harness();
  app.setReady();
  app.setSession({team:'Michigan State',accessLevel:'commissioner',discordId:'admin'});
  app.UI.view = 'setup';
  for (const [stage,label] of [['hs','High School'],['transfer','Transfer'],['cpr','CPR']]) {
    app.DB.recruitingStage = stage;
    assert.ok(app.renderClassSetup().includes('<h1>Settings</h1><div class="rb-page-subtitle">'+label+' recruiting</div>'));
  }
  app.UI.view = 'modlog';
  app.UI.modLogLoaded = true;
  app.render();
  const html = elements['rb-app'].innerHTML;
  assert.match(html, /<h1>Mod Log<\/h1><div class="rb-page-subtitle">[^<]+<\/div>/);
  assert.match(html, /id="rb-refresh-mod-log"/);
});

test('mod log keeps the newest filter selection and includes it when loading older actions', async () => {
  const {app,context,elements}=harness();
  app.setReady();
  app.setSession({team:'Michigan State',accessLevel:'moderator',discordId:'mod'});
  app.UI.view='modlog';
  app.UI.modLogLoaded=true;
  const calls=[];
  context.URLSearchParams=URLSearchParams;
  context.fetch=url=>new Promise(resolve=>calls.push({url,respond:data=>resolve(Response.json({ok:true,...data}))}));
  const moderator=elements['rb-mod-moderator']=element(), action=elements['rb-mod-action']=element();
  elements['rb-mod-clear']=element();
  elements['rb-more-mod-log']=element();
  app.bindEvents();
  moderator.value='123';
  const first=moderator.onchange();
  action.value='Opened offers';
  const second=action.onchange();
  const entry={id:17,at:1700000000000,actor:{id:'123',name:'A & B'},action:action.value,details:['<league>'],status:'completed'};
  calls[1].respond({entries:[entry],next:17,filters:{moderators:[entry.actor],actions:[entry.action]}});
  await second;
  calls[0].respond({entries:[],next:null});
  await first;
  const html=elements['rb-app'].innerHTML;
  assert.match(html,/value="123" selected>A &amp; B/);
  assert.match(html,/value="Opened offers" selected/);
  assert.match(html,/&lt;league&gt;/);
  const more=elements['rb-more-mod-log'].onclick();
  const params=new URL(calls[2].url,'https://example.test').searchParams;
  assert.deepEqual(Object.fromEntries(params),{moderator:'123',action:'Opened offers',before:'17'});
  calls[2].respond({entries:[{...entry,id:7}],next:null});
  await more;
  assert.equal(app.UI.modLogEntries.length,2);
  const clear=elements['rb-mod-clear'].onclick();
  assert.equal(calls[3].url,'/api/admin/mod-log');
  calls[3].respond({entries:[],next:null});
  await clear;
  assert.equal(app.UI.modLogAction,'');
  assert.equal(app.UI.modLogModerator,'');
});

test('direct Settings visits check backup status and a failed check allows retry', async () => {
  const {app,context,elements}=harness();
  app.setSession({team:'Michigan State',accessLevel:'moderator',discordId:'mod'});
  app.UI.view='setup';
  context.window.location.protocol='https:';
  context.AbortSignal=AbortSignal;
  const card=elements['rb-settings-backup']=element();
  elements['rb-refresh-backup']=element();
  context.fetch=async()=>Response.json({error:'Unavailable'},{status:503});
  const html=app.renderClassSetup();
  assert.match(html,/Checking/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(card.innerHTML,/Could not check backup status/);
  assert.doesNotMatch(card.innerHTML,/Checking/);
  context.fetch=async()=>Response.json({ok:true,backup:{configured:true,ok:true}});
  await elements['rb-refresh-backup'].onclick();
  assert.match(card.innerHTML,/Ready/);
  assert.doesNotMatch(card.innerHTML,/role="alert"/);
});

test('settings save enables for drafts and discard restores the saved settings', () => {
  const {app,elements} = harness();
  app.setSession({accessLevel:'commissioner'});
  app.UI.view = 'setup';
  let html = app.renderClassSetup();
  assert.match(html,/id="rb-save-settings" disabled/);
  assert.match(html,/id="rb-discard-settings" hidden/);
  const original = app.DB.offersLocked;
  app.DB.offersLocked = !original;
  html = app.renderClassSetup();
  assert.doesNotMatch(html,/id="rb-save-settings" disabled/);
  assert.doesNotMatch(html,/id="rb-discard-settings" hidden/);
  elements['rb-discard-settings'] = element();
  app.bindEvents();
  elements['rb-discard-settings'].onclick();
  assert.equal(app.DB.offersLocked,original);
  assert.match(app.renderClassSetup(),/id="rb-save-settings" disabled/);
});

test('pending commitments list all unsaved players and reflect subsequent corrections', () => {
  const {app} = harness();
  app.setSession({accessLevel:'commissioner'});
  app.beginSettingsDraft();
  app.DB.prospects.r1.commitTeam = 'Army';
  app.DB.prospects.r2.commitTeam = 'Alabama';
  assert.deepEqual(Array.from(app.pendingCommitChanges()),['Jordan Able will commit to Army.','Morgan Baker will commit to Alabama.']);
  app.DB.prospects.r1.commitTeam = '';
  assert.deepEqual(Array.from(app.pendingCommitChanges()),['Commitment will be cleared for Jordan Able.','Morgan Baker will commit to Alabama.']);
  app.restoreSettingsDraft();
  assert.equal(app.pendingCommitChanges().length,0);
});

test('new class resets offer window and schedule edits stay in settings draft', () => {
  const {app} = harness();
  for (const stage of ['hs','transfer','cpr']) {
    app.DB.recruitingStage = stage;
    app.DB.offersLocked = false;
    app.DB.offerSchedule = {opensAt:'2020-01-01T00:00:00Z'};
    app.clearRecruitingBoard();
    assert.equal(app.offersLocked(),true);
    assert.equal(app.DB.offerSchedule,null);
  }
  app.setSession({accessLevel:'commissioner'});
  app.beginSettingsDraft();
  app.DB.offerSchedule={timezone:'America/Chicago',opensAt:'2026-12-01T16:00:00Z'};
  assert.equal(app.hasSettingsChanges(),true);
  app.restoreSettingsDraft();
  assert.equal(app.DB.offerSchedule,null);
});

test('manual commit picker filters names and selects with Enter', () => {
  const {app,elements} = harness();
  const search=elements['rb-commit-player-search']=element();
  search.removeAttribute=()=>{};
  const options=elements['rb-commit-player-options']=element();
  options.querySelectorAll=()=>[];
  const rank=elements['rb-commit-override-rank']=element();
  app.bindEvents();
  search.value='morgan';
  search.oninput();
  assert.match(options.innerHTML,/Morgan Baker/);
  assert.ok(!options.innerHTML.includes('Jordan Able'));
  assert.equal(rank.value,'');
  search.onkeydown({key:'Enter',preventDefault(){}});
  assert.equal(search.value,'Morgan Baker');
  assert.equal(rank.value,String(app.DB.prospects.r2.rank));
  assert.equal(options.hidden,true);
  search.value='no such player';
  search.oninput();
  assert.match(options.innerHTML,/No matching players/);
  assert.equal(rank.value,'');
});

test('manual commit team picker filters beneath its input and selects with Enter', () => {
  const {app,elements} = harness();
  const search=elements['rb-commit-override-team']=element();
  search.removeAttribute=()=>{};
  const options=elements['rb-commit-team-options']=element();
  options.querySelectorAll=()=>[];
  app.bindEvents();
  search.value='michigan state';
  search.oninput();
  assert.match(options.innerHTML,/Michigan State/);
  assert.ok(!options.innerHTML.includes('Alabama'));
  search.onkeydown({key:'Enter',preventDefault(){}});
  assert.equal(search.value,'Michigan State');
  assert.equal(app.UI.commitOverrideTeam,'Michigan State');
  assert.equal(options.hidden,true);
});

test('scheduled close uses Eastern end-of-day with manual opening', () => {
  const {app,elements} = harness();
  app.setSession({accessLevel:'commissioner'});
  const html = app.renderClassSetup();
  assert.ok(!html.includes('datetime-local'));
  assert.ok(!html.includes('id="rb-schedule-zone"'));
  for (const key of ['closesAt']) for (const part of ['month','day','year','clear']) elements['rb-schedule-' + key + '-' + part] = element();
  elements['rb-schedule-error'] = element();
  app.bindEvents();
  assert.ok(!html.includes('type="date"'));
  for (const key of ['closesAt']) {
    elements['rb-schedule-' + key + '-month'].value = '09';
    elements['rb-schedule-' + key + '-day'].value = '20';
    elements['rb-schedule-' + key + '-year'].value = '2026';
  }
  elements['rb-schedule-closesAt-month'].onchange();
  assert.ok(!html.includes('Scheduled open'));
  assert.equal(app.DB.offerSchedule.opensAt,undefined);
  assert.equal(app.DB.offerSchedule.closesAt,'2026-09-21T03:59:59.000Z');
  assert.equal(app.DB.offerSchedule.timezone,'America/New_York');
});

test('manual opening preserves a future close and clears an expired close', () => {
  const {app} = harness();
  app.DB.offerSchedule={opensAt:'2020-01-01T00:00:00Z',closesAt:'2099-09-21T03:59:59Z'};
  app.setOffersLocked(false);
  assert.equal(app.offersLocked(),false);
  assert.equal(app.DB.offerSchedule.closesAt,'2099-09-21T03:59:59Z');
  assert.equal(app.DB.offerSchedule.opensAt,undefined);
  app.DB.offerSchedule.closesAt='2020-01-01T00:00:00Z';
  app.setOffersLocked(false);
  assert.equal(app.DB.offerSchedule,null);
  assert.equal(app.offersLocked(),false);
});

test('My Offers expands directly to full pitches without a second disclosure or scroll box', () => {
  const {app} = harness();
  app.DB.offersByProspect = {r1:[{id:'offer1',team:'Michigan State',text:'Full pitch for Jordan Able',visits:{}}]};
  for (const committed of [true,false]) {
    app.DB.prospects.r1.commitTeam = committed ? 'Michigan State' : '';
    const html = app.renderMyOffers();
    assert.ok(html.includes('Full pitch for Jordan Able'));
    assert.ok(!html.includes('data-offer-details="1"'));
    assert.ok(!html.includes('max-height:140px;overflow:auto;'));
  }
});

test('CPR CSV creates qualifying player threads and validates below-threshold additions', () => {
  const {app} = harness();
  app.DB.recruitingStage='cpr';
  app.clearRecruitingBoard();
  const csv='Name,Pos,Team,Ovr,Pot\nHigh Safety,S,FA,40,60\nPitch Safety,S,FA,40,70\nLow Safety,S,FA,29,55\nTop QB,QB,FA,36,60\nNot Free,QB,Alabama,99,99';
  app.loadClassData(csv);
  assert.equal(app.DB.fullRoster.length,4);
  assert.equal(app.DB.fullRoster.filter(p=>p.offerMode==='pitch').length,2);
  assert.equal(app.DB.fullRoster.find(p=>p.name==='Pitch Safety').offerMode,'pitch');
  assert.equal(app.DB.fullRoster[0].legacySchool,'');
  assert.equal(app.DB.fullRoster[0].storyline,'');
  app.releaseSingleStageBoard();
  assert.equal(Object.keys(app.DB.prospects).length,3);
  assert.equal(app.DB.threads.length,3);
  assert.equal(app.DB.offersLocked,true);
  const id=app.createCprPlayer({name:'Low Safety',position:'S',overall:'29',potential:'55'});
  assert.equal(app.DB.prospects[id].name,'Low Safety');
  assert.equal(app.DB.prospects[id].stars,null);
  app.createCprPlayer({name:'Low Safety',position:'S',overall:'29',potential:'55'});
  assert.equal(app.DB.threads.length,4);
  assert.throws(()=>app.createCprPlayer({name:'Low Safety',position:'S',overall:'30',potential:'55'}),/No free agent/);
  const html=app.renderFeed();
  assert.ok(!html.includes('Not provided'));
  assert.ok(html.includes('PITCH RECRUIT'));
  assert.ok(!html.includes('Coach-created'));
  assert.ok(!html.includes('Previous team:'));
  assert.ok(!html.includes('Years left:'));
  assert.ok(!html.includes('Pitch prompt'));
});

test('CPR sample CSV yields expected automatic threads when supplied for local validation', {skip:!process.env.CPR_SAMPLE_CSV}, () => {
  const {app}=harness();
  app.DB.recruitingStage='cpr'; app.clearRecruitingBoard();
  app.loadClassData(fs.readFileSync(process.env.CPR_SAMPLE_CSV,'utf8'));
  assert.equal(app.DB.fullRoster.length,2427);
  assert.equal(app.DB.fullRoster.filter(p=>p.offerMode==='pitch').length,11);
  app.releaseSingleStageBoard();
  assert.equal(Object.keys(app.DB.prospects).length,54);
  assert.equal(app.DB.threads.length,54);
});

test('CPR PlayerBios Country is home state and jersey numbers never become player IDs', () => {
  const {app}=harness();
  const rows=app.parseFullClass('Name,Pos,#,Team,Country,Ovr,Pot\nOne,QB,-Infinity,FA,Ohio,40,60\nTwo,QB,18,FA,Texas,35,60\nThree,S,18,FA,Florida,29,50',{stage:'cpr'});
  assert.deepEqual(Array.from(rows,p=>p.rank),[1,2,3]);
  assert.equal(rows[0].homestate,'Ohio');
  assert.equal(rows[0].hometown,'Ohio');
  assert.equal(rows[0].previousTeam,'');
  assert.equal(rows[0].yearsLeft,'');
});

test('CPR offer submission creates its CSV thread and offer together, then routes repeats', async () => {
  const {app,elements}=harness();
  app.DB.recruitingStage='cpr'; app.clearRecruitingBoard();
  app.loadClassData('Name,Pos,Team,Ovr,Pot\nTop S,S,FA,40,60\nLow S,S,FA,29,45');
  app.releaseSingleStageBoard(); app.DB.offersLocked=false;
  elements['rb-submit-error']=element();
  await app.submitCprOffer('Michigan State offers Low S (S)\nScholarship\nWelcome to our team.');
  assert.equal(app.DB.prospects.r2.name,'Low S');
  assert.equal(app.DB.prospects.r2.coachCreated,true);
  assert.equal(app.DB.offersByProspect.r2.length,1);
  assert.equal(app.DB.threads.length,2);
  await app.submitCprOffer('Michigan State offers Low S (S)\nScholarship\nSecond offer.');
  assert.equal(app.DB.offersByProspect.r2.length,1);
  assert.equal(app.DB.threads.length,2);
  assert.match(elements['rb-submit-error'].textContent,/already offered/);
  await app.submitCprOffer('Michigan State offers Nonexistent Person');
  assert.equal(app.DB.threads.length,2);
  assert.match(elements['rb-submit-error'].textContent,/No matching/);
  const html=app.renderSubmitModal();
  assert.ok(html.includes('existing thread or create one'));
  assert.ok(!html.includes('detect visits'));
});

test('CPR player detail displays home state once',()=>{
  const {app}=harness();
  app.DB.recruitingStage='cpr';
  Object.assign(app.DB.prospects.r1,{hometown:'Pennsylvania',homestate:'Pennsylvania'});
  app.UI.prospectId='r1';
  assert.equal((app.renderProspectDetail().match(/Pennsylvania/g)||[]).length,1);
});

test('CPR export import fills home states on existing player pages and preserves CSV locations',async()=>{
  const {app,context}=harness();app.DB.recruitingStage='cpr';
  app.setSession({accessLevel:'commissioner',discordId:'test'});
  app.DB.prospects.r1.homestate='';app.DB.prospects.r2.homestate='Texas';
  app.DB.fullRoster=[{...app.DB.prospects.r1},{...app.DB.prospects.r2}];
  context.Worker=class{
    postMessage(){this.onmessage({data:{ok:true,result:{season:2064,unmatched:[],ambiguous:[],matches:app.DB.fullRoster.map((row,i)=>({rank:row.rank,name:row.name,homestate:i?'Ohio':'Pennsylvania',grade:'SO',yearsLeft:3,previousTeam:'Army',previousTeams:['Army'],metadataSeason:2064,exportPlayerId:100+i}))}}});}
    terminate(){}
  };
  app.beginSettingsDraft();await app.loadCprMetadata({});
  assert.equal(app.DB.fullRoster[0].homestate,'Pennsylvania');assert.equal(app.DB.prospects.r1.homestate,'Pennsylvania');
  assert.equal(app.DB.fullRoster[1].homestate,'Texas');assert.equal(app.DB.prospects.r2.homestate,'Texas');
  app.UI.prospectId='r1';
  const html=app.renderProspectDetail();assert.match(html,/Home state/);assert.equal((html.match(/Pennsylvania/g)||[]).length,1);
  assert.equal(app.hasSettingsChanges(),true);assert.match(app.UI.cprMetadataStatus,/Save changes/);
  app.restoreSettingsDraft();assert.equal(app.DB.prospects.r1.homestate,'');assert.equal(app.DB.fullRoster[0].homestate,'');
});

test('scholarship import stages changes by player ID, rejects wrong seasons, and discards cleanly',async()=>{
 const {app,context,elements}=harness();
 app.DB.recruitingStage='cpr';
 app.setSession({accessLevel:'commissioner',discordId:'test'});
 app.DB.fullRoster=[{rank:1,name:'Jordan Able',exportPlayerId:123,metadataSeason:2064,overall:20,position:'QB'}];
 app.beginSettingsDraft();
 elements['rb-scholarship-source']=element();
 elements['rb-scholarship-source'].value='https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrst/edit';
 let season=2063;
 context.fetch=async(url)=>{
   assert.match(url,/^\/api\/admin\/scholarship-history/);
   return {ok:true,json:async()=>({ok:true,season,source:'test',players:[{id:'123',name:'Jordan Able',everScholarship:true}]})};
 };
 await app.refreshScholarshipHistory();
 assert.match(app.UI.scholarshipStatus,/does not match/);
 assert.equal(app.hasSettingsChanges(),false);
 season=2064;
 await app.refreshScholarshipHistory();
 assert.equal(app.DB.prospects.r1.everScholarship,true);
 assert.equal(app.hasSettingsChanges(),true);
 assert.equal(app.prospectFromRosterRow(app.DB.fullRoster[0],'r1').everScholarship,true);
 app.restoreSettingsDraft();
 assert.equal(app.DB.prospects.r1.everScholarship,undefined);
 assert.equal(app.DB.scholarshipHistory,undefined);
});

test('offer counts exclude rescinded offers',()=>{
 const {app}=harness();
 app.DB.offersByProspect.r1=[{team:'Michigan State'},{team:'Alabama',rescinded:true},{team:'Stanford'}];
 assert.equal(app.offerCountForProspect('r1'),2);
 assert.equal(app.offerCountForProspect('missing'),0);
});

test('rescinded offer retains its text and header status',()=>{
 const {app}=harness();
 const html=app.renderOfferBlock({team:'Stanford',text:'The original offer stays readable.',rescinded:true,promises:[],visits:{}},{fullText:true});
 assert.match(html,/The original offer stays readable/);
 assert.match(html,/rb-offer-rescinded/);
 assert.match(html,/rb-offer-team-title[\s\S]*?rb-rescinded-badge/);
 assert.equal((html.match(/>Rescinded</g)||[]).length,1);
});

test('promise CSV starts with recruit numbers, followed by winner names, teams, and three escaped promises',()=>{
 const {app}=harness();
 app.DB.prospects.r1.name='Jordan "Jay", Able';
 app.DB.offersByProspect.r1=[{team:'Alabama',text:'',promises:[{text:'I promise weekly film sessions.'}]},{team:'Boise State',rescinded:true,text:'',promises:[{text:'I promise a starting role.'}]},{team:'Boise State',text:'',promises:[{text:'I promise a role in the rotation.'},{text:'I promise weekly film sessions.'}]}];
 const rows=app.parseCsvRows(app.buildPromiseArchive());
 assert.equal(rows.length,2);
 assert.equal(rows[0].join('|'),'Recruit Number|Name|Committed Team|Promise 1|Promise 2|Promise 3');
 assert.equal(rows[1][0],'1');
 assert.equal(rows[1][1],'Jordan "Jay", Able');
 assert.equal(rows[1][2],'Boise State');
 assert.equal(rows[1][3],'I promise a role in the rotation.');
 assert.equal(rows[1][4],'I promise weekly film sessions.');
 assert.equal(rows[1][5],'');
});

test('promise exports omit ranks 501+ only when the committed team made no promises',()=>{
 const {app}=harness();app.DB.prospects={};app.DB.offersByProspect={};
 for(const [rank,promises] of [[499,[]],[500,[]],[501,[]],[502,[{text:'I promise you will start as a junior.'}]],[503,[]]]){
  const id='r'+rank;app.DB.prospects[id]={id,rank,name:'Player '+rank,commitTeam:'North Texas'};
  app.DB.offersByProspect[id]=[{team:'North Texas',text:'',promises,rescinded:rank===502}];
 }
 app.DB.offersByProspect.r503.push({team:'UCLA',text:'',promises:[{text:'I promise you will start as a senior.'}]});
 const rows=app.parseCsvRows(app.buildPromiseArchive());
 assert.deepEqual(Array.from(rows.slice(1),r=>r[0]),['499','500','502']);
 assert.deepEqual(Array.from(rows.slice(1),r=>r[1]),['Player 499','Player 500','Player 502']);
 assert.equal(rows[3][3],'I promise you will start as a junior.');
});

test('committed players retain rescinded winning-offer promises on their page, commit list, search and CSV',()=>{
 const {app}=harness();
 const p={id:'r104',rank:104,name:'C.J. Mabry',position:'CB',commitTeam:'UCLA'};
 const texts=['I promise you’ll be on the long list of UCLA draftee’s come the end of your college career.','I promise I will not cut any scholarship recruits who commit to UCLA in the same recruiting year as you.'];
 const winner={id:'ucla',team:' ucla ',rescinded:true,rescindReason:'Mass rescind',rescindedAt:123,text:'UCLA offers #104 C.J. Mabry\nScholarship\n\nPro Potential:\n**'+texts[0]+'**\n\nCoach:\n**'+texts[1]+'**'};
 const loser={id:'usc',team:'USC',rescinded:false,text:'Scholarship\n\nI promise you a different role.'};
 app.DB.prospects={r104:p};app.DB.offersByProspect={r104:[loser,winner]};app.DB.offersLocked=true;
 const before=JSON.stringify(app.DB);
 const rows=app.parseCsvRows(app.buildPromiseArchive());
 assert.deepEqual(Array.from(rows[1]),['104',p.name,'UCLA',...texts,'']);
 const html=app.renderOfferBlock(winner,{prospect:p,fullText:true});
 assert.match(html,/rb-rescinded-badge/);assert.match(html,/Pro Potential:<\/span> I promise/);assert.match(html,/Coach:<\/span> I promise/);
 const commits=app.renderCommitsForTeam('UCLA','Commits');
 assert.match(commits,/rb-commit-promises[^]*?Pro Potential:<\/span> I promise/);
 assert.match(commits,/data-search="[^"]*ucla draftee/);assert.doesNotMatch(commits,/different role/);
 assert.equal(JSON.stringify(app.DB),before,'Promise recovery must not reactivate offers or change commitments');
 delete p.commitTeam;
 assert.equal(app.committedPromiseOffers(p).length,0);
 assert.doesNotMatch(app.renderOfferBlock(winner,{prospect:p,fullText:true}),/Pro Potential:<\/span> I promise/);
});

test('commit promises prefer active winning offers and exclude rescinded alternatives and losing teams',()=>{
 const {app}=harness(),p=app.DB.prospects.r1;
 const old={team:'Boise State',rescinded:true,text:'',promises:[{text:'I promise an old starting role.'}]};
 const active={team:'Boise State',text:'',promises:[{text:'I promise a role in the rotation.'}]};
 app.DB.offersByProspect.r1=[old,active,{team:'Alabama',text:'',promises:[{text:'I promise weekly film sessions.'}]}];
 assert.deepEqual(Array.from(app.committedPromiseOffers(p)),[active]);
 const summary=app.renderCommitsForTeam('Boise State','Commits').match(/<span class="rb-commit-promises">([^]*?)<\/span>\s*<\/div>/)[1];
 assert.match(summary,/role in the rotation/);assert.doesNotMatch(summary,/old starting role|weekly film sessions/);
 assert.doesNotMatch(app.buildPromiseArchive(),/old starting role|weekly film sessions/);
 // The fallback also covers automated rescinds preceding a later imported commitment.
 active.rescinded=true;active.rescindReason='Automatic rescind: scholarship cap reached.';
 app.DB.offersByProspect.r1=[active];
 assert.match(app.buildPromiseArchive(),/role in the rotation/);
});

test('mass rescind confirmation drops newly committed players and reports server-protected commits',async()=>{
 const {app,context}=harness();app.setSession({team:'Michigan State',username:'Coach'});
 const rule={positions:[],stars:'',rankMode:'worse',rankValue:0,scholarship:''};
 for(const id of ['r1','r2','r3'])app.DB.offersByProspect[id]=[{id:'o-'+id,team:'Michigan State',text:'Scholarship'}];
 assert.deepEqual(Array.from(app.massRescindMatches(rule),r=>r.prospectId),['r2','r3']);
 app.UI.pendingMassRescindFinal={rule,selectedKeys:['r2:o-r2','r3:o-r3']};
 app.DB.prospects.r2.commitTeam='Michigan State';
 let sent;
 context.fetch=async(url,options)=>{sent=JSON.parse(options.body);const state=JSON.parse(JSON.stringify(app.DB));state.prospects.r3.commitTeam='USC';return {ok:true,json:async()=>({ok:true,state,count:0,skippedCommitted:1})};};
 await app.confirmMassRescind();
 assert.deepEqual(sent.offers,[{prospectId:'r3',offerId:'o-r3'}]);assert.equal(sent.mass,true);
 assert.equal(app.UI.massRescindStatus,'0 offers rescinded. 1 committed player was skipped.');
 assert.equal(app.UI.pendingMassRescindFinal,null);
 assert(!app.DB.offersByProspect.r2[0].rescinded);assert(!app.DB.offersByProspect.r3[0].rescinded);
});

test('auto settings preview, staged commitments, and discard use the settings draft',()=>{
 const {app}=harness();app.setSession({accessLevel:'commissioner'});
 app.DB.recruitingStage='cpr';app.DB.offersLocked=true;
 app.DB.prospects={r2:{id:'r2',rank:2,name:'Morgan Baker',position:'WR',rating:'54/68',overall:54,potential:68}};
 app.DB.offersByProspect={r2:[{id:'o1',team:'Michigan State',text:'Scholarship'}]};
 app.DB.scholarshipCapacity={stage:'cpr',updatedAt:Date.now(),teams:{'michigan state':{team:'Michigan State',open:1}}};
 app.UI.autoCategory='scholarship';app.beginSettingsDraft();
 assert.match(app.renderAutoCommitSettings(),/1 uncommitted scholarship auto/);
 assert.equal(app.DB.prospects.r2.commitTeam,undefined);
 app.stageAutoCommits();assert.equal(app.DB.prospects.r2.commitTeam,'Michigan State');
 assert.equal(app.hasSettingsChanges(),true);
 assert.match(app.renderAutoCommitSettings(),/No uncommitted scholarship autos/);
 app.restoreSettingsDraft();assert.equal(app.DB.prospects.r2.commitTeam,undefined);
 assert.equal(app.DB.manualCommitOverrides.r2,undefined);
});

test('scholarship starting balances are captured and cannot refresh after commitments',async()=>{
 const {app,context,elements}=harness();app.setSession({accessLevel:'commissioner'});app.DB.recruitingStage='cpr';app.DB.prospects={};app.beginSettingsDraft();
 elements['rb-capacity-source']={value:'https://docs.google.com/spreadsheets/d/11-87AU--uFWHfHCB3S2IbkVOrSNP2X3x1j_M5s1dFys/edit?gid=1039825625'};
 let reads=0;context.fetch=async()=>{reads++;return {ok:true,json:async()=>({ok:true,teams:{'michigan state':{team:'Michigan State',open:2}},source:'https://docs.google.com/spreadsheets/d/source'})};};
 await app.readScholarshipCapacity();assert.equal(app.DB.scholarshipCapacity.teams['michigan state'].open,2);assert.equal(app.DB.scholarshipCapacity.stage,'cpr');
 app.DB.prospects.r1={id:'r1',name:'Committed',position:'QB',overall:50,commitTeam:'Michigan State'};
 await app.readScholarshipCapacity();assert.equal(reads,1);assert.match(app.UI.capacityStatus,/cannot be refreshed/);
 app.restoreSettingsDraft();assert.equal(app.DB.scholarshipCapacity,undefined);
});

test('new class clears starting balances but retains manually tracked yearly Bucks allowances',()=>{
 const {app}=harness();app.DB.scholarshipCapacity={stage:'cpr',teams:{}};app.DB.bucksRemaining={alabama:1};app.clearRecruitingBoard();
 assert.equal(app.DB.scholarshipCapacity,null);assert.equal(app.DB.bucksRemaining.alabama,1);
});

function earlyDeclareeFixture(){
 const h=harness(),{app,context}=h;
 app.setSession({accessLevel:'moderator'});app.DB.recruitingStage='hs';app.DB.offersLocked=true;
 app.DB.prospects={r2:{id:'r2',rank:2,name:'Morgan Baker',position:'WR',rating:'54/68',overall:54,potential:68}};
 app.DB.offersByProspect={r2:[{id:'o1',team:'Michigan State',text:'Scholarship'}]};
 app.DB.scholarshipCapacity={stage:'hs',sourceColumn:'D',updatedAt:1,teams:{'michigan state':{team:'Michigan State',open:-3}}};
 context.NZCFLAutoCommits.applyScholarshipCap(app.DB,100);
 app.beginSettingsDraft();
 return {...h,file:{name:'Early Entries.csv',size:150,text:async()=>',,,,,,,Team,EEs\n,,,,,,,Michigan State,2'}};
}
test('early-declaree upload stages balances and restores offers; discard restores the original state',async()=>{
 const {app,context,elements,file}=earlyDeclareeFixture();
 elements['rb-early-declarees-csv']={files:[file]};app.bindEvents();
 assert.equal(typeof elements['rb-early-declarees-csv'].onchange,'function');
 await app.importEarlyDeclarees(file);
 assert.equal(app.DB.scholarshipCapacity.earlyDeclarees.counts['michigan state'],2);
 assert.equal(app.DB.offersByProspect.r2[0].rescinded,false);
 assert.equal(app.hasSettingsChanges(),true);
 assert.match(app.renderEarlyDeclareesSettings(),/0 → 2/);
 assert.match(app.renderEarlyDeclareesSettings(),/Morgan Baker/);
 assert.match(app.UI.earlyDeclareesStatus,/Save changes/);
 await app.importEarlyDeclarees(file);
 assert.equal(context.NZCFLAutoCommits.remaining(app.DB,'Michigan State','scholarship'),2);
 assert.equal(app.DB.offersByProspect.r2[0].scholarshipCapHistory.length,1);
 app.restoreSettingsDraft();
 assert.equal(app.DB.scholarshipCapacity.earlyDeclarees,undefined);
 assert.equal(app.DB.offersByProspect.r2[0].rescinded,true);
 assert.equal(app.UI.earlyDeclareesResult,null);
});
test('early-declaree imports respect moderator access and reject invalid files without changing the draft',async()=>{
 const {app,file}=earlyDeclareeFixture(),before=JSON.stringify(app.leagueStatePayload());
 app.setSession({accessLevel:'coach'});await app.importEarlyDeclarees(file);
 assert.equal(JSON.stringify(app.leagueStatePayload()),before);
 app.setSession({accessLevel:'moderator'});
 await app.importEarlyDeclarees({...file,text:async()=>',,,,,,,Team,EEs\n,,,,,,,Unknown,2'});
 assert.match(app.UI.earlyDeclareesError,/unknown team/);
 assert.equal(JSON.stringify(app.leagueStatePayload()),before);
 assert.equal(app.hasSettingsChanges(),false);
 await app.importEarlyDeclarees({...file,size:6*1024*1024});assert.match(app.UI.earlyDeclareesError,/5 MB/);
});
test('discarding settings during CSV loading ignores the late file result',async()=>{
 const {app,file}=earlyDeclareeFixture();let finish;
 const loading=app.importEarlyDeclarees({...file,text:()=>new Promise(resolve=>{finish=resolve;})});
 app.restoreSettingsDraft();finish(await file.text());await loading;
 assert.equal(app.DB.scholarshipCapacity.earlyDeclarees,undefined);
 assert.equal(app.DB.offersByProspect.r2[0].rescinded,true);
 assert.equal(app.UI.earlyDeclareesLoading,false);
});
test('early-declaree save checks live state and retains the draft on concurrent commitments',async()=>{
 const {app,context,file}=earlyDeclareeFixture(),live=JSON.parse(JSON.stringify(app.leagueStatePayload()));
 await app.importEarlyDeclarees(file);
 live.prospects.r2.commitTeam='Wisconsin';context.window.location.protocol='https:';let puts=0;
 context.fetch=async(url,options={})=>{if(options.method==='PUT')puts++;return {ok:true,json:async()=>({state:live})};};
 await app.saveSettingsChanges();
 assert.equal(puts,0);assert.match(app.UI.settingsError,/changed after the early-declaree import/);
 assert.equal(app.hasSettingsChanges(),true);
});
test('early-declaree settings save persists changes and class reset clears the adjustment',async()=>{
 const {app,context,file}=earlyDeclareeFixture(),live=JSON.parse(JSON.stringify(app.leagueStatePayload()));
 await app.importEarlyDeclarees(file);context.window.location.protocol='https:';let saved;
 context.fetch=async(url,options={})=>{
  if(options.method==='PUT')saved=JSON.parse(options.body).state;
  return {ok:true,json:async()=>({state:saved || live})};
 };
 await app.saveSettingsChanges();assert.equal(app.UI.settingsError,null);
 assert.equal(saved.scholarshipCapacity.earlyDeclarees.counts['michigan state'],2);
 assert.equal(saved.offersByProspect.r2[0].rescinded,false);assert.equal(app.hasSettingsChanges(),false);
 assert.match(app.UI.earlyDeclareesStatus,/saved/);
 app.clearRecruitingBoard();assert.equal(app.DB.scholarshipCapacity,null);assert.equal(app.UI.earlyDeclareesResult,null);
});

test('below-threshold scholarship players gain threads after scholarship import without duplicates',()=>{
 const {app}=harness();app.DB.recruitingStage='cpr';app.DB.wave1Released=true;app.DB.prospects={};app.DB.threads=[];app.DB.released={};
 app.DB.fullRoster=[{rank:1,name:'John Marks',position:'QB',overall:26,potential:44,rating:'26/44',everScholarship:true},{rank:2,name:'Piotr Lewandowski',position:'RB',overall:33,potential:52,rating:'33/52',everScholarship:true},{rank:3,name:'Joe Jack-Kurdyla',position:'WR',overall:30,potential:46,rating:'30/46',everScholarship:true},{rank:4,name:'Joey Bosa Jr.',position:'DL',overall:31,potential:56,rating:'31/56',everScholarship:true},{rank:5,name:'Walk-on below cutoff',position:'QB',overall:26,potential:44}];
 assert.equal(app.ensureCprScholarshipThreads(),4);assert.equal(Object.keys(app.DB.prospects).length,4);assert.equal(app.DB.threads.length,4);
 assert.equal(app.ensureCprScholarshipThreads(),0);assert.equal(app.DB.threads.length,4);
 assert.equal(app.DB.prospects.r1.everScholarship,true);assert.equal(app.DB.prospects.r5,undefined);
});

test('auto batches refuse stale live offers and preserve the draft',async()=>{
 const {app,context}=harness();app.setSession({accessLevel:'commissioner'});app.DB.recruitingStage='cpr';app.DB.offersLocked=true;
 app.DB.prospects={r2:{id:'r2',rank:2,name:'Morgan Baker',position:'WR',rating:'54/68',overall:54,potential:68}};
 app.DB.offersByProspect={r2:[{id:'o1',team:'Michigan State',text:'Scholarship'}]};app.DB.scholarshipCapacity={stage:'cpr',teams:{'michigan state':{team:'Michigan State',open:1}}};
 app.beginSettingsDraft();const live=JSON.parse(JSON.stringify(app.leagueStatePayload()));app.UI.autoCategory='scholarship';app.stageAutoCommits();
 live.offersByProspect.r2.push({id:'o2',team:'Alabama',text:'Scholarship'});context.window.location.protocol='https:';let puts=0;
 context.fetch=async(url,options={})=>{if(options.method==='PUT')puts++;return {ok:true,json:async()=>({state:live})};};
 await app.saveSettingsChanges();assert.equal(puts,0);assert.match(app.UI.settingsError,/changed after this auto preview/);assert.equal(app.hasSettingsChanges(),true);
});


test('bulk Bucks entries update only named exceptions and validate the whole batch',()=>{
 const {app}=harness();app.DB.bucksRemaining={stanford:2};
 assert.equal(app.updateBucksEntries('Michigan State, 1, Alabama, 3'),2);
 assert.equal(app.DB.bucksRemaining['michigan state'],2);assert.equal(app.DB.bucksRemaining.alabama,0);assert.equal(app.DB.bucksRemaining.stanford,2);
 const before=JSON.stringify(app.DB.bucksRemaining);
 assert.throws(()=>app.updateBucksEntries('Alabama, 2\nUnknown College, 1'),/Unknown team/);assert.equal(JSON.stringify(app.DB.bucksRemaining),before);
 assert.throws(()=>app.updateBucksEntries('Alabama, 4'),/0–3/);
 assert.throws(()=>app.updateBucksEntries('Alabama, 1, Alabama, 2'),/Conflicting/);
 app.updateBucksEntries('Michigan State\t2\nAlabama\t0');assert.equal(app.DB.bucksRemaining['michigan state'],1);assert.equal(app.DB.bucksRemaining.alabama,undefined);
 const html=app.renderBucksSettings();assert.match(html,/Michigan State/);assert.match(html,/Stanford/);assert.ok(!html.includes('Air Force'));assert.ok(!html.includes('data-bucks-used="alabama"'));
});

test('only CPR true freshmen with four years left show High School with the league logo',()=>{
 const {app}=harness();app.DB.recruitingStage='cpr';
 const freshman={grade:'FR',yearsLeft:4,previousTeam:'Alabama'};
 assert.equal(app.cprPreviousSchool(freshman),'High School');
 const html=app.renderCprProfile(freshman);assert.match(html,/>High School</);assert.match(html,/nzcfl-free-agent.png/);assert.ok(!html.includes('Alabama'));
 assert.equal(app.cprPreviousSchool({...freshman,grade:'RS FR'}),'Alabama');
 assert.equal(app.cprPreviousSchool({...freshman,grade:'RSFR',previousTeam:''}),'');
 assert.equal(app.cprPreviousSchool({...freshman,yearsLeft:3}),'Alabama');
 app.DB.recruitingStage='transfer';assert.equal(app.cprPreviousSchool(freshman),'Alabama');
});


test('moderators can use routine Settings but cannot switch stages or approve resets',async()=>{
 const {app}=harness();app.setSession({team:'Michigan State',accessLevel:'moderator',discordId:'mod'});app.DB.recruitingStage='cpr';
 const html=app.renderClassSetup();
 for(const id of ['rb-offers-lock-toggle','rb-apply-commit-override','rb-clear-commit-override','rb-bucks-update','rb-export-promise-archive','rb-capacity-read','rb-scholarship-refresh','rb-branding-file','rb-save-settings']) assert.ok(html.includes('id="'+id+'"'),id);
 assert.doesNotMatch(html,/id="rb-schedule-closesAt-/);
 assert.ok(!html.includes('data-reset-request='));assert.match(html,/data-recruiting-stage="hs" disabled/);
 app.setRecruitingStage('transfer');assert.equal(app.DB.recruitingStage,'cpr');
 app.requestReset('offers');app.DB.offersByProspect={r1:[{id:'existing'}]};await app.approveDangerReset();assert.equal(app.DB.offersByProspect.r1.length,1);
 app.updateBucksEntries('Alabama, 2');assert.equal(app.DB.bucksRemaining.alabama,1);assert.equal(app.hasSettingsChanges(),true);
 assert.match(html,/<details class="rb-bucks-settings rb-card">/);assert.ok(!html.includes('<details class="rb-bucks-settings rb-card" open'));
});


test('team save notice clears on navigation and does not return with browser history', () => {
  const { app } = harness();
  app.UI.view = 'teams';
  app.UI.adminActionStatus = 'Team changes saved.';
  app.navigateTo('myoffers');
  assert.equal(app.UI.adminActionStatus, null);
  app.applyRoute({ view: 'teams' });
  assert.equal(app.UI.adminActionStatus, null);
  app.UI.adminActionStatus = 'Team changes saved.';
  app.applyRoute({ view: 'feed' });
  assert.equal(app.UI.adminActionStatus, null);
});


test('HS option boxes grow and shrink to their contents',()=>{
 const {app,context}=harness();
 const field={offsetWidth:300,scrollHeight:42,style:{height:'200px'}};
 context.document.querySelectorAll=()=>[field];
 app.fitHSPitchOptions();assert.equal(field.style.height,'44px');
 field.scrollHeight=320;app.fitHSPitchOptions();assert.equal(field.style.height,'322px');
 field.scrollHeight=42;app.fitHSPitchOptions();assert.equal(field.style.height,'44px');
 field.offsetWidth=0;field.scrollHeight=0;app.fitHSPitchOptions();assert.equal(field.style.height,'44px');
});

test('HS library previews and progress track edits without changing saved pitches',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 const hs=context.NZCFLHSPitchLibrary;
 const library=hs.clean({paragraphs:{winning:'Win <every> game.'}});
 const draft=hs.clean(library);
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft});
 const html=app.renderHSPitchEditor();
 assert.match(html,/1 \/ 9 values/);
 assert.match(html,/data-filled="true">Win &lt;every&gt; game\./);
 const preview={dataset:{}},progress=elements['rb-pitch-progress']=element();
 const field={dataset:{hsPitchBody:'campus'},closest:()=>({querySelector:()=>preview})};
 context.document.querySelectorAll=selector=>selector==='[data-hs-pitch-body]'?[field]:[];
 app.bindHSPitches();
 field.value='Tour our\ncampus.';field.oninput();
 assert.equal(preview.textContent,'Tour our campus.');
 assert.match(progress.innerHTML,/2 \/ 9 values/);
 assert.equal(draft.paragraphs.campus,field.value);
 assert.equal(library.paragraphs.campus,'');
 field.value='   ';field.oninput();
 assert.equal(preview.textContent,'Add a paragraph');
 assert.match(progress.innerHTML,/1 \/ 9 values/);
});

test('HS dropdown option editor retains paragraph line breaks and previews full selected text',()=>{
 const {app,context}=harness();app.DB.recruitingStage='hs';
 const library=context.NZCFLHSPitchLibrary.clean({paragraphs:{proPotential:'{{Dropdown 1}}'},choices:{proPotential:[{id:'c1',options:['Original paragraph.']}]}});
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
 app.UI.hsChoices={};
 const field={dataset:{hsChoiceOption:'proPotential:c1:0'},value:'First line.\n\nSecond paragraph.'};
 const add={dataset:{hsAddOption:'proPotential:c1'}};
 const select={dataset:{hsWording:'c1',hsWordingField:'proPotential'},value:'0'};
 const preview={dataset:{hsWordingPreview:'c1'},textContent:''};
 context.document.querySelectorAll=selector=>({'[data-hs-choice-option]':[field],'[data-hs-add-option]':[add],'[data-hs-wording]':[select],'[data-hs-wording-preview]':[preview]}[selector] || []);
 app.bindHSPitches();field.oninput();
 assert.equal(library.choices.proPotential[0].options.length,1);
 assert.equal(library.choices.proPotential[0].options[0],field.value);
 select.onchange();assert.equal(app.UI.hsChoices.c1,field.value);assert.equal(preview.textContent,field.value);
 add.onclick();assert.equal(library.choices.proPotential[0].options.length,2);
 const html=app.renderHSPitchEditor();
 assert.match(html,/data-hs-choice-option="proPotential:c1:0"/);
 assert.match(html,/data-hs-choice-option="proPotential:c1:1"/);
 assert.match(html,/Add option/);assert.doesNotMatch(html,/one replacement per line/);
});

test('HS builder detects pasted drafts, shows unsaved dropdowns, and applies visits without replacing prose',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 Object.assign(app.DB.prospects.r1,{commitTeam:'',values:{proPotential:1,winning:.8,coach:.6}});
 const library=context.NZCFLHSPitchLibrary.clean({paragraphs:{proPotential:'Drafted.',winning:'Win.',coach:'Coach.'}});
 const draft=context.NZCFLHSPitchLibrary.clean({paragraphs:{...library.paragraphs,proPotential:'Drafted in the first {{Dropdown 1}}.'},choices:{proPotential:[{id:'c1',options:['round','two rounds']}]}});
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft});
 const text='Michigan State offers #1 Jordan Able\n\nScholarship\n\nPro Potential:\nMy personalized promise.\n\nWinning:\nUnchanged winning pitch.';
 elements['rb-sheet-text']={value:text,focus(){}};elements['rb-submit-error']={textContent:''};app.captureOfferDraft();
 const html=app.renderHSPitchBuilder(null);
 assert.match(html,/id="rb-hs-pitch-builder" open/);assert.match(html,/Pitch dropdowns/);assert.match(html,/Save &amp; use changes/);
 app.buildHSPitchDraft();assert.match(elements['rb-submit-error'].textContent,/Save your pitch library/);
 app.UI.hsVisits={coach:true,campus:true,week:'4',opponent:'Ohio State'};
 app.applyHSVisits();
 assert.match(elements['rb-sheet-text'].value,/Campus Visit Week 4 vs\. Ohio State/);
 assert.match(elements['rb-sheet-text'].value,/Coach Visit/);
 assert.ok(elements['rb-sheet-text'].value.endsWith('Pro Potential:\nMy personalized promise.\n\nWinning:\nUnchanged winning pitch.'));
 app.applyHSVisits();assert.equal(elements['rb-sheet-text'].value.match(/Coach Visit/g).length,1);
 app.UI.hsVisits.campus=false;app.UI.hsVisits.coach=false;app.applyHSVisits();
 assert.doesNotMatch(elements['rb-sheet-text'].value,/Coach Visit|Campus Visit/);
});

test('HS scholarship badges and gold borders apply to active offers on 2-star, 1-star and unranked recruits',()=>{
 const {app}=harness();app.DB.recruitingStage='hs';
 const scholarship={id:'schol',team:'Alabama',text:'Alabama offers Morgan Baker\nScholarship'};
 const walkon={id:'walkon',team:'Hawaii',text:'Hawaii offers Morgan Baker\nWalk-On\nWe value your scholarship.'};
 const rescinded={...scholarship,id:'rescinded',team:'USC',rescinded:true};
 for(const [rank,stars] of [[501,2],[900,2],[901,1],[1700,1],[1701,0]]){
  Object.assign(app.DB.prospects.r2,{rank,stars});app.DB.offersByProspect.r2=[scholarship,walkon,rescinded];
  const html=app.renderProspectBoardCard('r2');
  assert.match(html,/rb-cpr-pitch-badge rb-cpr-scholarship-badge">SCHOLARSHIP RECRUIT/);
  assert.match(html,/rb-board-offer-scholarship" title="Alabama \(scholarship\)"/);
  assert.match(html,/rb-board-offer-rescinded" title="USC \(rescinded\)"/);
  assert.match(html,/rb-board-offer-logo" title="Hawaii"/);
  for(const collapsed of [false,true]){
   assert.match(app.renderOfferBlock(scholarship,{prospect:app.DB.prospects.r2,collapsed}),/rb-offer-scholarship/);
   assert.doesNotMatch(app.renderOfferBlock(rescinded,{prospect:app.DB.prospects.r2,collapsed}),/rb-offer-scholarship/);
  }
 }
 app.UI.prospectId='r2';assert.match(app.renderProspectDetail(),/SCHOLARSHIP RECRUIT/);
 app.DB.offersByProspect.r2=[walkon,rescinded];assert.doesNotMatch(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT|rb-board-offer-scholarship/);
 app.DB.offersByProspect.r2=[scholarship];app.DB.prospects.r2.rank=500;
 assert.doesNotMatch(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT|rb-board-offer-scholarship/);
 app.DB.recruitingStage='cpr';assert.match(app.renderProspectBoardCard('r2'),/WALK-ON &middot; SCHOLARSHIP OFFER/);
});

test('CPR board distinguishes scholarship recruits from walk-ons with active scholarship offers',()=>{
 const {app}=harness();app.DB.recruitingStage='cpr';
 const player=app.DB.prospects.r2;
 Object.assign(player,{position:'DL',overall:35,rating:'35/60',offerMode:'values',everScholarship:false});
 const scholarship={team:'UCLA',text:'UCLA offers DL Morgan Baker\nScholarship'};
 app.DB.offersByProspect.r2=[scholarship];
 const before=JSON.stringify(app.DB);
 assert.match(app.renderProspectBoardCard('r2'),/WALK-ON &middot; SCHOLARSHIP OFFER/);
 assert.doesNotMatch(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT/);
 assert.equal(JSON.stringify(app.DB),before);
 player.everScholarship=true;
 assert.match(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT/);
 assert.doesNotMatch(app.renderProspectBoardCard('r2'),/WALK-ON &middot; SCHOLARSHIP OFFER/);
 player.everScholarship=false;player.overall=50;
 assert.match(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT/);
 player.overall=35;player.offerMode='pitch';
 assert.match(app.renderProspectBoardCard('r2'),/PITCH RECRUIT/);
 assert.doesNotMatch(app.renderProspectBoardCard('r2'),/WALK-ON &middot; SCHOLARSHIP OFFER/);
 player.offerMode='values';scholarship.rescinded=true;
 assert.doesNotMatch(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT|WALK-ON &middot; SCHOLARSHIP OFFER/);
 app.DB.offersByProspect.r2=[{team:'UCLA',text:'UCLA offers DL Morgan Baker\nWalk-On\nYou can earn a scholarship later.'}];
 assert.doesNotMatch(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT|WALK-ON &middot; SCHOLARSHIP OFFER/);
});

test('HS offer type defaults by selected recruit and active scholarship offers, with escaped team warning',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 const library=context.NZCFLHSPitchLibrary.clean({});Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
 Object.assign(app.DB.prospects.r2,{rank:596,name:'Patrick Mays'});
 app.UI.hsBuildName='Patrick Mays';app.findHSPitchPlayer();
 assert.equal(app.UI.hsBuildType,'walkon');assert.match(app.renderHSPitchBuilder(),/value="walkon" selected/);
 assert.match(app.renderHSPitchBuilder(),/Build pitchless offer draft/);
 // An explicit selection survives a normal rerender; another lookup picks a fresh default.
 app.UI.hsBuildType='scholarship';assert.match(app.renderHSPitchBuilder(),/value="scholarship" selected/);
 app.findHSPitchPlayer();assert.equal(app.UI.hsBuildType,'walkon');
 app.DB.offersByProspect.r2=[{team:'Alabama',text:'Scholarship'},{team:'Alabama',text:'Scholarship'},{team:'<Test & Team>',text:'Scholarship'},{team:'USC',text:'Scholarship',rescinded:true},{team:'Hawaii',text:'Walk-On'}];
 const warned=app.renderHSPitchBuilder();
 assert.equal(app.UI.hsBuildType,'scholarship');assert.match(warned,/rb-hs-scholarship-warning/);
 assert.match(warned,/They have scholarship offers from &lt;Test &amp; Team&gt;, Alabama\./);
 assert.doesNotMatch(warned,/<Test|Build pitchless offer draft/);
 app.UI.hsBuildName=app.DB.prospects.r3.name;app.findHSPitchPlayer();assert.equal(app.UI.hsBuildType,'scholarship');
 // Opening the recruit directly gets the same default without a name lookup.
 app.UI.submitTargetId='r2';app.DB.offersByProspect.r2=[];
 assert.match(app.renderHSPitchBuilder(app.DB.prospects.r2),/value="walkon" selected/);
 elements['rb-sheet-text']={value:'Keep my draft'};elements['rb-hs-build-type']={value:'scholarship'};
 app.bindHSPitches();elements['rb-hs-build-type'].onchange();
 assert.equal(app.readOfferDraft().text,'Keep my draft');assert.equal(app.UI.hsBuildType,'scholarship');
});

test('HS pitchless draft builds without a pitch library and preserves selected visits and existing drafts',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 Object.assign(app.DB.prospects.r2,{rank:596,name:'Patrick Mays',values:{}});app.UI.submitTargetId='r2';
 Object.assign(app.currentHSPitches(),{loading:false,loaded:false,error:'Offline'});
 elements['rb-sheet-text']={value:'',focus(){}};elements['rb-submit-error']={textContent:''};
 const html=app.renderHSPitchBuilder(app.DB.prospects.r2);
 assert.match(html,/id="rb-build-hs-pitchless">/);
 app.buildHSPitchDraft(true);
 assert.equal(elements['rb-sheet-text'].value,'Michigan State offers #596 Patrick Mays\nWalk-On');
 assert.equal(app.readOfferDraft().text,elements['rb-sheet-text'].value);
 assert.equal(app.extractPromises(elements['rb-sheet-text'].value).length,0);
 assert.equal(app.parseOfferSheet(elements['rb-sheet-text'].value).rank,596);
 assert.equal(app.DB.offersByProspect.r2,undefined);
 context.window.confirm=()=>false;elements['rb-sheet-text'].value='Personalized text';app.buildHSPitchDraft(true);
 assert.equal(elements['rb-sheet-text'].value,'Personalized text');
 context.window.confirm=()=>true;app.UI.hsVisits={coach:true,campus:true,week:'12',opponent:''};app.buildHSPitchDraft(true);
 assert.match(elements['rb-sheet-text'].value,/Walk-On\n\nCoach Visit\nCampus Visit Week 12$/);
 assert.equal(app.UI.hsVisitsDirty,false);
 app.DB.prospects.r2.rank=500;app.buildHSPitchDraft(true);assert.match(elements['rb-submit-error'].textContent,/Choose Walk-On/);
 app.DB.prospects.r2.rank=596;app.DB.prospects.r2.commitTeam='Hawaii';app.buildHSPitchDraft(true);assert.match(elements['rb-submit-error'].textContent,/already committed/);
});

test('HS pitchless drafts disambiguate shared names and normal build clicks still use saved paragraphs',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 app.DB.prospects={r596:{id:'r596',rank:596,name:'Patrick Mays',position:'CB',values:{coach:1,winning:.8,campus:.6}},r900:{id:'r900',rank:900,name:'Patrick Mays',position:'QB'}};
 app.UI.hsBuildName='Patrick Mays';app.UI.hsBuildPosition='CB';app.UI.hsLookupFailures=2;app.findHSPitchPlayer();
 elements['rb-sheet-text']={value:'',focus(){}};elements['rb-submit-error']={textContent:''};
 app.buildHSPitchDraft(true);assert.equal(elements['rb-sheet-text'].value,'Michigan State offers #596 Patrick Mays\nWalk-On');
 assert.equal(app.parseOfferSheet(elements['rb-sheet-text'].value).rank,596);
 const library=context.NZCFLHSPitchLibrary.clean({paragraphs:{coach:'Coach pitch.',winning:'Winning pitch.',campus:'Campus pitch.'}});
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
 elements['rb-build-hs-pitch']={};elements['rb-build-hs-pitchless']={};context.window.confirm=()=>true;
 app.bindHSPitches();elements['rb-build-hs-pitch'].onclick({type:'click'});assert.match(elements['rb-sheet-text'].value,/Coach:\nCoach pitch\./);
 elements['rb-build-hs-pitchless'].onclick({type:'click'});assert.doesNotMatch(elements['rb-sheet-text'].value,/Coach pitch/);
});

test('HS phrase dropdowns appear in context and only chosen wording reaches the draft',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 Object.assign(app.DB.prospects.r1,{commitTeam:'',values:{proPotential:1,winning:.8,coach:.6}});
 const library=context.NZCFLHSPitchLibrary.clean({paragraphs:{proPotential:'I promise first {{Dropdown 1}}.',winning:'Winning pitch.',coach:'Coach pitch.'},choices:{proPotential:[{id:'c1',options:['round','two rounds','<script>']} ]}});
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
 app.UI.submitTargetId='r1';
 const html=app.renderHSPitchBuilder(app.DB.prospects.r1);
 assert.match(html,/Pitch dropdowns/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
 assert.match(app.renderHSPitchEditor(),/Make selected text a dropdown/);
 elements['rb-sheet-text']={value:'',focus(){}};elements['rb-submit-error']={textContent:''};
 app.buildHSPitchDraft();assert.match(elements['rb-submit-error'].textContent,/Choose wording/);
 app.UI.hsChoices.c1='round';app.buildHSPitchDraft();
 assert.match(elements['rb-sheet-text'].value,/I promise first round\./);
 assert.doesNotMatch(elements['rb-sheet-text'].value,/Dropdown|two rounds/);
 app.renderHSPitchBuilder({...app.DB.prospects.r1,id:'another'});
 assert.equal(app.UI.hsChoices.c1,undefined);
});

test('HS name lookup reveals position only after two errors',()=>{
 const {app,context}=harness();app.DB.recruitingStage='hs';
 const library=context.NZCFLHSPitchLibrary.clean({});
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
 app.DB.prospects={r1:{id:'r1',rank:1,name:'John Smith',position:'WR'},r2:{id:'r2',rank:2,name:'John Smith',position:'DL'}};
 app.UI.hsBuildName='John Smith';
 assert.doesNotMatch(app.renderHSPitchBuilder(null),/id="rb-hs-build-position"/);
 app.findHSPitchPlayer();assert.equal(app.UI.hsLookupFailures,1);
 assert.doesNotMatch(app.renderHSPitchBuilder(null),/id="rb-hs-build-position"/);
 app.findHSPitchPlayer();assert.equal(app.UI.hsLookupFailures,2);
 assert.match(app.renderHSPitchBuilder(null),/id="rb-hs-build-position"/);
 app.UI.hsBuildPosition='DL';app.findHSPitchPlayer();assert.equal(app.UI.hsBuildProspect,'r2');
 assert.doesNotMatch(app.renderHSPitchBuilder(null),/<option value="walkon"/);
 assert.doesNotMatch(app.renderHSPitchBuilder(null),/<select[^>]*id="rb-hs-build-player"/);
});

test('HS pitch library builds a saved editable draft without posting or silently replacing text',()=>{
 const {app,context,elements}=harness();
 app.DB.recruitingStage='hs';
 Object.assign(app.DB.prospects.r1,{commitTeam:'',values:{proPotential:1,winning:.8,coach:.6}});
 const library=context.NZCFLHSPitchLibrary.clean({paragraphs:{proPotential:'I promise you will be drafted.',winning:'I promise two winning seasons.',coach:'I promise to coach you throughout your career.'}});
 Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
 app.UI.submitTargetId='r1';
 elements['rb-sheet-text']={value:'',focus(){}};elements['rb-submit-error']={textContent:''};
 app.buildHSPitchDraft();
 const draft=elements['rb-sheet-text'].value;
 assert.match(draft,/Michigan State offers #1 Jordan Able/);
 assert.match(draft,/Scholarship\n\nPro Potential:/);
 assert.equal(app.readOfferDraft().text,draft);
 assert.equal(app.parseOfferSheet(draft).rank,1);
 assert.equal(app.extractPromises(draft).length,3);
 context.window.confirm=()=>false;
 elements['rb-sheet-text'].value='My personalized pitch';
 app.buildHSPitchDraft();
 assert.equal(elements['rb-sheet-text'].value,'My personalized pitch');
 context.window.confirm=()=>true;app.DB.prospects.r1.rank=501;app.UI.hsBuildType='walkon';app.buildHSPitchDraft();
 assert.match(elements['rb-sheet-text'].value,/\nWalk-On\n/);
 assert.match(app.renderSubmitModal(),/Build from my saved pitches/);
 assert.match(app.renderHSPitchEditor(),/Import pitch CSV/);
 app.DB.recruitingStage='cpr';
 assert.equal(app.renderHSPitchBuilder(app.DB.prospects.r1),'');
 assert.equal(app.renderHSPitchEditor(),'');
 app.setSession({discordId:'different',team:'Michigan State'});
 assert.equal(app.currentHSPitches().library,null);
});

test('explicit promise lists replace inline promises in existing offers and promise exports', () => {
  const {app}=harness();
  const inline='Coach\nI promise to be your coach for every game you play.\nPrestige/Winning\nI promise you a season of 8 wins or more, and a bowl appearance.';
  const expected=['No Coaching Changes','At Least One 8+ Win Season','At Least Bowl One Appearance'];
  const text=inline+'\n\nPromises:\n'+expected.map(p=>'- '+p).join('\n');
  assert.deepEqual(Array.from(app.extractPromises(text),p=>p.text),expected);
  const offer={team:'Boise State',text,promises:[{text:'I promise an outdated inline promise.'}]};
  assert.deepEqual(Array.from(app.cleanDisplayPromises(offer),p=>p.text),expected);
  app.DB.offersByProspect.r1=[offer];
  assert.deepEqual(Array.from(app.parseCsvRows(app.buildPromiseArchive())[1].slice(3)),expected);
  const formatted=text.replace('Promises:','### **Promises:**').replace(/^- /gm,'1. ').replace(/\n/g,'\r\n');
  assert.deepEqual(Array.from(app.extractPromises(formatted),p=>p.text),expected);
  assert.equal(app.extractPromises(inline+'\nPromises:\nWe care about your future.').length,2);
  assert.equal(app.extractPromises(inline+'\nThese promises:\n- Not an explicit heading').length,2);
  assert.deepEqual(Array.from(app.extractPromises(text+'\nVisits:\n- Week 1'),p=>p.text),expected);
});

test('starred promises override casual promise wording in the same paragraph, including stored offers', () => {
  const {app}=harness();
  const text='Playing Time: Here at LSU, we promise you that you will have a lot of playing time. Our position needs work. *I promise you will start right away*';
  const promises=app.extractPromises(text);
  assert.equal(promises.length,1);
  assert.equal(promises[0].text,'I promise you will start right away');
  assert.equal(app.cleanDisplayPromises({text,promises:[{text:'we promise you that you will have a lot of playing time.'}]}).length,1);
  assert.equal(app.cleanDisplayPromises({text,promises:[]})[0].text,promises[0].text);
  assert.equal(app.extractPromises(text+'\n\nI promise we will keep our coach.').length,2);
});

// Skip retry delays, but let resolved fetch promises settle and cancel their
// timeout before the next timer fires, just as they would in the browser.
function useFastTimers(context){
  context.setTimeout=fn=>setTimeout(fn,0);
  context.clearTimeout=clearTimeout;
}

test('CPR board reads recover from temporary HTML responses without writing', async () => {
  const {app,context}=harness();
  useFastTimers(context);
  let requests=0;
  context.fetch=async (url,options)=>{
    assert.equal(options.method,undefined);
    requests++;
    if(requests===1)return {ok:true,json:async()=>{throw Error('Unexpected token <');}};
    return {ok:true,json:async()=>({state:{recruitingStage:'cpr'}})};
  };
  assert.equal((await app.readCprBoard()).state.recruitingStage,'cpr');
  assert.equal(requests,2);
});


test('floating submit appears only after the original passes above the viewport and reuses its action', () => {
  const {app,context,elements}=harness();
  let callback, disconnected=false, opened=0;
  context.window.IntersectionObserver=class {
    constructor(fn){callback=fn;}
    observe(){}
    disconnect(){disconnected=true;}
  };
  const original=elements['rb-open-submit']=element();
  original.getBoundingClientRect=()=>({bottom:100});
  original.onclick=()=>opened++;
  const floating=elements['rb-floating-submit']=element();
  const button=elements['rb-floating-submit-button']=element();
  app.bindFloatingSubmit();
  assert.equal(floating.hidden,true);
  callback([{target:original,boundingClientRect:{bottom:-1}}]);
  assert.equal(floating.hidden,false);
  button.onclick();
  assert.equal(opened,1);
  callback([{target:original,boundingClientRect:{bottom:20}}]);
  assert.equal(floating.hidden,true);
  delete elements['rb-floating-submit'];
  app.bindFloatingSubmit();
  assert.equal(disconnected,true);
});


test('offer confirmation countdown and dismissal preserve the open submission form', () => {
  const {app,context,elements}=harness();
  const input=elements['rb-sheet-text']=element();
  input.value='My next offer draft';
  const name=elements['rb-cpr-offer-name']=element(); name.value='Derrick Miller';
  const position=elements['rb-cpr-offer-position']=element(); position.value='WR';
  elements['rb-summary-text']=element();
  let removed=false, tick;
  elements['rb-summary-banner']={remove(){removed=true;}};
  context.setTimeout=fn=>{tick=fn;return 1;};
  Object.defineProperty(elements['rb-app'],'innerHTML',{set(){throw Error('Countdown must not redraw the page');}});
  app.UI.showSubmitModal=true;
  app.UI.lastSummary={matched:1,dismissAt:Date.now()+6000};
  app.scheduleSummaryCountdown();
  tick();
  assert.match(elements['rb-summary-text'].textContent,/Offer submitted/);
  app.UI.lastSummary.dismissAt=Date.now()-1;
  tick();
  assert.equal(removed,true);
  assert.equal(app.UI.lastSummary,null);
  assert.equal(input.value,'My next offer draft');
  assert.equal(name.value,'Derrick Miller');
  assert.equal(position.value,'WR');
  assert.equal(app.UI.showSubmitModal,true);
  app.UI.lastSummary={matched:1};
  app.dismissSummaryBanner();
  assert.equal(input.value,'My next offer draft');
});


test('quick walk-on offers use the exact format and only existing eligible CPR threads', async () => {
  const {app}=harness();
  app.DB.recruitingStage='cpr'; app.clearRecruitingBoard();
  app.loadClassData('Name,Pos,Team,Ovr,Pot\nTop K,K,FA,70,75\nK. J. Thompson,K,FA,60,65');
  app.releaseSingleStageBoard(); app.DB.offersLocked=false;
  const p=app.DB.prospects.r2;
  assert.equal(app.canQuickOfferWalkon(p),true);
  assert.match(app.renderProspectBoardCard('r2'),/data-quick-walkon="r2"/);
  app.UI.prospectId='r2';
  assert.match(app.renderProspectDetail(),/data-quick-walkon="r2"/);
  assert.equal(app.renderQuickWalkon(app.DB.prospects.r1),'');
  app.DB.offersByProspect.r2=[{team:'Alabama',text:'Alabama offers K K. J. Thompson\n\nScholarship'}];
  assert.equal(app.canQuickOfferWalkon(p),false);
  app.DB.offersByProspect.r2[0].rescinded=true;
  assert.equal(app.canQuickOfferWalkon(p),true);
  app.DB.offersByProspect.r2=[];
  p.commitTeam='Alabama'; assert.equal(app.canQuickOfferWalkon(p),false); p.commitTeam='';
  app.requestQuickWalkon('r2');
  assert.equal(app.UI.pendingQuickWalkon,'r2');
  assert.equal(app.DB.offersByProspect.r2.length,0);
  assert.match(app.renderQuickWalkonConfirm(),/Submit walk-on offer\?/);
  assert.match(app.renderQuickWalkonConfirm(),/Michigan State offers K K. J. Thompson/);
  app.UI.pendingQuickWalkon=null;
  await app.quickOfferWalkon('r2');
  assert.equal(app.DB.offersByProspect.r2.length,1);
  assert.equal(app.DB.offersByProspect.r2[0].text,'Michigan State offers K K. J. Thompson\n\nWalk-On');
  assert.equal(app.canQuickOfferWalkon(p),false);
  await app.quickOfferWalkon('r2');
  assert.equal(app.DB.offersByProspect.r2.length,1);
  assert.equal(app.DB.threads.length,2);
});


test('quick HS walk-ons confirm a numbered offer, preserve unrelated drafts, and surface server eligibility changes',async()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 Object.assign(app.DB.prospects.r2,{rank:596,name:'Patrick Mays'});
 context.window.location.protocol='https:';context.AbortController=AbortController;context.crypto=require('node:crypto').webcrypto;
 app.UI.submitTargetId='r3';elements['rb-sheet-text']={value:'Keep my separate draft'};app.captureOfferDraft();
 app.UI.hsVisitsDirty=true;app.UI.hsVisits={campus:true,week:'12'};
 assert.equal(app.canQuickOfferWalkon(app.DB.prospects.r2),true);
 app.DB.offersByProspect.r2=[{team:'USC',text:'Scholarship'}];assert.equal(app.canQuickOfferWalkon(app.DB.prospects.r2),true);
 assert.match(app.renderProspectBoardCard('r2'),/SCHOLARSHIP RECRUIT/);assert.match(app.renderQuickWalkon(app.DB.prospects.r2),/data-quick-walkon="r2"/);
 app.DB.offersByProspect.r2[0].rescinded=true;assert.equal(app.canQuickOfferWalkon(app.DB.prospects.r2),true);
 app.DB.offersByProspect.r2[0].rescinded=false;
 app.requestQuickWalkon('r2');assert.match(app.renderQuickWalkonConfirm(),/Michigan State offers #596 Patrick Mays/);
 let sent;
 context.fetch=async(url,options)=>{sent=JSON.parse(options.body);assert.equal(url,'/api/offers/high-school');return {ok:true,json:async()=>({ok:true,prospectId:'r2',offer:{id:'saved',team:'Michigan State',text:sent.text,offerType:'walkon'}})};};
 app.UI.pendingQuickWalkon=null;await app.quickOfferWalkon('r2');
 assert.equal(sent.prospectId,'r2');assert.equal(sent.quick,true);assert.equal(sent.text,'Michigan State offers #596 Patrick Mays\nWalk-On');
 assert.deepEqual(sent.promises,[]);assert.equal(app.UI.submitTargetId,'r3');assert.equal(app.UI.hsVisitsDirty,true);
 assert.equal(app.readOfferDraft().text,'Keep my separate draft');assert.equal(app.canQuickOfferWalkon(app.DB.prospects.r2),false);
 app.DB.offersByProspect.r2=[];
 context.fetch=async()=>({ok:false,status:409,json:async()=>({ok:false,error:'This player has committed.'})});
 await app.quickOfferWalkon('r2');assert.match(app.UI.lastSummary.errorText,/committed/);assert.equal(app.UI.submitting,false);
 app.DB.prospects.r2.rank=500;assert.equal(app.canQuickOfferWalkon(app.DB.prospects.r2),false);
});

test('Edit Header offers the number-only repair even after commitment and posts the narrow correction action',async()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='hs';
 const p=app.DB.prospects.r2;Object.assign(p,{rank:596,commitTeam:'Michigan State'});
 const offer={id:'missing',team:'Michigan State',text:'Michigan State offers Morgan Baker\nWalk-On\n\nOriginal pitch.'};
 app.DB.offersByProspect.r2=[offer];app.DB.offersLocked=true;
 assert.match(app.renderOfferAmendments(offer,p),/Edit offer header/);
 app.openHeaderEdit('r2','missing');const html=app.renderHeaderEditModal();
 assert.match(html,/Fix missing number/);assert.match(html,/offers #596 Morgan Baker/);assert.match(html,/readonly/);assert.doesNotMatch(html,/id="rb-save-header-edit"/);
 elements['rb-fix-header-number']={};app.bindEvents();
 let sent;context.fetch=async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,state:{...app.DB,offersByProspect:{r2:[{...offer,text:offer.text.replace('offers Morgan','offers #596 Morgan')}]}}})};};
 await elements['rb-fix-header-number'].onclick();
 assert.equal(sent.action,'fix-number');assert.equal(sent.expectedText,offer.text);assert.equal(app.UI.headerEdit,null);
 assert.doesNotMatch(app.renderOfferAmendments(app.DB.offersByProspect.r2[0],p),/Edit offer header/);
});

test('relative overall rules save without a number and use lowest commit in the browser', () => {
 const {app,elements}=harness();
 app.DB.recruitingStage='cpr';
 elements['rb-cond-overall-mode']={value:'atMostCommit'};
 elements['rb-cond-count']={value:'2'};
 const draft=app.readRescindRuleForm('rb-cond',true);
 assert.equal(draft.overallMode,'atMostCommit');
 assert.equal(draft.overallValue,'');
 assert.equal(app.validateRescindRuleDraft(draft), '');
 assert.match(app.renderRescindFilterFields('rb-cond',true),/belowCommit/);
 assert.doesNotMatch(app.renderRescindFilterFields('rb-mass',false),/belowCommit/);
 app.DB.prospects={};app.DB.offersByProspect={};
 for(const [id,ovr,committed] of [['a',60,true],['b',55,true],['c',54,false],['d',55,false],['e',56,false]]){
  app.DB.prospects[id]={id,name:id,position:'P',rating:ovr+'/75',commitTeam:committed?'Michigan State':''};
  app.DB.offersByProspect[id]=[{id,team:'Michigan State',text:'Scholarship'}];
 }
 app.DB.conditionalRescinds=[{...draft,enabled:true,team:'Michigan State',positions:['P']}];
 app.applyConditionalRescinds();
 assert.equal(app.DB.offersByProspect.c[0].rescinded,true);
 assert.equal(app.DB.offersByProspect.d[0].rescinded,true);
 assert.equal(!!app.DB.offersByProspect.e[0].rescinded,false);
});


test('explicit Promise labels are extracted from existing ASU-style pitches', () => {
 const {app}=harness();
 const text="ASU offers Dewayne Mustipher\nScholarship\n\nLocation:\n\nTempe has a great atmosphere. Promise: You’ll help us win 5+ home games.\n\nPlaying Time:\n\nWe need experienced players. Promise: I’ll make you the starter for the next two seasons\n\nCoach:\n\nWe develop players. Promise: I'll coach for you, your whole career and sign a contract extension";
 const promises=app.cleanDisplayPromises({text,promises:[]});
 assert.equal(promises.length,3);
 assert.deepEqual(Array.from(promises,p=>p.title),['Location','Playing Time','Coach']);
 assert.match(promises[1].text,/starter for the next two seasons/);
});

test('offer drafts survive redraws and refreshes, are isolated by player, and clear after confirmed submission', async () => {
 const storage=new Map();
 const wire=h=>{h.context.window.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};};
 const h=harness();wire(h);const {app,elements}=h;
 app.DB.recruitingStage='cpr';app.UI.submitTargetId=null;
 elements['rb-sheet-text']={value:'Michigan State offers Low S\nWalk-On'};
 elements['rb-cpr-offer-name']={value:'Low S'};
 elements['rb-cpr-offer-position']={value:'S'};
 app.captureOfferDraft();
 assert.match(app.renderSubmitModal(),/Michigan State offers Low S/);
 const next=harness();wire(next);next.app.DB.recruitingStage='cpr';
 assert.equal(next.app.readOfferDraft().text,elements['rb-sheet-text'].value);
 next.app.UI.submitTargetId='another';assert.equal(next.app.readOfferDraft().text,undefined);
 app.clearRecruitingBoard();app.DB.recruitingStage='cpr';
 app.loadClassData('Name,Pos,Team,Ovr,Pot\nTop S,S,FA,40,60\nLow S,S,FA,29,45');
 app.releaseSingleStageBoard();app.DB.offersLocked=false;
 await app.submitCprOffer(elements['rb-sheet-text'].value);
 assert.equal(storage.has(app.offerDraftKey()),false);
 assert.equal(app.DB.offersByProspect.r2.length,1);
});


test('submitting applies fresh server state and retries version conflicts without losing other offers', async () => {
 const {app,context,elements}=harness();
 app.DB.recruitingStage='cpr';app.clearRecruitingBoard();
 app.loadClassData('Name,Pos,Team,Ovr,Pot\nTop S,S,FA,40,60\nLow S,S,FA,29,45');
 app.releaseSingleStageBoard();app.DB.offersLocked=false;
 elements['rb-submit-error']=element();
 context.window.location.protocol='https:';
 useFastTimers(context);
 let remote=JSON.parse(JSON.stringify(app.leagueStatePayload())); remote.updatedAt=1;
 remote.offersByProspect.r1=[{id:'other',team:'Alabama',text:'Scholarship'}];
 let writes=0;
 context.fetch=async (url,opts)=>{
  if(opts.method!=='PUT')return {ok:true,json:async()=>({state:structuredClone(remote)})};
  const incoming=JSON.parse(opts.body);
  writes++;
  assert.equal(incoming.state.offersByProspect.r1[0].id,'other');
  if(writes===1){remote.updatedAt=2;remote.offersByProspect.r1.push({id:'new',team:'LSU',text:'Scholarship'});return {ok:false,status:409,json:async()=>({ok:false,error:'Concurrent update'})};}
  assert.equal(incoming.expectedUpdatedAt,2);
  assert.equal(incoming.state.offersByProspect.r1.length,2);
  remote=incoming.state;remote.updatedAt=3;
  return {ok:true,json:async()=>({ok:true,state:remote})};
 };
 await app.submitCprOffer('Michigan State offers S Low S\n\nWalk-On');
 assert.equal(writes,2);
 assert.equal(app.DB.offersByProspect.r1.length,2);
 assert.equal(app.DB.offersByProspect.r2.length,1);
 assert.equal(elements['rb-submit-error'].textContent,undefined);
});

test('backup settings restored and offer form scrolls within the viewport',()=>{
 const {app}=harness();
 app.setSession({accessLevel:'moderator',team:'Michigan State'});
 const settings=app.renderClassSetup();
 assert.match(settings,/rb-run-backup/);assert.match(settings,/rb-refresh-backup/);
 assert.match(app.renderSubmitModal(),/max-height:calc\(100dvh - 32px\);overflow-y:auto/);
 const p={id:'r1',name:'One',position:'P'};
 app.DB.offersLocked=false;
 assert.match(app.renderOfferAmendments({id:'o',team:'Michigan State',text:'Walk-On'},p),/Upgrade to scholarship/);
 assert.doesNotMatch(app.renderOfferAmendments({id:'o',team:'Alabama',text:'Walk-On'},p),/Upgrade/);
});

test('a lost save response is recovered using the same offer ID without posting twice', async () => {
 const {app,context,elements}=harness();
 app.DB.recruitingStage='cpr';app.clearRecruitingBoard();
 app.loadClassData('Name,Pos,Team,Ovr,Pot\nTop S,S,FA,40,60\nLow S,S,FA,29,45');
 app.releaseSingleStageBoard();app.DB.offersLocked=false;
 elements['rb-submit-error']=element();context.window.location.protocol='https:';
 useFastTimers(context);
 let remote=JSON.parse(JSON.stringify(app.leagueStatePayload()));remote.updatedAt=1;
 let writes=0;
 context.fetch=async (url,opts)=>{
  if(opts.method!=='PUT')return {ok:true,json:async()=>({state:structuredClone(remote)})};
  writes++;remote=JSON.parse(opts.body).state;remote.updatedAt=2;
  return {ok:true,json:async()=>{throw Error('Connection interrupted');}};
 };
 await app.submitCprOffer('Michigan State offers S Low S\n\nWalk-On');
 assert.equal(writes,1);assert.equal(app.DB.offersByProspect.r2.length,1);
 assert.equal(app.DB.offersByProspect.r2[0].id,remote.offersByProspect.r2[0].id);
 assert.equal(app.UI.lastSummary.matched,1);
});

test('CPR submission retries an interrupted confirmation with the same request ID and stops on a locked response',async()=>{
 const {app,context,elements}=harness();
 app.DB.recruitingStage='cpr';app.DB.offersLocked=false;app.UI.strongStorage=true;
 context.window.location.protocol='https:';context.crypto=require('node:crypto').webcrypto;
 useFastTimers(context);
 elements['rb-submit-error']=element();
 const text='Michigan State offers WR Morgan Baker\n\nScholarship';
 const requests=[];
 context.fetch=async(url,options)=>{
   if(url!=='/api/offers/submit')throw Error('Unexpected URL');
   const body=JSON.parse(options.body);
   requests.push(body);
   if(body.prospectId==='r3')return {ok:false,status:403,json:async()=>({ok:false,error:'Offers are locked.'})};
   if(requests.length===1)return {ok:true,status:200,json:async()=>{throw TypeError('Connection interrupted');}};
   const offer={id:'o_'+body.requestId,team:'Michigan State',text:body.text};
   return {ok:true,status:200,json:async()=>({ok:true,offer,prospect:app.DB.prospects.r2})};
 };
 app.UI.submitTargetId='r2';
 await app.submitCprOffer(text);
 assert.equal(requests.length,2);
 assert.ok(requests[0].requestId);assert.deepEqual(requests[1],requests[0]);
 assert.equal(app.DB.offersByProspect.r2.length,1);
 assert.equal(app.DB.offersByProspect.r2[0].id,'o_'+requests[0].requestId);
 assert.equal(app.UI.lastSummary.matched,1);
 app.UI.submitTargetId='r3';
 await app.submitCprOffer('Michigan State offers RB Casey Cole\n\nScholarship');
 assert.equal(requests.length,3);
 assert.match(elements['rb-submit-error'].textContent,/locked/);
 assert.equal(app.DB.offersByProspect.r3?.length || 0,0);
});


test('own offer types have filters and compact upgrade while player pages retain full action',()=>{
 const {app}=harness();
 app.DB.recruitingStage='cpr';app.DB.offersLocked=false;
 const p=app.DB.prospects.r1;p.commitTeam='';
 const o={id:'walk',team:'Michigan State',text:'Michigan State offers '+p.position+' '+p.name+'\n\nWalk-On'};
 app.DB.offersByProspect.r1=[o];
 const html=app.renderMyOffers();
 assert.match(html,/data-own-type-kind="offers"/);
 assert.match(html,/data-own-offer-type="walkon"/);
 assert.match(html,/class="rb-tag rb-own-offer-type\b[^"]*"[^>]*>Walk-On/);
 assert.match(html,/>Upgrade<\/button>/);
 assert.doesNotMatch(html,/>Upgrade to scholarship<\/button>/);
 app.UI.prospectId=p.id;
 assert.match(app.renderProspectDetail(),/>Upgrade to scholarship<\/button>/);
 p.commitTeam='Michigan State';
 const commits=app.renderCommitsForTeam('Michigan State','My commits');
 assert.match(commits,/data-own-type-kind="commits"/);
 assert.match(commits,/data-own-offer-type="walkon"/);
 o.text='Scholarship';
 assert.match(app.renderCommitsForTeam('Michigan State','My commits'),/data-own-offer-type="scholarship"/);
});


test('only plain walk-ons get an optional pitch and locking an open dialog blocks both upgrades and restorations',async()=>{
 const {app,context,elements}=harness();
 app.setReady();app.UI.view='myoffers';app.DB.recruitingStage='hs';app.DB.offersLocked=false;
 const o={id:'walk',team:'Michigan State',text:'Michigan State offers #702 Morgan Baker\nWalk-On\n\nCoach Visit'};
 app.DB.prospects.r2.rank=702;app.DB.offersByProspect.r2=[o];
 const html=()=>elements['rb-app'].innerHTML;
 let calls=0;context.fetch=url=>{if(url.startsWith('/api/offers/'))calls++;throw Error('Offline');};
 await app.amendOwnOffer('r2','walk','upgrade');
 assert.match(html(),/textarea id="rb-upgrade-pitch"/);
 app.UI.pendingUpgrade.pitch='One <two> & three';
 app.DB.offersLocked=true;app.render();
 assert.match(html(),/id="rb-confirm-upgrade" disabled/);
 assert.match(html(),/One &lt;two&gt; &amp; three/);
 await app.amendOwnOffer('r2','walk','upgrade',true);
 assert.equal(calls,0);
 app.UI.pendingUpgrade=null;app.DB.offersLocked=false;
 o.text+='\nThere is already a pitch.';
 await app.amendOwnOffer('r2','walk','upgrade');
 assert.doesNotMatch(html(),/textarea id="rb-upgrade-pitch"/);
 assert.match(html(),/existing pitch and visits will stay unchanged/);
 app.UI.pendingUpgrade=null;o.rescinded=true;o.rescindedAt=1;
 app.requestUnrescind('r2','walk');
 assert.match(html(),/Unrescind offer/);
 app.DB.offersLocked=true;app.render();
 assert.match(html(),/id="rb-confirm-single-rescind" disabled>Offers locked/);
 await app.confirmSingleRescind();assert.equal(calls,0);
});

test('watchlist column paste validates ranks and renders in rank order',()=>{
 const {app}=harness();app.UI.watchlistLoaded=true;app.UI.watchlistIds=['r3','r1','r2'];
 assert.deepEqual(Array.from(app.watchlistNumbers('3\n1\n1\n#2').ids),['r3','r1','r2']);
 assert.deepEqual(Array.from(app.watchlistNumbers('| **1** |\n| :---: |\n| **2** |').ids),['r1','r2']);
 assert.deepEqual(Array.from(app.watchlistNumbers('999\nnope').unknown),['999','nope']);
 const html=app.renderWatchlist();
 assert(html.indexOf('Jordan Able')<html.indexOf('Morgan Baker'));
 assert(html.indexOf('Morgan Baker')<html.indexOf('Casey Cole'));
 assert(html.includes('rb-watchlist-numbers'));
});

test('watchlist cleanup counts hidden recruits once and submits only the group confirmed by the coach',async()=>{
 const {app,context,elements}=harness();app.setReady();
 app.UI.view='watchlist';app.syncWatchlistScope();
 app.UI.watchlistLoaded=true;app.UI.watchlistIds=['r1','r2','r3'];
 app.UI.boardCommitFilter='uncommitted';
 app.DB.offersByProspect={
  r1:[{team:'Michigan State',rescinded:true,text:'Scholarship'}],
  r2:[{team:'Michigan State',rescinded:true,text:'Scholarship'}],
  r3:[{team:'USC',rescinded:true,text:'Scholarship'}]
 };
 const html=app.renderWatchlist();
 assert.match(html,/data-watchlist-bulk="cleanup"/);assert.match(html,/data-watchlist-bulk="clear"/);
 assert.deepEqual(prospectIDs(html),['r2','r3']);
 app.requestWatchlistBulk('cleanup');
 const pending=app.UI.pendingWatchlistBulk;
 assert.deepEqual(Array.from(pending.groups.committed),['r1']);
 assert.deepEqual(Array.from(pending.groups.rescinded),['r1','r2']);
 assert.deepEqual(Array.from(pending.groups.both),['r1','r2']);
 assert.match(elements['rb-app'].innerHTML,/id="rb-confirm-watchlist-bulk" disabled/);
 await app.confirmWatchlistBulk();
 assert.equal(app.UI.pendingWatchlistBulk,pending);
 pending.group='committed';
 let sent;
 context.fetch=async(url,options)=>{
  sent={url,body:JSON.parse(options.body)};
  return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,cycleKey:app.watchlistCycleKey(),ids:['r2','r3'],removed:1,version:1})};
 };
 await app.confirmWatchlistBulk();
 assert.deepEqual(sent,{url:'/api/watchlist',body:{cycleKey:app.watchlistCycleKey(),action:'cleanup',team:'Michigan State',group:'committed',ids:['r1']}});
 assert.deepEqual(Array.from(app.UI.watchlistIds),['r2','r3']);
 assert.equal(app.UI.pendingWatchlistBulk,null);
 assert.match(app.UI.lastSummary.errorText,/Removed 1 player /);
});

test('watchlist switches confirm removals and refresh matching flags after board changes',async()=>{
 const {app,context}=harness();context.window.location.protocol='https:';
 app.UI.view='watchlist';
 let loads=0,posts=0;
 const cycleKey=app.watchlistCycleKey(),autoRemove={committed:false,rescinded:false};
 context.fetch=async(url,options)=>{
  if(options.method==='POST'){
   const body=JSON.parse(options.body);
   assert.equal(body.action,'auto-remove');
   autoRemove[body.group]=body.enabled;posts++;
  }else loads++;
  const ids=loads>1?['r3']:posts?['r2','r3']:['r1','r2','r3'];
  return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,ids,autoRemove:{...autoRemove},version:loads+posts,cycleKey})};
 };
 await app.loadWatchlist();
 context.window.confirm=message=>{assert.match(message,/1 matching flag/);return false;};
 await app.setWatchlistAuto('committed',true);
 assert.equal(posts,0);assert.equal(app.UI.watchlistAuto.committed,false);
 context.window.confirm=()=>true;
 await app.setWatchlistAuto('committed',true);
 const html=app.renderWatchlist();
 assert.match(html,/data-watchlist-auto="committed" checked/);
 assert.doesNotMatch(html,/data-watchlist-auto="rescinded" checked/);
 assert.match(app.renderWatchlistFlag('r1'),/Excluded by auto-removal.*disabled/);
 app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:2,offersByProspect:{r2:[{team:'Michigan State',rescinded:true}]}});
 assert.equal(loads,1,'The disabled rule cannot request cleanup');
 app.DB.prospects.r2.commitTeam='UCLA';
 app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:3});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(loads,2);
 assert.deepEqual(Array.from(app.UI.watchlistIds),['r3']);
 context.fetch=async()=>({ok:false,json:async()=>({ok:false,error:'Save failed'})});
 await app.setWatchlistAuto('committed',false);
 assert.equal(app.UI.watchlistAuto.committed,true);
 assert.equal(app.UI.watchlistBulkSaving,false);
 assert.match(app.renderWatchlist(),/Save failed/);
});

test('watchlist flags clear immediately on stage and class changes while ordinary refreshes preserve them',async()=>{
 const {app,context}=harness();context.window.location.protocol='https:';
 let loads=0;context.fetch=async url=>{loads++;const cycleKey=new URL(url,'https://test').searchParams.get('cycleKey');return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,ids:loads===1?['r1']:[],version:loads===1?9:0,cycleKey})};};
 await app.loadWatchlist();assert.deepEqual(Array.from(app.UI.watchlistIds),['r1']);
 app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:2,offersLocked:true});
 assert.equal(loads,1);assert.deepEqual(Array.from(app.UI.watchlistIds),['r1']);
 app.UI.pendingWatchlistBulk={action:'add-many',ids:['r1']};app.UI.watchlistNumbers='1';
 app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:3,recruitingStage:'transfer',watchlistCycleId:'next-cycle'});
 assert.equal(loads,2);assert.deepEqual(Array.from(app.UI.watchlistIds),[]);assert.equal(app.UI.watchlistLoaded,false);
 assert.equal(app.UI.pendingWatchlistBulk,null);assert.equal(app.UI.watchlistNumbers,'');assert.equal(app.UI.watchlistVersion,-1);
 assert.match(app.renderWatchlistFlag('r1'),/aria-pressed="false"/);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(app.UI.watchlistLoaded,true);assert.equal(app.UI.watchlistVersion,0);
 app.UI.watchlistIds=['r1'];
 app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:4,watchlistCycleId:'new-season'});
 assert.deepEqual(Array.from(app.UI.watchlistIds),[]);assert.equal(loads,3);
 await new Promise(resolve=>setImmediate(resolve));
});

test('late watchlist loads from an older cycle cannot restore flags or replace the new cycle version',async()=>{
 const {app,context}=harness();context.window.location.protocol='https:';const requests=[];
 context.fetch=async url=>new Promise(resolve=>requests.push({url,resolve}));
 const oldLoad=app.loadWatchlist();assert.equal(requests.length,1);
 app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:2,watchlistCycleId:'new-season'});
 assert.equal(requests.length,2);
 const reply=(request,ids,version)=>request.resolve({ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,ids,version,cycleKey:new URL(request.url,'https://test').searchParams.get('cycleKey')})});
 reply(requests[1],[],0);await new Promise(resolve=>setImmediate(resolve));
 reply(requests[0],['r1'],999);await oldLoad;
 assert.deepEqual(Array.from(app.UI.watchlistIds),[]);assert.equal(app.UI.watchlistVersion,0);assert.equal(app.UI.watchlistLoaded,true);
});

test('late single and bulk watchlist saves cannot carry reused recruit numbers into the next cycle',async()=>{
 for(const bulk of [false,true]){
  const {app,context}=harness();context.window.location.protocol='https:';let finish,oldCycle;
  context.fetch=async(url,options={})=>{
   if(options.method==='POST'){
    oldCycle=JSON.parse(options.body).cycleKey;
    return new Promise(resolve=>{finish=resolve;});
   }
   return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,ids:[],version:0,cycleKey:new URL(url,'https://test').searchParams.get('cycleKey')})};
  };
  await app.loadWatchlist();
  app.UI.pendingWatchlistBulk={action:'add-many',ids:['r1'],count:1};
  const save=bulk?app.confirmWatchlistBulk():app.toggleWatchlist('r1');
  assert.equal(oldCycle,app.watchlistCycleKey());
  app.mergeLeagueState({...app.leagueStatePayload(),updatedAt:2,watchlistCycleId:'next-season'});
  await new Promise(resolve=>setImmediate(resolve));
  finish({ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,ids:['r1'],version:99,cycleKey:oldCycle})});await save;
  assert.deepEqual(Array.from(app.UI.watchlistIds),[]);assert.equal(app.UI.watchlistVersion,0);
  assert.equal(app.UI.watchlistBulkSaving,false);assert.equal(app.UI.pendingWatchlistBulk,null);
 }
});


test('HS pasted top-500 offer submits scholarship with current edited body',async()=>{
 const {app,context,elements}=harness();
 context.AbortController=AbortController;context.crypto=require('node:crypto').webcrypto;
 app.DB.recruitingStage='hs';app.UI.submitTargetId='r2';app.UI.showSubmitModal=true;
 Object.assign(app.UI,{hsLookupFailures:2,hsBuildPosition:'WR',hsBuildName:'Morgan Baker',hsBuildProspect:'r2',hsLookupError:'Previous lookup error'});
 elements['rb-sheet-text']=element();elements['rb-sheet-text'].value='Michigan State offers #2 Morgan Baker\n\nWalk-On\n\nMy latest edited promise.';
 let sent;
 context.fetch=async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,prospectId:'r2',offer:{id:'test',team:'Michigan State',text:sent.text}})};};
 await app.submitHighSchoolOffer(elements['rb-sheet-text'].value);
 assert(sent.text.includes('Scholarship'));assert(!sent.text.includes('Walk-On'));assert(sent.text.includes('My latest edited promise.'));
 assert.equal(app.UI.hsLookupFailures,0);assert.equal(app.UI.hsBuildPosition,'');assert.equal(app.UI.hsBuildName,'');assert.equal(app.UI.hsBuildProspect,null);
 assert(!app.renderHSPitchBuilder().includes('Position (to distinguish matching names)'));
});
function visitDraftFixture(text='Michigan State offers #2 Morgan Baker\n\nScholarship\n\nCampus Visit\n\nTradition:\nMy unchanged custom pitch.'){
 const h=harness(),{app,context,elements}=h;
 context.AbortController=AbortController;context.crypto=require('node:crypto').webcrypto;
 app.DB.recruitingStage='hs';app.DB.currentWeek=12;app.UI.submitTargetId='r2';app.UI.showSubmitModal=true;
 elements['rb-sheet-text']={value:text,focus(){}};elements['rb-submit-error']={textContent:''};
 app.captureOfferDraft();const visits=app.hsBuilderVisits(app.DB.prospects.r2);
 elements['rb-hs-visit-week']={value:visits.week};elements['rb-hs-visit-opponent']={value:visits.opponent};
 app.bindHSPitches();
 let sent;
 context.fetch=async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,prospectId:'r2',offer:{id:'saved',team:'Michigan State',text:sent.text}})};};
 return {...h,sent:()=>sent};
}
test('blank and week 12 visits build an editable draft and only Post offer submits the final edits',async()=>{
 for(const week of ['', '12']){
  const h=visitDraftFixture(''),{app,context,elements}=h;
  context.window.location.protocol='https:';app.UI.leagueVerified=true;app.UI.strongStorage=true;
  const library=context.NZCFLHSPitchLibrary.clean({paragraphs:{tradition:'Our tradition.',campus:'Our campus.',coach:'Our coach.'}});
  Object.assign(app.currentHSPitches(),{loaded:true,library,draft:library});
  app.DB.prospects.r2.values={tradition:1,campus:.8,coach:.6};
  Object.assign(app.UI.hsVisits,{coach:true,campus:true,week});
  elements['rb-hs-visit-week'].value=week;
  elements['rb-build-hs-pitch']={};elements['rb-submit-sheet-btn']={};
  elements['rb-hs-pitch-builder']={open:true};
  app.bindEvents();
  elements['rb-build-hs-pitch'].onclick();
  assert.equal(elements['rb-submit-error'].textContent,'');
  assert.match(elements['rb-sheet-text'].value,/Coach Visit/);
  assert.ok(elements['rb-sheet-text'].value.includes('Campus Visit'+(week?' Week 12':'')+'\n\n'));
  assert.equal(elements['rb-hs-pitch-builder'].open,false);
  assert.equal(app.UI.showSubmitModal,true);
  assert.equal(h.sent(),undefined,'Building must not post an offer.');
  assert.equal(app.DB.offersByProspect.r2,undefined);
  elements['rb-sheet-text'].value=elements['rb-sheet-text'].value.replace('Our coach.','My personalized promise.');
  elements['rb-sheet-text'].oninput();
  assert.equal(h.sent(),undefined,'Editing must not post an offer.');
  assert.match(app.readOfferDraft().text,/My personalized promise/);
  await elements['rb-submit-sheet-btn'].onclick();
  assert.match(h.sent().text,/My personalized promise/);
  assert.doesNotMatch(h.sent().text,/Our coach/);
  assert.equal(app.UI.showSubmitModal,false);
  assert.equal(app.UI.submitting,false);
 }
});
test('Post offer uses the visible week 12 without requiring Apply visits or rebuilding the pitch',async()=>{
 for(const inputEvent of [true,false]){
  const h=visitDraftFixture(),{app,elements}=h;
  elements['rb-submit-error'].textContent='Enter the campus visit week';
  elements['rb-hs-visit-week'].value='12';if(inputEvent)elements['rb-hs-visit-week'].oninput();
  if(inputEvent)assert.equal(elements['rb-submit-error'].textContent,'');
  await app.submitHighSchoolOffer(elements['rb-sheet-text'].value);
  assert.match(h.sent().text,/Campus Visit Week 12\n\nTradition:/);
  assert.ok(h.sent().text.endsWith('My unchanged custom pitch.'));
  assert.equal(app.UI.hsVisitsDirty,false);
 }
});
test('generic campus visits post after the current week without absorbing the next pitch heading',async()=>{
 const h=visitDraftFixture(),{app,elements}=h;app.DB.currentWeek=15;
 const before=elements['rb-sheet-text'].value;
 assert.match(app.renderHSPitchBuilder(app.DB.prospects.r2),/Week \(optional\)/);
 assert.match(app.renderHSPitchBuilder(app.DB.prospects.r2),/generic campus visit/);
 await app.submitHighSchoolOffer(before);
 assert.equal(h.sent().text,before);
 const visits=app.parseOfferSheet(h.sent().text).visits;
 assert.equal(visits.campus,true);assert.equal(visits.campusLabel,'');
 const summary=app.renderProspectVisits([{team:'Michigan State',text:before}]);
 assert.match(summary,/Generic<\/strong>/);assert.doesNotMatch(summary,/title="Tradition/);
});
test('visits typed directly into the offer remain authoritative when builder controls are unchanged',async()=>{
 const text='Michigan State offers #2 Morgan Baker\n\nScholarship\n\nCampus Visit Week 12\n\nMy original pitch.';
 const h=visitDraftFixture(text),{app,elements}=h;
 elements['rb-sheet-text'].value=text.replace('Week 12','Week 13');app.captureOfferDraft();
 await app.submitHighSchoolOffer(elements['rb-sheet-text'].value);
 assert.match(h.sent().text,/Campus Visit Week 13/);
});
test('generic visit controls support opponent-only visits and reject invalid number input',()=>{
 const {app,elements}=visitDraftFixture();
 elements['rb-hs-visit-opponent'].value='USC';elements['rb-hs-visit-opponent'].oninput();
 app.applyHSVisits();assert.match(elements['rb-sheet-text'].value,/Campus Visit vs\. USC\n\nTradition:/);
 elements['rb-hs-visit-week'].validity={badInput:true};
 const before=elements['rb-sheet-text'].value;app.applyHSVisits();
 assert.match(elements['rb-submit-error'].textContent,/between 1 and 99/);assert.equal(elements['rb-sheet-text'].value,before);
});
test('generic campus visit edit stays enabled and a future scheduled week can be cleared',async()=>{
 const {app}=harness();app.DB.recruitingStage='hs';app.DB.currentWeek=12;
 app.DB.offersByProspect.r2=[{id:'o1',team:'Michigan State',text:'Scholarship\nCampus Visit\n\nPitch.',visits:{campus:true,campusLabel:''}}];
 app.UI.editOfferTarget={prospectId:'r2',offerId:'o1'};
 const html=app.renderEditOfferModal();assert.match(html,/Week and opponent are optional/);
 assert.doesNotMatch(html.match(/<input[^>]+id="rb-edit-campus-label"[^>]*>/)[0],/disabled/);
 const o=app.DB.offersByProspect.r2[0];o.visits.campusLabel='Week 12';o.text='Scholarship\nCampus Visit Week 12\n\nPitch.';
 await app.saveOfferEdit({campus:true,coach:false,campusLabel:''},{campus:true});
 assert.equal(o.visits.campus,true);assert.equal(o.visits.campusLabel,'');assert.match(o.text,/Campus Visit\n\nPitch\./);
});
test('request timeout covers a stalled response body',async()=>{
 const {app,context}=harness();context.AbortController=AbortController;context.setTimeout=setTimeout;context.clearTimeout=clearTimeout;
 context.fetch=async()=>({ok:true,json:()=>new Promise(()=>{})});
 await assert.rejects(app.offerRequest('/api/auth/me',{},5,'Connection timed out.'),/Connection timed out/);
});


for(const modal of ['submit','rescind'])test(modal+' popup locks background and restores page position on close',()=>{
 const {app,context,elements}=harness();
 const body={style:{cssText:'',position:'',top:'',left:'',width:'',overflow:''},classList:{add(){},remove(){}}};
 context.document.body=body;context.document.documentElement={style:{overflow:'auto'}};
 context.window.scrollY=720;let restored;
 context.window.scrollTo=opts=>{restored=opts;};
 const background={inert:false,setAttribute(){this.marked=true;},hasAttribute(){return this.marked;},removeAttribute(){this.marked=false;}};
 const overlay={};let focused=false;
 const dialog={contains(){return false;},focus(){focused=true;},querySelectorAll(){return [];}};
 elements['rb-'+modal+'-overlay']=overlay;elements['rb-'+modal+'-dialog']=dialog;
 elements['rb-app'].children=[background,overlay];
 overlay.hasAttribute=()=>false;
 app.syncSubmitModalLock();
 assert.equal(body.style.position,'fixed');assert.equal(body.style.top,'-720px');assert.equal(background.inert,true);assert(focused);
 // Rebinding during an editor update must not overwrite the original position.
 context.window.scrollY=0;app.syncSubmitModalLock();
 delete elements['rb-'+modal+'-overlay'];delete elements['rb-'+modal+'-dialog'];elements['rb-app'].children=[background];
 app.syncSubmitModalLock();
 assert.equal(background.inert,false);assert.equal(context.document.documentElement.style.overflow,'auto');assert.equal(restored.top,720);
});


test('negated promise is ignored, one promise per paragraph, first three only',()=>{
 const {app}=harness();
 const text="Playing Time:\nWhile I can't promise that you will get to play this year, I promise to redshirt you as a freshman to maximize eligibility.\n\nCoach:\nI promise that I will be your coach as long as you are here.\n\nPrestige:\nI promise that we will make a bowl every year.\n\nWinning:\nI promise we will win a title.";
 const promises=app.cleanDisplayPromises({text,promises:[]});
 assert.equal(promises.length,3);assert(promises[0].text.startsWith('I promise to redshirt'));
 assert.deepEqual(Array.from(promises,p=>p.title),['Playing Time','Coach','Prestige']);
 assert.equal(app.extractPromises('I promise you will start. I promise you will win.\n\nI promise you will graduate.').length,2);
});
test('recruit detail puts own offer first and summarizes active visits',()=>{
 const {app}=harness();app.UI.prospectId='r2';
 app.DB.offersByProspect.r2=[{id:'other',team:'USC',text:'Scholarship\nOther unique pitch',visits:{campus:true,campusLabel:'Week 4 vs. UCLA'}},{id:'mine',team:'Michigan State',text:'Scholarship\nMy unique pitch',visits:{coach:true}},{id:'gone',team:'Alabama',rescinded:true,text:'Campus Visit Week 2'}];
 const html=app.renderProspectDetail();
 assert(html.indexOf('My unique pitch')<html.indexOf('Other unique pitch'));
 const summary=app.renderProspectVisits(app.DB.offersByProspect.r2);
 assert(summary.includes('Week 4 vs. UCLA'));assert(summary.includes('Coach visit'));assert(!summary.includes('Alabama'));
 assert.equal(app.DB.offersByProspect.r2[0].id,'other');
});
test('forced league refresh bypasses stale cached CPR state',async()=>{
 const {app,context}=harness();context.window.location.protocol='https:';context.AbortController=AbortController;
 app.DB.recruitingStage='cpr';app.DB.updatedAt=123;app.UI.strongStorage=true;
 let request;
 context.fetch=async(url,options)=>{
  if(url.startsWith('/api/watchlist'))return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({ok:true,ids:[],version:0,cycleKey:new URL(url,'https://test').searchParams.get('cycleKey')})};
  request={url,options};return {ok:true,status:200,json:async()=>({state:{recruitingStage:'hs',updatedAt:124},storage:'d1'})};
 };
 await app.syncLeagueState(false,{force:true});
 assert(request.url.includes('?refresh='));assert.equal(request.options.cache,'no-store');assert.equal(request.options.headers['if-none-match'],undefined);
 assert.equal(app.DB.recruitingStage,'hs');assert.equal(app.UI.leagueVerified,true);
});


test('phone resume expires suspended requests without waiting for paused timers',async()=>{
 const {app,context}=harness();let now=1000;
 context.Date=class extends Date{static now(){return now;}};
 context.AbortController=AbortController;
 context.fetch=()=>new Promise(()=>{});
 const request=app.offerRequest('/api/auth/me',{},15000,'Resume timeout');
 const rejected=assert.rejects(request,/Resume timeout/);
 now+=60000;app.expireSuspendedRequests();await rejected;
});
test('suspended offer restores its draft and campus weeks omit empty gaps',()=>{
 const {app,context,elements}=harness();const stored=new Map();
 context.window.sessionStorage={setItem:(k,v)=>stored.set(k,v),getItem:k=>stored.get(k)};
 app.UI.showSubmitModal=true;app.UI.submitTargetId='r2';
 elements['rb-sheet-text']=element();elements['rb-sheet-text'].value='My unfinished pitch';
 app.saveSuspendedOffer();app.UI.showSubmitModal=false;app.UI.submitTargetId=null;
 app.restoreSuspendedOffer();assert.equal(app.UI.showSubmitModal,true);assert.equal(app.UI.submitTargetId,'r2');assert.equal(app.readOfferDraft().text,'My unfinished pitch');
 const html=app.renderProspectVisits([{team:'USC',text:'Campus Visit Week 1'},{team:'Duke',text:'Campus Visit Week 4'}]);
 assert(html.includes('Week 1:'));assert(html.includes('Week 4:'));assert(!html.includes('Week 2:'));assert(!html.includes('Week 3:'));
});


test('opening rescind preserves expanded offers and the pre-render page position',()=>{
 const {app,context,elements}=harness();
 app.setReady();app.setSession({team:'Michigan State',discordId:'coach'});
 app.UI.view='myoffers';app.UI.pendingSingleRescind={prospectId:'p',offerId:'o'};
 app.DB.prospects={p:{id:'p',rank:100,name:'Test Recruit',position:'DL'}};
 app.DB.offersByProspect={p:[{id:'o',team:'Michigan State',text:'Scholarship'}]};
 const offer=element({'data-offer-key':'["p","o"]'});offer.open=true;
 const query=context.document.querySelectorAll;
 context.document.querySelectorAll=selector=>selector==='[data-offer-key][open]'?(offer.open?[offer]:[]):selector==='[data-offer-key]'?[offer]:query(selector);
 let html='',restored;
 context.window.scrollY=1500;
 Object.defineProperty(elements['rb-app'],'innerHTML',{get(){return html;},set(value){html=value;offer.open=false;context.window.scrollY=200;}});
 context.window.scrollTo=position=>{restored=position;};
 app.render();
 assert.equal(offer.open,true);
 assert.equal(restored.top,1500);
 assert.match(html,/id="rb-rescind-dialog"[^>]*role="dialog"/);
});

test('watchlist offer switch separates own active offers from unoffered and rescinded players',()=>{
 const {app}=harness();app.setSession({team:'Michigan State'});
 app.UI.view='watchlist';app.UI.boardCommitFilter='all';app.UI.hideMyOffers=true;
 app.DB.prospects={};app.DB.offersByProspect={};
 for(const id of ['active','none','rescinded','other'])app.DB.prospects[id]={id,name:id,rank:1,position:'DL'};
 app.DB.offersByProspect.active=[{team:'Michigan State',text:'Scholarship'}];
 app.DB.offersByProspect.rescinded=[{team:'Michigan State',rescinded:true,text:'Scholarship'}];
 app.DB.offersByProspect.other=[{team:'USC',text:'Scholarship'}];
 const thread={id:'watchlist',title:'My Watchlist',prospectIds:Object.keys(app.DB.prospects)};
 for(const [filter,expected] of [['all',['active','none','rescinded','other']],['active',['active']],['inactive',['none','rescinded','other']]]){
  app.UI.watchlistOfferFilter=filter;
  assert.deepEqual(Array.from(app.visibleBoardProspectIds(thread)),expected);
 }
 const html=app.renderThreadProspectList(thread,{watchlist:true});
 assert.match(html,/data-watchlist-offer-filter="inactive" aria-pressed="true"/);
 assert.match(html,/>Inactive<.*>All<.*>Active</);
 assert(!html.includes('rb-hide-my-offers'));
 app.UI.view='thread';
 assert.deepEqual(Array.from(app.visibleBoardProspectIds(thread)),['none','rescinded','other']);
});

test('HS watchlist recruit types classify all top-500 players and scholarship offers without requiring walk-on offers',()=>{
 const {app}=harness();app.UI.view='watchlist';app.DB.recruitingStage='hs';app.UI.boardCommitFilter='all';app.UI.watchlistLoaded=true;
 const ranks=[1,500,501,502,503,504,505];
 app.DB.prospects=Object.fromEntries(ranks.map(rank=>['r'+rank,{id:'r'+rank,rank,name:'Recruit '+rank,position:'DL'}]));
 app.UI.watchlistIds=ranks.map(rank=>'r'+rank);
 app.DB.offersByProspect={
  r500:[{team:'USC',text:'Walk-On'}],
  r501:[{team:'USC',text:'Scholarship'},{team:'Michigan State',text:'Walk-On'}],
  r503:[{team:'Michigan State',text:'Walk-On'}],
  r504:[{team:'USC',text:'Scholarship',rescinded:true}],
  r505:[{team:'Michigan State',text:'Scholarship'}]
 };
 for(const [filter,expected] of [['scholarship',['r1','r500','r501','r505']],['walkon',['r502','r503','r504']],['',ranks.map(rank=>'r'+rank)]]){
  app.UI.hsOfferTypeFilter=filter;
  const html=app.renderWatchlist();assert.deepEqual(prospectIDs(html),expected);
  assert.match(html,/aria-label="Recruit type"/);assert.doesNotMatch(html,/id="rb-offer-all-shown"/);
 }
 app.UI.hsOfferTypeFilter='scholarship';app.UI.watchlistOfferFilter='inactive';
 assert.deepEqual(prospectIDs(app.renderWatchlist()),['r1','r500']);
 app.UI.watchlistOfferFilter='active';assert.deepEqual(prospectIDs(app.renderWatchlist()),['r501','r505']);
 app.UI.watchlistOfferFilter='all';app.UI.boardOfferFilter='unoffered';
 assert.deepEqual(prospectIDs(app.renderWatchlist()),['r1']);
 app.UI.boardOfferFilter='all';app.UI.hsOfferTypeFilter='walkon';app.DB.offersByProspect.r501[0].rescinded=true;
 assert.deepEqual(prospectIDs(app.renderWatchlist()),['r501','r502','r503','r504']);
});

test('HS board offer-type filters retain their existing behavior and have no Offer all button',()=>{
 const {app}=harness();app.UI.view='thread';app.DB.recruitingStage='hs';app.UI.boardCommitFilter='all';
 app.DB.prospects={r501:{id:'r501',rank:501,name:'Both offers',position:'DL'},r502:{id:'r502',rank:502,name:'No offers',position:'DL'}};
 app.DB.offersByProspect={r501:[{team:'USC',text:'Scholarship'},{team:'Michigan State',text:'Walk-On'}]};
 const thread={id:'hs',title:'2 Star Recruiting Board',stars:2,prospectIds:['r501','r502']};
 for(const filter of ['scholarship','walkon']){
  app.UI.hsOfferTypeFilter=filter;const html=app.renderThreadProspectList(thread);
  assert.deepEqual(prospectIDs(html),['r501']);assert.match(html,/aria-label="Active offer type from any team"/);
  assert.doesNotMatch(html,/id="rb-offer-all-shown"/);
 }
 for(const stars of [3,4,5])assert.doesNotMatch(app.renderThreadProspectList({...thread,stars}),/data-hs-offer-type/);
});

test('My Offers switch partitions active, rescinded, and committed offers',()=>{
 const {app}=harness();app.setSession({team:'Michigan State'});
 app.DB.prospects={};app.DB.offersByProspect={};
 for(const [id,commitTeam,rescinded] of [['active','',false],['rescinded','',true],['own','Michigan State',false],['away','USC',false]]){
  app.DB.prospects[id]={id,name:'Recruit '+id,rank:1,position:'DL',commitTeam};
  app.DB.offersByProspect[id]=[{id:'offer-'+id,team:'Michigan State',text:'Scholarship',rescinded}];
 }
 for(const [filter,count] of [['all',4],['active',1],['inactive',3]]){
  app.UI.myOffersFilter=filter;
  const html=app.renderMyOffers();
  assert.equal((html.match(/data-my-offer-card="1"/g)||[]).length,count);
  assert.equal(html.includes('data-unrescind-offer="offer-rescinded"'),filter!=='active');
  assert.match(html,new RegExp('data-my-offers-filter="'+filter+'" aria-pressed="true"'));
  if(filter==='active')assert(!html.includes('data-search="1 #1 recruit rescinded'));
  if(filter==='inactive')assert(!html.includes('data-search="1 #1 recruit active'));
 }
 app.UI.prospectId='rescinded';
 assert.match(app.renderProspectDetail(),/data-unrescind-offer="offer-rescinded"/);
 app.DB.offersLocked=true;
 assert.doesNotMatch(app.renderMyOffers()+app.renderProspectDetail(),/data-unrescind-offer/);
 app.DB.offersLocked=false;
 app.DB.prospects.rescinded.commitTeam='USC';
 assert.doesNotMatch(app.renderMyOffers()+app.renderProspectDetail(),/data-unrescind-offer/);
 app.DB.offersByProspect={};
 assert.match(app.renderMyOffers(),/No inactive offers/);
});

test('unoffered walk-on prospect pages render in HS and CPR',()=>{
 const {app}=harness();app.setSession({team:'Michigan State'});
 for(const stage of ['hs','cpr']){
  app.DB.recruitingStage=stage;app.DB.prospects.empty={id:'empty',name:'Unoffered Walkon',position:'K',rank:800,overall:40,potential:50};
  app.UI.prospectId='empty';app.DB.offersByProspect.empty=[];
  const html=app.renderProspectDetail();assert.match(html,/No offers yet/);assert.match(html,/Unoffered Walkon/);
 }
});
test('My Commits search includes promise categories even without category words in promise text',()=>{
 const {app}=harness();app.setSession({team:'Michigan State'});
 app.DB.prospects={p:{id:'p',rank:1,name:'Test Recruit',position:'DL',commitTeam:'Michigan State'}};
 app.DB.offersByProspect={p:[{id:'o',team:'Michigan State',text:'Scholarship',templatePromises:true,promises:[{text:'I promise you will start as a junior.',title:'Playing Time',category:'playing_time'},{text:'I promise we will play near your home.',title:'Location',category:'location'}]}]};
 const html=app.renderCommitsForTeam('Michigan State');
 const search=html.match(/data-my-commit-card="1"[^>]*data-search="([^"]*)"/)[1];
 assert.match(search,/playing time/);assert.match(search,/location/);assert.match(html,/promise type/);
});

test('My Offers shows only active scholarships from other teams and composes all filters',()=>{
 const {app,context,elements}=harness();app.UI.view='myoffers';app.DB.recruitingStage='hs';
 for(const p of Object.values(app.DB.prospects)){p.rank+=500;p.commitTeam='';}
 app.DB.offersByProspect={
  r1:[{id:'mine1',team:'Michigan State',text:'Walk-On'},{team:'Alabama',text:'Scholarship'},{team:'Alabama',text:'Scholarship'},{team:'USC',text:'Scholarship',rescinded:true}],
  r2:[{id:'mine2',team:'Michigan State',text:'Scholarship'},{team:'Michigan-State',text:'Scholarship'},{team:'USC',text:'Walk-On'}],
  r3:[{id:'mine3',team:'Michigan State',text:'Scholarship'},{team:'Texas & A&M',text:'Scholarship'}]
 };
 const html=app.renderMyOffers();
 assert.match(html,/Scholarships: Alabama<\/span>/);assert.match(html,/Other scholarships: Texas &amp; A&amp;M/);
 assert.doesNotMatch(html,/(?:Other scholarships|Scholarships): (?:Michigan|USC)|Alabama, Alabama/);
 const cards=[...html.matchAll(/<div[^>]+data-my-offer-card="1"[^>]*>/g)].map(m=>element(Object.fromEntries([...m[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(a=>[a[1],a[2]]))));
 const chip=element({'data-position-filter':'offers:michigan state','data-position-bucket':'QB'});chip.querySelector=()=>null;
 const walkon=element({'data-own-type-kind':'offers','data-own-type':'walkon'});
 const all=element({'data-own-type-kind':'offers','data-own-type':''});
 const query=context.document.querySelectorAll;
 context.document.querySelectorAll=selector=>selector==='[data-my-offer-card]'?cards:selector==='[data-position-filter]'?[chip]:selector==='[data-own-type-kind]'?[walkon,all]:query(selector);
 elements['rb-other-scholarship-filter']=element();elements['rb-my-offer-search']=element();
 app.UI.otherScholarshipFilter='with';app.bindEvents();
 const visible=()=>cards.map(c=>c.style.display!=='none');
 assert.deepEqual(visible(),[true,false,true],'Saved scholarship filter applies on render.');
 walkon.onclick();assert.deepEqual(visible(),[true,false,false]);
 all.onclick();elements['rb-my-offer-search'].value='casey';elements['rb-my-offer-search'].oninput();assert.deepEqual(visible(),[false,false,true]);
 elements['rb-my-offer-search'].value='';
 app.UI.positionFilters={'offers:michigan state':{QB:true}};elements['rb-my-offer-search'].oninput();assert.deepEqual(visible(),[false,false,true]);
 app.UI.positionFilters={};elements['rb-other-scholarship-filter'].value='without';elements['rb-other-scholarship-filter'].onchange();assert.deepEqual(visible(),[false,true,false]);
 elements['rb-other-scholarship-filter'].value='';elements['rb-other-scholarship-filter'].onchange();assert.deepEqual(visible(),[true,true,true]);
});

test('client conditional rescinds keep exceptions for position and explicit target rules',()=>{
 for(const targetIds of [[],['r2','r3']]){
  const {app}=harness();
  for(const p of Object.values(app.DB.prospects)){p.position='QB';p.commitTeam=p.id==='r1'?'Michigan State':'';}
  app.DB.offersByProspect=Object.fromEntries(Object.keys(app.DB.prospects).map(id=>[id,[{id:'o-'+id,team:'Michigan State',text:'Scholarship'}]]));
  app.DB.conditionalRescinds=[{id:'rule',team:'Michigan State',enabled:true,count:1,stars:'',positions:['QB'],triggerIds:['r1'],targetIds,excludeIds:['r1','r2']}];
  const html=app.renderConditionalRescinds();
  assert.match(html,/Keep offers to \(exceptions\)/);assert.match(html,/keep: Jordan Able, Morgan Baker/);
  assert.match(html,/data-conditional-players="exclude" value="r2"/);
  assert.equal(app.applyConditionalRescinds()[0].rescinded,1);
  assert(!app.DB.offersByProspect.r1[0].rescinded);assert(!app.DB.offersByProspect.r2[0].rescinded);assert(app.DB.offersByProspect.r3[0].rescinded);
 }
});

test('Rescind Center shows current counts and saved caps independently of the offer list filters',()=>{
 const {app}=harness(),team='Michigan State';
 app.DB.prospects.r1.commitTeam=team;
 app.DB.prospects.r1.commitType='walkon';
 app.DB.prospects.r2.position='QB';
 app.DB.offersByProspect={r1:[{team,text:'Scholarship'}],r2:[{team,text:'Scholarship'}],r3:[{team,text:'Walk-On'}]};
 app.UI.myOffersFilter='inactive';
 app.DB.recruitingLimits={'michigan state':{version:2,values:{'QB-walkon':1,'all-total':9,'OL-total':3,'active-scholarship':0}}};
 const html=app.renderMyOffers();
 assert.match(html,/data-limit="QB-walkon" data-used="1"[^>]*value="1"/);
 assert.match(html,/data-limit="QB-scholarship" data-used="0"/);
 assert.match(html,/data-limit="OL-total" data-used="0"[^>]*value="3"/);
 assert.match(html,/data-limit="all-total" data-used="1"[^>]*value="9"/);
 assert.doesNotMatch(html,/data-limit="active-|active offer limits/i);
 assert.match(html,/By position and offer type · 3 saved/);
 assert.match(html,/still count toward any matching commitment total/);
 assert.equal(app.applyConditionalRescinds().length,0);
 app.DB.offersByProspect.r3=[];
 assert.equal(app.addOfferDirect('r3',team,'coach','Scholarship',[],{}).ok,true);
 assert.deepEqual(app.leagueStatePayload().recruitingLimits,app.DB.recruitingLimits);
 app.clearRecruitingBoard();
 assert.equal(Object.keys(app.leagueStatePayload().recruitingLimits).length,0);
 app.DB.recruitingStage='transfer';
 const transfer=app.renderConditionalRescinds();
 assert.match(transfer,/data-limit="QB-total"/);
 assert.doesNotMatch(transfer,/data-limit="[^"]+-walkon"/);
});

test('caps show rule-specific commitments, walk-ons and selected players without making a class cap',()=>{
 const {app}=harness(),team='Michigan State',db=app.DB;
 Object.assign(db.prospects.r1,{commitTeam:team,commitType:'walkon'});
 Object.assign(db.prospects.r2,{commitTeam:team,commitType:'scholarship'});
 db.offersByProspect={r1:[{team,text:'Walk-On'}],r2:[{team,text:'Scholarship'}],r3:[{team,text:'Scholarship'}]};
 db.recruitingLimits={'michigan state':{version:1,values:{'RB-walkon':0}}};
 db.conditionalRescinds=[
   {id:'players',team,enabled:true,triggerIds:['r1','r3'],count:9,positions:['WR'],scholarship:'scholarship',excludeIds:['r1']},
   {id:'filters',team,enabled:true,positions:['QB'],scholarship:'walkon',count:1},
   {id:'other',team:'Boise State',enabled:true,count:6},
   {id:'disabled',team,enabled:false,count:8}
 ];
 const panel=()=>app.renderConditionalRescinds().split('class="rb-card rb-limits"')[1].split('</details>')[0];
 const html=panel();
 assert.equal((html.match(/class="rb-rule-progress"/g) || []).length,2);
 assert.match(html,/2 selected.*1 \/ 9 commits.*0 of 1 scholarship · 1 of 1 walk-on/);
 assert.match(html,/data-reached="true".*QB · walk-on.*1 \/ 1 commit/);
 assert.match(html,/id="rb-set-class-caps"/);
 assert.match(html,/All<\/th><td class="rb-class-count">2<\/td>/);
 assert.doesNotMatch(html,/data-limit="all-/);
 assert.match(html,/data-limit="RB-walkon"[^>]*value="0"/);
 assert.deepEqual(db.recruitingLimits['michigan state'].values,{'RB-walkon':0});
 db.recruitingLimits['michigan state'].values['all-walkon']=0;
 assert.match(panel(),/data-limit="all-walkon" data-used="1"[^>]*value="0"/);
 assert.match(panel(),/data-limit="all-total" data-used="2"[^>]*value=""/);
 db.recruitingStage='transfer';
 assert.doesNotMatch(panel(),/rb-progress-types|data-limit="[^"]+-walkon"/);
});

test('a rule draft follows the visible trigger selection and offer types without counting a previous rescind',()=>{
 const {app,context,elements}=harness(),team='Michigan State';
 Object.assign(app.DB.prospects.r1,{commitTeam:team,commitType:'walkon'});
 app.DB.offersByProspect={r1:[{team,text:'Walk-On'}],r2:[{team,text:'Walk-On',rescinded:true},{team,text:'Scholarship'}]};
 const html=app.renderConditionalRescinds();
 assert.match(html,/Jordan Able · QB · Walk-on · Already committed to you/);
 assert.match(html,/Morgan Baker · WR · Scholarship/);
 const search={dataset:{ruleSearch:'trigger'},value:'walkon'};
 const select={dataset:{ruleSelect:'trigger',checked:'true'}};
 const rows=['Jordan Able · QB · Walk-on','Morgan Baker · WR · Scholarship'].map(textContent=>({style:{},textContent}));
 const options=rows.map((parentElement,i)=>({value:'r'+(i+1),parentElement,checked:false}));
 elements['rb-cond-count']={value:'2'};
 elements['rb-rule-preview']={};
 const progress=elements['rb-limit-rule-draft']={};
 const doc=context.document,queryAll=doc.querySelectorAll;
 doc.querySelectorAll=selector=>({
   '[data-rule-search]':[search],'[data-rule-select]':[select],'[data-rule-player-row="trigger"]':rows,
   '[data-conditional-players="trigger"]':options,'[data-conditional-players="trigger"]:checked':options.filter(el=>el.checked)
 }[selector] || queryAll(selector));
 app.bindEvents();
 search.oninput();select.onclick();
 assert.deepEqual(options.map(el=>el.checked),[true,false]);
 assert.match(progress.innerHTML,/Draft · 1 selected.*1 \/ 2 commits.*1 of 1 walk-on/);
 search.value='';search.oninput();select.onclick();
 assert.match(progress.innerHTML,/Draft · 2 selected.*0 of 1 scholarship · 1 of 1 walk-on/);
});

test('conditional rule summary refreshes restored trigger, target and exception selections',()=>{
 const {app,context,elements}=harness();
 elements['rb-cond-count']={value:'1'};elements['rb-rule-preview']={};
 const counts={trigger:{},target:{},exclude:{}};
 context.document.querySelector=selector=>{const kind=selector.match(/data-rule-count="(\w+)"/);return kind?counts[kind[1]]:null;};
 context.document.querySelectorAll=selector=>selector.includes(':checked') && !selector.includes('"target"')?[{}]:[];
 app.updateConditionalRulePreview();
 assert.equal(counts.trigger.textContent,'1 selected');assert.equal(counts.target.textContent,'Choose players');assert.equal(counts.exclude.textContent,'1 selected');
 assert.equal(elements['rb-rule-preview'].textContent,'After 1 total commitment from 1 selected recruit, rescind offers matching your filters, keeping 1 selected exception.');
});

test('closing offers saves a small command and keeps the draft if it fails',async()=>{
 const {app,context}=harness();app.setSession({accessLevel:'moderator'});app.setReady();app.UI.view='setup';
 app.DB.offersLocked=false;app.beginSettingsDraft();app.setOffersLocked(true);
 context.window.location.protocol='https:';
 let calls=0,fail=true;
 context.fetch=async(url,options)=>{
  calls++;assert.equal(url,'/api/admin/offer-window');assert.equal(options.method,'POST');
  const body=JSON.parse(options.body);assert.equal(body.locked,true);assert.equal(typeof body.classKey,'string');
  assert.ok(options.body.length<300,'No board snapshot should be uploaded');
  return fail?{ok:false,json:async()=>({error:'Try again'})}:{ok:true,json:async()=>({state:{...app.leagueStatePayload(),currentWeek:18,offersByProspect:{r2:[{id:'concurrent',team:'UCLA'}]}}})};
 };
 await app.saveSettingsChanges();assert.equal(app.hasSettingsChanges(),true);assert.match(app.UI.settingsError,/Try again/);
 fail=false;await app.saveSettingsChanges();assert.equal(calls,2);assert.equal(app.hasSettingsChanges(),false);
 assert.equal(app.DB.currentWeek,18);assert.equal(app.DB.offersByProspect.r2[0].id,'concurrent');assert.equal(app.DB.offersLocked,true);
});

test('mixed Settings saves remerge the original draft after a concurrent offer write',async()=>{
 const {app,context}=harness();app.setSession({accessLevel:'moderator'});app.setReady();app.UI.view='setup';
 app.DB.offersLocked=false;app.beginSettingsDraft();
 const live=JSON.parse(JSON.stringify(app.leagueStatePayload()));
 app.setOffersLocked(true);app.DB.currentWeek=12;context.window.location.protocol='https:';
 let puts=0,reads=0;
 context.fetch=async(url,options)=>{
  assert.equal(url,'/api/league/state');
  if(options.method==='PUT'){
   const body=JSON.parse(options.body);puts++;
   if(puts===1){live.updatedAt=100;(live.offersByProspect.r2 ||= []).push({id:'concurrent',team:'UCLA'});return {ok:false,status:409,json:async()=>({error:'The league changed before saving.'})};}
   assert.equal(body.expectedUpdatedAt,100);assert.equal(body.state.offersByProspect.r2.at(-1).id,'concurrent');
   assert.equal(body.state.offersLocked,true);assert.equal(body.state.currentWeek,12);
   return {ok:true,json:async()=>({state:body.state})};
  }
  reads++;assert.equal(options.cache,'no-store');return {ok:true,json:async()=>({state:JSON.parse(JSON.stringify(live))})};
 };
 await app.saveSettingsChanges();assert.equal(puts,2);assert.equal(reads,2);assert.equal(app.hasSettingsChanges(),false);assert.equal(app.UI.settingsError,null);
});

test('auto preview compacts parsed offer types without losing blank-line scholarship headers',()=>{
 const {app,context,elements}=harness();let worker;
 context.Worker=class {constructor(){worker=this;}terminate(){this.terminated=true;}postMessage(data){this.data=data;}};
 app.UI.view='myoffers';elements['rb-auto-preview-status']=element();
 app.DB.offersByProspect.r2=[{id:'offer',team:'UCLA',text:'UCLA\n\nMorgan Baker\n\nWR\n\nScholarship\n'+('Long pitch. '.repeat(1000))}];
 const result=app.currentOfferAutoPreview();assert.equal(result.pending,true);
 assert.equal(worker.data.state.offersByProspect.r2[0].text,'Scholarship');
 worker.onmessage({data:{signature:worker.data.signature,unavailable:true,error:'Read scholarship counts for this class first.'}});
 assert.equal(result.pending,false);assert.equal(worker.terminated,true);
 assert.match(elements['rb-auto-preview-status'].textContent,/Read scholarship counts for this class first/);
 assert.match(app.renderMyOffers(),/Read scholarship counts for this class first/);
});

test('personal commit history loads past cycles by account, groups schools and exposes only read-only archive links',async()=>{
 const {app,context,elements}=harness();context.window.location.protocol='https:';app.UI.view='mycommits';
 const before=JSON.stringify(app.DB),requests=[];
 context.fetch=async url=>{requests.push(url);return {ok:true,json:async()=>url.includes('?')?{ok:true,ownerId:'fixture',cycle:{id:'2064-transfer',season:2064,stage:'transfer'},total:2,schools:[{team:'USC',commits:[{id:'old1',name:'Former Recruit',position:'QB',rating:'65/80',homestate:'Texas',offers:[{text:'USC offers Former Recruit\nScholarship\nI promise you will start.',promises:[{text:'I promise you will start.'}]}]}]},{team:'UCLA',commits:[{id:'old2',name:'Second Recruit',position:'S',offers:[{text:'Scholarship'}]}]}]}:{ok:true,ownerId:'fixture',archives:[{id:'2064-transfer',season:2064,stage:'transfer'},{id:'2063-hs',season:2063,stage:'hs'}]}};};
 assert.match(app.renderMyCommits(),/Current cycle/);assert.match(app.renderMyCommits(),/Past cycles/);
 elements['rb-commits-history']=element();app.bindEvents();elements['rb-commits-history'].onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,['/api/my-commits/history','/api/my-commits/history?cycle=2064-transfer']);
 let html=app.renderMyCommits();assert.match(html,/My Recruiting History/);assert.match(html,/Former Recruit/);assert.match(html,/Second Recruit/);
 assert.match(html,/2064 · Transfers/);assert.match(html,/2063 · High School/);
 assert.doesNotMatch(html,/Refresh history|rb-history-refresh|data-own-type-kind="history"/);
 assert.match(html,/archives.html\?cycle=2064-transfer&player=old1/);assert.match(html,/<strong style="color:var\(--gold\);font-weight:800;">I promise you will start\.<\/strong>/);
 assert.doesNotMatch(html,/data-open-prospect|data-rescind-offer|data-edit-offer|data-amend-action/);
 app.setSession({discordId:'fixture',team:'Army'});assert.match(app.renderMyCommits(),/Former Recruit/,'Changing team must retain this coach’s history');
 assert.equal(JSON.stringify(app.DB),before);
 app.setSession({discordId:'another-coach',team:'USC'});assert.doesNotMatch(app.renderMyCommits(),/Former Recruit/);
});

test('personal history ignores stale account and cycle responses and keeps retry available after errors',async()=>{
 const {app,context}=harness();context.window.location.protocol='https:';
 const pending=[];context.fetch=async url=>new Promise(resolve=>pending.push({url,resolve}));
 const old=app.loadCoachHistory();assert.equal(pending.length,1);
 app.setSession({discordId:'next',team:'USC'});app.renderMyCommits();
 pending[0].resolve({ok:true,json:async()=>({ok:true,ownerId:'fixture',archives:[{id:'2063-hs'}]})});await old;
 assert.equal(app.UI.coachHistory.owner,'next');assert.equal(app.UI.coachHistory.archives,null);assert.equal(pending.length,1);
 app.UI.coachHistory.archives=[{id:'2063-hs',season:2063,stage:'hs'},{id:'2064-cpr',season:2064,stage:'cpr'}];
 const first=app.loadCoachHistory('2063-hs'),second=app.loadCoachHistory('2064-cpr');
 pending[2].resolve({ok:true,json:async()=>({ok:true,ownerId:'next',cycle:{id:'2064-cpr'},schools:[],total:0})});await second;
 pending[1].resolve({ok:true,json:async()=>({ok:true,ownerId:'next',cycle:{id:'2063-hs'},schools:[],total:0})});await first;
 assert.equal(app.UI.coachHistory.data.cycle.id,'2064-cpr');
 context.fetch=async()=>({ok:false,json:async()=>({ok:false,error:'Please retry.'})});
 await app.loadCoachHistory('2064-cpr');assert.equal(app.UI.coachHistory.loading,false);assert.match(app.renderCoachHistory(),/Please retry/);assert.match(app.renderCoachHistory(),/rb-history-retry/);
});

test('personal history combines archived offer types with search independently of the current cycle',()=>{
 const {app,context,elements}=harness();app.DB.recruitingStage='transfer';app.renderMyCommits();
 const state=app.UI.coachHistory;
 state.archives=[{id:'2063-hs',season:2063,stage:'hs'}];state.selected='2063-hs';
 state.data={cycle:{id:'2063-hs',stage:'hs'},total:3,schools:[{team:'USC',commits:[
  {id:'r501',name:'Scholarship Player',position:'QB',homestate:'Texas',commitType:'scholarship',offers:[{text:'Scholarship'}]},
  {id:'r502',name:'Walkon Player',position:'DL',homestate:'Texas',offers:[{text:'USC offers Walkon Player\nWalk-On'}]},
  {id:'r503',name:'Other Walkon',position:'S',homestate:'Ohio',offers:[{text:'USC offers Other Walkon\nWalk-On'}]}
 ]}]};
 const html=app.renderCoachHistory();
 assert.match(html,/<div class="rb-card"[^>]*><div class="rb-segmented rb-own-type-filter"[\s\S]*?<\/div><input class="rb-input" id="rb-history-search"[^>]*><\/div>/);
 assert.doesNotMatch(html,/Refresh history|rb-history-refresh/);
 const cards=[...html.matchAll(/<details[^>]*data-history-commit="1"[^>]*>/g)].map(match=>element(Object.fromEntries([...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr=>[attr[1],attr[2]]))));
 const buttons=['','walkon','scholarship'].map(type=>element({'data-own-type-kind':'history','data-own-type':type}));
 const original=context.document.querySelectorAll;
 context.document.querySelectorAll=selector=>selector==='[data-history-commit]'?cards:selector==='[data-own-type-kind]'?buttons:original(selector);
 const search=elements['rb-history-search']=element();app.bindEvents();
 assert.deepEqual(cards.map(c=>c.style.display),['','','']);
 buttons[1].onclick();assert.deepEqual(cards.map(c=>c.style.display),['none','','']);
 search.value=' Texas ';search.oninput();assert.deepEqual(cards.map(c=>c.style.display),['none','','none']);
 buttons[2].onclick();assert.deepEqual(cards.map(c=>c.style.display),['','none','none']);
 buttons[0].onclick();assert.deepEqual(cards.map(c=>c.style.display),['','','none']);
 assert.equal(app.UI.ownTypeFilters?.commits,undefined);
 state.data.cycle.stage='transfer';state.offerType='walkon';search.value='';search.oninput();
 assert.deepEqual(cards.map(c=>c.style.display),['','','']);assert.doesNotMatch(app.renderCoachHistory(),/data-own-type-kind="history"/);
});

test('personal history supports signed-in coaches without a school and displays empty cycles clearly',async()=>{
 const {app,context,elements}=harness();app.setReady();app.setSession(null);app.UI.view='mycommits';
 app.UI.pendingDiscordUser={discordId:'retired',displayName:'Former coach'};context.window.location.protocol='https:';
 context.fetch=async()=>({ok:true,json:async()=>({ok:true,ownerId:'retired',archives:[]})});
 await app.loadCoachHistory();app.render();
 assert.match(elements['rb-app'].innerHTML,/My Recruiting History/);assert.match(elements['rb-app'].innerHTML,/No cycles have been archived/);
 app.UI.pendingDiscordUser=null;assert.match(app.renderMyCommits(),/Log in/);
});

test('Archive Center accepts a season for CSV classes, keeps it across renders, and scopes it to the class',async()=>{
 const {app,context,elements}=harness();app.setSession({accessLevel:'commissioner'});app.setReady();app.UI.view='setup';
 app.DB.recruitingStage='hs';app.DB.updatedAt=15;app.DB.fullRoster=[{name:'First recruit'},{name:'Last recruit'}];
 assert.match(app.renderClassSetup(),/id="rb-archive-season"[^>]*value=""/);
 let calls=0;context.fetch=async(url,options)=>{calls++;assert.equal(url,'/api/admin/archive-cycle');const body=JSON.parse(options.body);assert.equal(body.season,2064);assert.equal(body.expectedUpdatedAt,15);assert.match(body.classKey,/First recruit/);return {ok:true,json:async()=>({ok:true,season:2064,stage:'hs'})};};
 assert.equal(await app.archiveCurrentCycle(),false);assert.equal(calls,0);assert.match(app.UI.archiveStatus,/Enter the recruiting season/);
 elements['rb-archive-season']=element();elements['rb-archive-cycle']=element();app.bindEvents();
 elements['rb-archive-season'].value='2064';elements['rb-archive-season'].oninput();
 assert.match(app.renderClassSetup(),/id="rb-archive-season"[^>]*value="2064"/);
 assert.equal(await app.archiveCurrentCycle(),true);assert.equal(calls,1);assert.equal(app.UI.archiveStatus,'Archived 2064 HS.');assert.equal(app.UI.archiveSaving,false);
 assert.equal(app.DB.fullRoster[0].season,undefined,'Archiving does not change the uploaded roster');
 assert.equal(await app.archiveCurrentCycle(true),true,'Automatic pre-reset archive uses the selected season');
 app.DB.fullRoster=[{name:'Next class'}];assert.equal(app.archiveSeasonValue(),'');
 app.DB.fullRoster.push({metadataSeason:2065});assert.equal(app.archiveSeasonValue(),2065,'A missing season on the first row does not hide valid metadata');
 app.setSession({accessLevel:'coach'});assert.equal(await app.archiveCurrentCycle(),false);assert.equal(calls,2);
});

test('commissioner Rename appears on every live player page, including closed and committed players',()=>{
 const {app}=harness();app.UI.prospectId='r1';app.DB.offersLocked=true;
 for(const stage of ['hs','cpr','transfer']){
  app.DB.recruitingStage=stage;
  for(const role of ['coach','moderator','commissioner']){
   app.setSession({discordId:'fixture',team:'Michigan State',accessLevel:role});
   const html=app.renderProspectDetail();
   if(role==='commissioner')assert.match(html,/id="rb-rename-player"[^>]*font-size:11px[^>]*>Rename/);
   else assert.doesNotMatch(html,/id="rb-rename-player"/);
  }
 }
});

test('commissioner rename preserves Unicode drafts on failure and safely displays the published name',async()=>{
 const {app,context,elements}=harness();app.setReady();app.setSession({discordId:'fixture',team:'Michigan State',accessLevel:'commissioner'});app.UI.view='prospect';app.UI.prospectId='r2';
 const input=elements['rb-player-name']=element();input.focus=()=>{};
 app.openPlayerRename('r2');assert.equal(app.UI.playerRename.name,'Morgan Baker');
 app.bindEvents();input.value='Coca Cola® Søren Muñoz 🏈';input.oninput();
 assert.match(app.renderPlayerRename(),/Coca Cola® Søren Muñoz 🏈/);
 let sent;
 context.fetch=async(url,options)=>{assert.equal(url,'/api/players/rename');sent=JSON.parse(options.body);return {ok:false,json:async()=>({ok:false,error:'Please retry.'})};};
 await app.savePlayerRename();assert.equal(app.DB.prospects.r2.name,'Morgan Baker');assert.equal(app.UI.playerRename.name,input.value);assert.equal(app.UI.playerRename.saving,false);assert.match(app.renderPlayerRename(),/Please retry/);
 const renamed=JSON.parse(JSON.stringify(app.DB));renamed.prospects.r2.name=input.value;renamed.prospects.r2.previousNames=['Morgan Baker'];
 context.fetch=async()=>({ok:true,json:async()=>({ok:true,state:renamed})});
 await app.savePlayerRename();assert.equal(app.UI.playerRename,null);assert.equal(app.DB.prospects.r2.name,input.value);assert.equal(sent.expectedName,'Morgan Baker');assert.equal(sent.prospectId,'r2');assert.ok(sent.cycleKey);
 assert.match(app.renderProspectDetail(),/Coca Cola® Søren Muñoz 🏈/);
 assert.equal(app.findProspectFromSheetRow(['2','Morgan Baker'],0,1).id,'r2');
 app.openPlayerRename('r2');app.UI.playerRename.name='<img src=x onerror="alert(1)">';
 assert.doesNotMatch(app.renderPlayerRename(),/<img src=x/);assert.match(app.renderPlayerRename(),/&lt;img/);
 elements['rb-close-player-rename']=element();app.bindEvents();elements['rb-close-player-rename'].onclick();assert.equal(app.UI.playerRename,null);
});
