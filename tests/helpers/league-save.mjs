import {signSession} from '../../functions/_lib/auth.js';
import {onRequestPut} from '../../functions/api/league/state.js';

// Exercise the real sign-in and permission checks against an isolated board.
export async function saveBoard(previous, incoming, accessLevel='coach'){
  const user={discordId:'fixture',team:'Michigan State',accessLevel};
  const writes=[];
  const records=new Map([['league:state',previous],['discord:user:fixture',user]]);
  const env={SESSION_SECRET:'test',AUTH_KV:{
    get:async key=>structuredClone(records.get(key) ?? null),
    put:async (key,value)=>{
      if(key==='league:state')writes.push(JSON.parse(value));
    }
  }};
  const cookie='nzcfl_session='+await signSession(env,{discordId:user.discordId});
  const request=new Request('https://test/api/league/state',{
    method:'PUT',headers:{cookie,'content-type':'application/json'},
    body:JSON.stringify({state:incoming,expectedUpdatedAt:previous.updatedAt ?? null})
  });
  const response=await onRequestPut({env,request,waitUntil(){}});
  return {response,writes};
}
