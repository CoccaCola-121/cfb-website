const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
test('scripts and retries resolve at site root from nested recruit links',()=>{
 for(const [,src,retry] of html.matchAll(/<script src="([^"]+)" onerror="([^"]+)"/g)){
  assert.ok(src.startsWith('/'));
  const base='https://test/player/recruit', initial=new URL(src,base);
  assert.equal(initial.origin,'https://test');
  assert.ok(fs.existsSync(initial.pathname.slice(1)));
  const script={src,onerror:true};vm.runInNewContext('(function(){'+retry+'}).call(script)',{script});
  const retried=new URL(script.src,base);
  assert.equal(retried.origin,initial.origin);
  assert.equal(retried.pathname,initial.pathname);
  assert.equal(retried.searchParams.get('v'),initial.searchParams.get('v'));
  assert.equal(retried.searchParams.get('retry'),'1');
  assert.equal(script.onerror,null);
 }
});
test('missing offer helper stops before opening the editor and provides reload',()=>{
 let content='';const element={set innerHTML(value){content=value;}};
 const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 vm.runInNewContext(source,{document:{getElementById:id=>{assert.equal(id,'rb-app');return element;}}});
 assert.match(content,/Reload RecruitHQ/);assert.match(content,/drafts are kept/);
});
