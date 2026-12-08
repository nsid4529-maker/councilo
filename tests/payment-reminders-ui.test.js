import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {initPaymentReminders} from '../dist/payment-reminders-ui.js';

const pushEndpoint='https://fcm.googleapis.com/fcm/send/test-device';
const id=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(pushEndpoint))).toString('hex');
const background={available:true,registered:false,consentVersion:'2026-12-04-pilot1',capacity:20,lastRunAt:null};
const base={background,identityScope:'a'.repeat(64),devices:[],instalments:[],available:true,scheduleActive:true,publicKey:Buffer.alloc(65,1).toString('base64url'),deviceIds:[],futureDates:['2027-01-01'],revision:null,lastDispatchAt:null,londonToday:'2026-12-04'};
class Panel{
 constructor(){this.isConnected=true;this.nodes=new Map();this._html='';}
 set innerHTML(html){this._html=html;this.nodes=new Map([...html.matchAll(/<(button|input|p|div)[^>]*id="([^"]+)"[^>]*>/g)].map(([tag,type,id])=>[id,{type,disabled:tag.includes('disabled'),checked:/\schecked(?:\s|>)/.test(tag),value:(tag.match(/value="([^"]*)"/)||[])[1]||'',textContent:'',addEventListener(name,handler){this[name]=handler;}}]));}
 get innerHTML(){return this._html;}
 querySelector(selector){return this.nodes.get(selector.slice(1))||null;}
 querySelectorAll(){return [...this.nodes.values()].filter(node=>['button','input'].includes(node.type));}
}
async function harness(options={},run){
 const names=['document','window','navigator','Notification','fetch','crypto'],previous=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 const calls={permission:0,register:0,subscribe:0,unsubscribe:0,sessionInvalid:0,requests:[]};let panel,subscription=options.existing?{}:null,status={...base,...options.status};
 const sub={endpoint:pushEndpoint,async unsubscribe(){calls.unsubscribe++;subscription=null;return true;}};
 if(subscription)subscription=sub;
 const dialog={open:false,addEventListener(name,handler){this[name]=handler;}};
 const registration={pushManager:{async getSubscription(){return subscription;},async subscribe(){calls.subscribe++;subscription=options.subscribe?await options.subscribe(sub):sub;return subscription;}}};
 const Notification={permission:options.permission||'default',async requestPermission(){calls.permission++;this.permission=options.grant||'granted';return this.permission;}};
 const doc={querySelector(selector){return selector==='#dialog'?dialog:selector==='#payment-reminders-panel'?panel:null;},addEventListener(){}};
 const globals={document:doc,window:{isSecureContext:true,Notification,PushManager:class{},matchMedia:()=>({matches:false})},navigator:{userAgent:options.ios?'iPhone':'Desktop',serviceWorker:{async getRegistration(){return registration;},async register(){calls.register++;return registration;},ready:Promise.resolve(registration)}},Notification,crypto:webcrypto,fetch:async(path,init)=>{
  const body=init.body?JSON.parse(init.body):null;calls.requests.push({path,method:init.method,body});
  if(options.fetch){const custom=await options.fetch(path,init,body);if(custom)return custom;}
  if(init.method==='PUT')status={...status,background:{...background,registered:body.backgroundConsent===true},deviceIds:[id],devices:[{id,backgroundConsent:body.backgroundConsent===true,label:body.label,categories:body.categories,councils:body.councils,lastSentDay:'',lastOutcome:'',createdAt:'2026-12-04T00:00:00.000Z'}],revision:'saved'};
  if(init.method==='DELETE')status={...status,deviceIds:[],devices:[],revision:'removed'};
  return new Response(JSON.stringify(init.method==='POST'?{outcome:'sent'}:status),{headers:{'content-type':'application/json'}});
 }};
 for(const [name,value] of Object.entries(globals))Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
 try{
  const reminders=initPaymentReminders({council:()=>({id:options.council||'newham'}),getIdentityScope:()=>options.getScope?options.getScope():options.expectedScope||null,onSessionInvalid:()=>{calls.sessionInvalid++;},onReviewArchived:options.onReviewArchived,toast(){},modal(_title,html){if(panel)panel.isConnected=false;panel=new Panel();panel.innerHTML=html;dialog.open=true;}});
  const opening=reminders.open();if(!options.deferOpening)await opening;
  await run({calls,reminders,opening,get panel(){return panel;},check(){panel.querySelector('#reminder-consent').checked=true;},click(name){return panel.querySelector('#reminder-'+name).click();},close(){dialog.open=false;dialog.close();panel.isConnected=false;}});
 }finally{for(const [name,value] of previous)value?Object.defineProperty(globalThis,name,value):delete globalThis[name];}
}

test('consent and click permission are required before browser subscription or server enrolment',async()=>harness({},async h=>{
 assert.equal(h.calls.permission,0);assert.equal(h.calls.register,0);
 await h.click('enable');assert.equal(h.calls.permission,0);assert(h.panel.querySelector('#reminder-error').textContent.includes('consent'));
 h.check();await h.click('enable');
 assert.equal(h.calls.permission,1);assert.equal(h.calls.register,1);assert.equal(h.calls.subscribe,1);
 const put=h.calls.requests.find(call=>call.method==='PUT');assert.deepEqual(put.body,{endpoint:pushEndpoint,consent:true,revision:null,identityScope:base.identityScope,label:'My device',categories:['payments'],councils:['newham'],backgroundConsent:true,backgroundConsentVersion:'2026-12-04-pilot1'});assert(h.panel.innerHTML.includes('This device is enrolled.'));
 await h.click('test');assert(h.panel.innerHTML.includes('notification service'));assert.deepEqual(h.calls.requests.at(-1).body,{deviceId:id,identityScope:base.identityScope});
}));

test('permission denial does not create a subscription or save a device',async()=>harness({grant:'denied'},async h=>{
 h.check();await h.click('enable');assert.equal(h.calls.subscribe,0);assert.equal(h.calls.register,0);assert(!h.calls.requests.some(call=>call.method==='PUT'));assert(h.panel.innerHTML.includes('Notifications were blocked'));
}));

test('unconfigured schedules and iOS installation instructions do not claim reminders are active',async()=>{
 await harness({status:{scheduleActive:false}},async h=>{assert(h.panel.querySelector('#reminder-enable').disabled);assert(h.panel.innerHTML.includes('Scheduled reminders are not active'));assert.equal(h.calls.permission,0);});
 await harness({ios:true},async h=>{assert(h.panel.innerHTML.includes('Add to Home Screen'));assert(h.panel.querySelector('#reminder-enable').disabled);});
});

test('failed enrolment cleans up a new subscription without showing success',async()=>harness({fetch:async(_path,init)=>{if(init.method==='PUT')throw new Error('offline');}},async h=>{
 h.check();await h.click('enable');assert.equal(h.calls.unsubscribe,1);assert(h.panel.innerHTML.includes('not enrolled'));assert(!h.panel.innerHTML.includes('This device and its background-check consent were saved.'));
}));

test('lost successful save response is reconciled before removing the subscription',async()=>{
 let saved=false;
 await harness({fetch:async(_path,init)=>{if(init.method==='PUT'){saved=true;throw new Error('response lost');}if(saved)return new Response(JSON.stringify({...base,background:{...background,registered:true},deviceIds:[id],devices:[{id,backgroundConsent:true,label:'My device',categories:['payments'],councils:['newham'],lastSentDay:'',lastOutcome:'',createdAt:'2026-12-04T00:00:00.000Z'}],revision:'saved'}),{headers:{'content-type':'application/json'}});}},async h=>{
  h.check();await h.click('enable');assert.equal(h.calls.unsubscribe,0);assert(h.panel.innerHTML.includes('This device is enrolled.'));
 });
});

test('closing while subscription is being created removes it without enrolling or changing a replacement dialog',async()=>{
 let resolveSubscription,started;const startedPromise=new Promise(resolve=>started=resolve);
 await harness({subscribe:sub=>{started();return new Promise(resolve=>{resolveSubscription=()=>resolve(sub);});}},async h=>{
  h.check();const work=h.click('enable');await startedPromise;h.close();const oldHTML=h.panel.innerHTML;resolveSubscription();await work;
  assert.equal(h.calls.unsubscribe,1);assert(!h.calls.requests.some(call=>call.method==='PUT'));assert.equal(h.panel.innerHTML,oldHTML);
 });
});

test('disable confirms server removal before unsubscribing, and conflicts preserve enrolment',async()=>{
 await harness({existing:true,status:{deviceIds:[id],revision:'old'},fetch:async(_path,init)=>init.method==='DELETE'?new Response('{}',{status:409}):null},async h=>{
  await h.click('disable');assert.equal(h.calls.unsubscribe,0);assert(h.panel.innerHTML.includes('This device is enrolled.'));assert(h.panel.innerHTML.includes('settings or bill changed'));
 });
 await harness({existing:true,status:{deviceIds:[id],revision:'old'}},async h=>{
  await h.click('disable');assert.equal(h.calls.unsubscribe,1);assert.deepEqual(h.calls.requests.find(call=>call.method==='DELETE').body,{deviceId:id,revision:'old',identityScope:base.identityScope});assert(h.panel.innerHTML.includes('Reminders have been disabled'));
 });
});


test('another enrolled device and all devices can be revoked without access to that device',async()=>{
 const other='b'.repeat(64),device={id:other,label:'Old phone',councils:['southwark'],categories:['cases'],lastSentDay:'',lastOutcome:'',createdAt:'2026-12-04T00:00:00Z'};
 await harness({status:{deviceIds:[other],devices:[device],revision:'v1'}},async h=>{
  assert(h.panel.innerHTML.includes('Old phone'));await h.click('remove-0');
  assert.deepEqual(h.calls.requests.find(call=>call.method==='DELETE').body,{deviceId:other,revision:'v1',identityScope:base.identityScope});assert.equal(h.calls.unsubscribe,0);
 });
 await harness({status:{deviceIds:[other],devices:[device],revision:'v1'}},async h=>{
  await h.click('remove-all');assert.deepEqual(h.calls.requests.find(call=>call.method==='DELETE').body,{all:true,revision:'v1',identityScope:base.identityScope});
 });
});

test('Southwark and optional case/post categories require explicit renewed consent',async()=>harness({council:'southwark'},async h=>{
 assert(!h.panel.innerHTML.includes('Newham council readings only'));
 h.panel.querySelector('#reminder-category-cases').checked=true;h.panel.querySelector('#reminder-category-post').checked=true;
 await h.click('enable');assert.equal(h.calls.permission,0);
 h.check();await h.click('enable');const body=h.calls.requests.find(call=>call.method==='PUT').body;
 assert.deepEqual(body.categories,['payments','cases','post']);assert.deepEqual(body.councils,['southwark']);
}));

test('paid-row control sends only the exact reviewed key/revision and explicitly confirms its scope',async()=>{
 const row={key:'b'.repeat(64),council:'newham',date:'2027-01-01',amountPence:12000,readingRevision:'reading-v1',status:'check',stale:false};
 await harness({status:{instalments:[row],revision:'v1'},fetch:async(path,init)=>path.endsWith('/instalment')?new Response(JSON.stringify({...base,instalments:[{...row,status:'paid'}],revision:'v2'}),{headers:{'content-type':'application/json'}}):null},async h=>{
  assert(h.panel.innerHTML.includes('Payment status unknown'));await h.click('row-paid-0');
  const sent=h.calls.requests.find(call=>call.path.endsWith('/instalment'));assert.deepEqual(sent.body,{key:row.key,status:'paid',readingRevision:'reading-v1',confirmed:true,revision:'v1',identityScope:base.identityScope});
  assert(h.panel.innerHTML.includes('You marked this paid'));assert(h.panel.innerHTML.includes('does not alter the council bill'));
 });
});

test('a reminder settings response for another identity invalidates the resident session',async()=>harness({expectedScope:'b'.repeat(64)},async h=>{
 assert.equal(h.calls.sessionInvalid,1);assert.equal(h.calls.permission,0);assert(!h.calls.requests.some(request=>request.method==='PUT'));
}));


test('lost response must not claim changed category choices were saved merely because device exists',async()=>{
 const device={id,label:'My device',categories:['payments'],councils:['newham'],lastSentDay:'',lastOutcome:'',createdAt:'2026-12-04T00:00:00.000Z'};
 await harness({existing:true,status:{deviceIds:[id],devices:[device],revision:'old'},fetch:async(_path,init)=>{if(init.method==='PUT')throw new Error('synthetic request never reached server');}},async h=>{
  h.panel.querySelector('#reminder-category-cases').checked=true;h.check();await h.click('enable');
  assert(!h.panel.innerHTML.includes('This device and its background-check consent were saved.'));assert(h.panel.innerHTML.includes('could not be reached'));
  assert.equal(h.calls.unsubscribe,0,'Existing subscription must not be removed on a settings-update failure');
 });
});


test('late errors from a replaced or different-identity reminder panel do not reset the new resident',async()=>{
 for(const errorStatus of [401,409]){
  let release,start,scope='a'.repeat(64),first=true;const started=new Promise(resolve=>{start=resolve;});
  await harness({deferOpening:true,getScope:()=>scope,fetch:async(_path,init)=>{if(first&&init.method==='GET'){first=false;start();return new Promise(resolve=>{release=()=>resolve(new Response(JSON.stringify({code:'IDENTITY_CHANGED'}),{status:errorStatus,headers:{'content-type':'application/json'}}));});}return new Response(JSON.stringify({...base,identityScope:scope}),{headers:{'content-type':'application/json'}});}},async h=>{
   await started;scope='b'.repeat(64);await h.reminders.open();const newerHTML=h.panel.innerHTML;release();await h.opening;
   assert.equal(h.calls.sessionInvalid,0);assert.equal(h.panel.innerHTML,newerHTML);assert(h.panel.innerHTML.includes('This device is not enrolled.'));
  });
 }
});

test('paid catch-up instalments remain controllable after their scheduled date',async()=>{
 const row={key:'b'.repeat(64),council:'newham',date:'2026-12-03',amountPence:12000,readingRevision:'reading-v1',status:'check',stale:false};
 await harness({status:{instalments:[row],revision:'v1'},fetch:async(path)=>path.endsWith('/instalment')?new Response(JSON.stringify({...base,instalments:[{...row,status:'paid'}],revision:'v2'}),{headers:{'content-type':'application/json'}}):null},async h=>{
  assert(h.panel.innerHTML.includes('Past scheduled date'));assert(h.panel.querySelector('#reminder-row-paid-0'));await h.click('row-paid-0');
  assert.equal(h.calls.requests.find(request=>request.path.endsWith('/instalment')).body.key,row.key);assert(h.panel.innerHTML.includes('You marked this paid'));
 });
});


test('reminder feedback precedes controls and empty state explains the next action',async()=>harness({},async h=>{
 const html=h.panel.innerHTML;
 assert(html.indexOf('id="reminder-error"')<html.indexOf('id="reminder-enable"'));
 assert(html.includes('No upcoming or recent instalments'));assert(html.includes('Add or update your account figures'));
 h.check();await h.click('enable');assert(h.panel.innerHTML.includes('Background checking is configured for this device. Send a test'));assert(!h.panel.innerHTML.includes('Scheduled reminders are enabled.'));
 assert(h.panel.innerHTML.indexOf('id="reminder-message"')<h.panel.innerHTML.indexOf('id="reminder-enable"'));
}));

test('removing all devices confirms the scope accurately',async()=>{
 const other='b'.repeat(64),device={id:other,label:'Old phone',councils:['southwark'],categories:['cases'],lastSentDay:'',lastOutcome:'',createdAt:'2026-12-04T00:00:00Z'};
 await harness({status:{deviceIds:[other],devices:[device],revision:'v1'}},async h=>{await h.click('remove-all');assert(h.panel.innerHTML.includes('disabled for all your enrolled devices'));});
});

test('legacy or unavailable background contracts cannot enrol even when the old schedule flag is true',async()=>{
 for(const nextBackground of [undefined,{...background,available:false}]){
  await harness({status:{background:nextBackground}},async h=>{
   assert(h.panel.querySelector('#reminder-enable').disabled);assert(h.panel.innerHTML.includes('Automatic background checks are not available for this account'));
   h.check();await h.click('enable');assert.equal(h.calls.permission,0);assert.equal(h.calls.subscribe,0);assert(!h.calls.requests.some(call=>call.method==='PUT'));
  });
 }
});

test('legacy devices require renewed combined consent and updating one does not consent another device',async()=>{
 const other='b'.repeat(64),own={id,label:'My device',categories:['payments'],councils:['newham'],backgroundConsent:false},otherDevice={...own,id:other,label:'Other phone'};
 await harness({existing:true,status:{deviceIds:[id,other],devices:[own,otherDevice],revision:'old'},fetch:async(_path,init,body)=>init.method==='PUT'?new Response(JSON.stringify({...base,background:{...background,registered:true},deviceIds:[id,other],devices:[{...own,backgroundConsent:true,label:body.label,categories:body.categories,councils:body.councils},otherDevice],revision:'new'}),{headers:{'content-type':'application/json'}}):null},async h=>{
  assert.equal(h.panel.querySelector('#reminder-consent').checked,false);assert(h.panel.innerHTML.includes('This device has not opted into automatic background checks'));
  await h.click('enable');assert(!h.calls.requests.some(call=>call.method==='PUT'));
  h.check();await h.click('enable');const saved=h.calls.requests.find(call=>call.method==='PUT').body;assert.equal(saved.backgroundConsent,true);assert.equal(saved.backgroundConsentVersion,background.consentVersion);assert.equal(saved.endpoint,pushEndpoint);assert(h.panel.innerHTML.includes('updating another device does not opt this one in'));assert(h.panel.innerHTML.includes('background-check consent were saved'));assert.equal(h.panel.querySelector('#reminder-consent').checked,false);
 });
});

test('partial directory registration never produces a successful background-enrolment message',async()=>{
 let saved=false;const partial={...base,background:{...background,registered:false},deviceIds:[id],devices:[{id,label:'My device',categories:['payments'],councils:['newham'],backgroundConsent:true}],revision:'partial'};
 await harness({fetch:async(_path,init)=>{if(init.method==='PUT')saved=true;return saved?new Response(JSON.stringify(partial),{headers:{'content-type':'application/json'}}):null;}},async h=>{
  h.check();await h.click('enable');assert(!h.panel.innerHTML.includes('background-check consent were saved'));assert(h.panel.innerHTML.includes('selected reminder choices were not confirmed'));assert.equal(h.calls.unsubscribe,1);
 });
});

test('configuration and service heartbeat are described separately from device receipt and missing runs remain visible',async()=>{
 await harness({},async h=>{assert(h.panel.innerHTML.includes('No background service run has been recorded yet'));assert(!h.panel.innerHTML.includes('Service last ran:'));});
 await harness({status:{background:{...background,lastRunAt:'2026-12-04T09:00:00.000Z'}}},async h=>{assert(h.panel.innerHTML.includes('Service last ran: 2026-12-04T09:00:00.000Z'));assert(h.panel.innerHTML.includes('A service run does not prove your device received a reminder'));assert(!h.panel.innerHTML.includes('Scheduled reminders are enabled'));});
});

test('unsupported background consent version fails closed without permission or mutation',async()=>harness({status:{background:{...background,consentVersion:'unreviewed-version'}}},async h=>{
 assert(h.panel.innerHTML.includes('could not be understood'));assert.equal(h.panel.querySelector('#reminder-enable'),null);assert.equal(h.calls.permission,0);assert(!h.calls.requests.some(call=>call.method==='PUT'));
}));

const archivedCoverage={mode:'current-reading-only',archivedAccounts:[{key:'c'.repeat(64),council:'newham',accountSuffix:'4821',taxYear:'2026/2027',retrievedAt:'2026-12-01T12:00:00Z',scheduledDates:['2026-11-01','2027-01-01'],hasFutureDates:true}]};
test('archived account warning states limited coverage and provides a scope-bound review action without enrolling or paying',async()=>{
 const reviewed=[];await harness({status:{coverage:archivedCoverage},onReviewArchived:value=>reviewed.push(value)},async h=>{
 assert.match(h.panel.innerHTML,/Older account dates need your review/);assert.match(h.panel.innerHTML,/Account •••• 4821/);assert.match(h.panel.innerHTML,/no payment reminders are running for them/);assert.match(h.panel.innerHTML,/1 January 2027/);assert(!h.panel.querySelector('#reminder-row-paid-0'));
 await h.click('review-archive');assert.deepEqual(reviewed,[{council:'newham'}]);assert.equal(h.calls.permission,0);assert.equal(h.calls.requests.filter(item=>item.method!=='GET').length,0);
 h.close();await h.click('review-archive');assert.equal(reviewed.length,1);
 });
});
test('other-council archive coverage stays out of the selected council panel and old APIs do not imply full coverage',async()=>{
 await harness({council:'southwark',status:{coverage:archivedCoverage}},async h=>{assert(!h.panel.innerHTML.includes('4821'));assert.match(h.panel.innerHTML,/Earlier account and tax-year readings are not monitored/);});
 await harness({},async h=>assert.match(h.panel.innerHTML,/Archive coverage could not be checked/));
});
