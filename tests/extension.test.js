import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APP_ORIGIN,START_URLS,TTL_MS,MAX_STEPS,validPayload,isAppURL,isCouncilURL,jobAvailable,fieldValue,directionChoice,tenureChoice,continuationGuard,credentialLabel,protectedLabel,safeFormAction,startURL} from '../extension/policy.js';
const payload=()=>({council:'southwark',direction:'out',facts:{firstName:'Asha',lastName:'Test',moveDate:'2026-12-20'},confirmed:true,identityScope:'a'.repeat(64),profileRevision:null});
const field=(extra={})=>({label:'First name',type:'text',visible:true,disabled:false,readOnly:false,value:'',...extra});

test('extension accepts only confirmed bounded facts and explicit optional AI consent',()=>{
  assert(validPayload(payload()));
  assert(validPayload({...payload(),task:'billing',goal:'Please check my bill',aiConsent:true}));
  assert(validPayload({council:'newham',task:'complaint',goal:'Help me\nprepare a query',facts:{message:'My exact message.\nSecond line.',oldAddress:'Flat 1\nExample Street'},confirmed:true,identityScope:'a'.repeat(64),profileRevision:null}));
  for(const mutate of [p=>p.confirmed=false,p=>p.council='lambeth',p=>p.facts.password='secret',p=>p.facts.pin='1234',p=>p.facts.firstName='a'.repeat(121),p=>p.facts.moveDate='2026-02-30',p=>p.facts.accountReference='bad\u0000value',p=>p.aiConsent='yes',p=>p.task='make-payment',p=>p.goal='a'.repeat(2001),p=>p.userId='other',p=>p.facts=null]){
    const p=payload();mutate(p);assert.equal(validPayload(p),false,mutate.toString());
  }
});

test('only the actual Councilo origin may create a job',()=>{
  assert(isAppURL(APP_ORIGIN+'/some-page'));
  for(const url of ['http://councilo.example.com/','https://councilo.example.com.evil.test/','https://user@councilo.example.com/','https://evil.test/'])assert.equal(isAppURL(url),false,url);
});

test('council allowlist prevents shared-vendor authority changes and lookalike domains',()=>{
  assert(isCouncilURL(START_URLS.newham,'newham'));
  assert(isCouncilURL(START_URLS.southwark,'southwark'));
  assert(isCouncilURL('https://espws.necsws.com/ords/pwslive/f?p=123','newham'));
  assert(isCouncilURL('https://newham-self.achieveservice.com/service/CTax_Contact_Us','newham'));
  for(const url of ['https://espws.necsws.com/ords/pwslive/f?la=OTHER','https://espws.necsws.com/ords/pwslive/f?la=LBNEW&la=OTHER','https://espws.necsws.com/other/','https://evil.test/ords/pwslive/f','https://espws.necsws.com.evil.test/ords/pwslive/f','https://newham-self.achieveservice.com/service/unmapped','https://www.newham.gov.uk/council-tax-evil'])assert.equal(isCouncilURL(url,'newham'),false,url);
  assert.equal(isCouncilURL('https://spdint.myforms.southwark.gov.uk/SPDIntegrated/launch','southwark'),false,'Uninspected discount form is not enabled');
  assert.equal(isCouncilURL(START_URLS.southwark,'newham'),false);
});

test('jobs expire at 30 minutes, stay within their council and stop at ten steps',()=>{
  const now=1000,job={payload:payload(),expiresAt:now+TTL_MS,steps:0};
  assert(jobAvailable(job,START_URLS.southwark,now));
  assert(!jobAvailable(job,START_URLS.southwark,now+TTL_MS));
  assert(!jobAvailable(job,START_URLS.newham,now));
  assert(!jobAvailable({...job,steps:MAX_STEPS},START_URLS.southwark,now));
});

test('verified label mapping never guesses unknown fields or overwrites differing values',()=>{
  assert.deepEqual(fieldValue('southwark',field(),payload().facts),{kind:'fill',value:'Asha',fact:'firstName'});
  assert.equal(fieldValue('southwark',field({label:' First   name * ',value:'Asha'}),payload().facts).kind,'matching');
  assert.equal(fieldValue('southwark',field({value:'Someone else'}),payload().facts).kind,'conflict');
  assert.equal(fieldValue('southwark',field({label:'First names for previous resident'}),payload().facts).kind,'unsupported');
  assert.equal(fieldValue('southwark',field({label:'Date of birth'}),payload().facts).kind,'missing');
  assert.equal(fieldValue('newham',field(),payload().facts).kind,'unsupported');
  assert.equal(fieldValue('southwark',field(),{}).kind,'missing');
});

test('inspected Southwark enquiry fields use explicit current-account facts',()=>{
  const facts={oldPostcode:'SE1 2AA',newPostcode:'E16 1AA',accountReference:'12345678',email:'resident@example.test',mobilePhone:'07700 900123',homePhone:'020 7946 0123'};
  for(const [label,fact] of [["What's your postcode?",'oldPostcode'],['Council Tax account number','accountReference'],['Email address','email']]) {
    assert.deepEqual(fieldValue('southwark',field({label}),facts),{kind:'fill',value:facts[fact],fact});
    assert.equal(fieldValue('southwark',field({label}),{}).kind,'missing');
    assert.equal(fieldValue('southwark',field({label,value:'different'}),facts).kind,'conflict');
  }
  assert.equal(fieldValue('southwark',field({label:"What's your postcode?"}),{newPostcode:'E16 1AA'},'newPostcode').kind,'missing','Do not substitute a future address postcode');
  assert.equal(fieldValue('southwark',field({label:'Telephone number'}),facts).kind,'unsupported','Mobile versus home is ambiguous');
  assert.equal(fieldValue('southwark',field({label:'Telephone number'}),facts,'mobilePhone').kind,'unsupported','AI cannot pick a number for an ambiguous telephone field');
  assert.equal(fieldValue('southwark',field({label:'Address line 1'}),{oldAddress:'Flat 1\nExample Road'}).kind,'unsupported','Do not split a combined address');
  assert.equal(fieldValue('southwark',field({label:'Address line 1'}),{oldAddress:'Flat 1\nExample Road'},'oldAddress').kind,'unsupported','AI cannot repurpose a combined address as a single line');
  assert.equal(fieldValue('southwark',field({label:'Title'}),{fullName:'Dr Asha Test'}).kind,'unsupported','Do not infer title from a name');
  assert.equal(fieldValue('southwark',field({label:'Title'}),{fullName:'Dr Asha Test'},'fullName').kind,'unsupported');
});

test('hidden, disabled, credential, declaration and incompatible planned fields cannot fill',()=>{
  for(const extra of [{visible:false},{disabled:true},{readOnly:true},{type:'password'},{type:'hidden'},{type:'checkbox'},{label:'Password'},{label:'Council PIN'},{label:'I confirm this declaration'}])assert.equal(fieldValue('southwark',field(extra),payload().facts,'firstName').kind,'unsupported');
  assert(credentialLabel('Enter your security code'));
  assert(protectedLabel('I agree to the declaration'));
  assert.equal(fieldValue('southwark',field({type:'email'}),payload().facts,'firstName').kind,'unsupported');
  assert.equal(fieldValue('southwark',field({type:'date'}),payload().facts,'firstName').kind,'unsupported');
  assert.equal(fieldValue('southwark',field({label:'Your query'}),{message:'User draft'},'message').kind,'unsupported');
  assert.equal(fieldValue('southwark',field({type:'textarea',label:'Your query'}),{message:'User draft'},'message').value,'User draft');
});

test('date mapping requires known presentation and exact confirmed calendar date',()=>{
  const facts={moveDate:'2026-12-20'};
  assert.equal(fieldValue('southwark',field({label:'Moving date',type:'date'}),facts,'moveDate').value,'2026-12-20');
  assert.equal(fieldValue('southwark',field({label:'Moving date',dateFormat:'dd/mm/yyyy'}),facts,'moveDate').value,'20/12/2026');
  assert.equal(fieldValue('southwark',field({label:'Moving date'}),facts,'moveDate').kind,'unsupported');
});

test('optional birth dates are validated and skipped values never fill a field',()=>{
  const birthField=field({label:'Date of birth',type:'date'});
  for(const facts of [{},{dateOfBirth:''},{dateOfBirth:'   '}]) {
    assert.equal(fieldValue('southwark',birthField,facts).kind,'missing');
    assert.equal(fieldValue('southwark',birthField,facts,'dateOfBirth').kind,'missing');
  }
  for(const value of ['', '2000-02-29'])assert(validPayload({...payload(),facts:{dateOfBirth:value}}));
  for(const value of ['1900-02-29','2001-02-29','2000-04-31','9999-12-31','29/02/2000'])assert.equal(validPayload({...payload(),facts:{dateOfBirth:value}}),false,value);
  assert.equal(fieldValue('southwark',birthField,{dateOfBirth:'2000-02-29'}).value,'2000-02-29');
  assert.equal(fieldValue('southwark',field({label:'Date of birth',dateFormat:'dd/mm/yyyy'}),{dateOfBirth:'2000-02-29'}).value,'29/02/2000');
  assert.equal(fieldValue('southwark',field({label:'Date of birth'}),{dateOfBirth:'2000-02-29'}).kind,'unsupported','Live text field has no observed date format, so no guessing');
  assert.equal(fieldValue('southwark',birthField,{dateOfBirth:'9999-12-31'}).kind,'missing');
  assert.equal(fieldValue('southwark',birthField,{moveDate:'2000-02-29'},'moveDate').kind,'missing','Planner cannot substitute another date for skipped DOB');
  assert.equal(fieldValue('newham',field({label:'Your DOB',type:'date'}),{moveDate:'2000-02-29'},'moveDate').kind,'missing');
  assert.equal(fieldValue('newham',field({label:'Moving date',type:'date'}),{dateOfBirth:'2000-02-29'},'dateOfBirth').kind,'unsupported');
  assert.equal(fieldValue('southwark',field(),{fullName:'Asha Test'},'fullName').kind,'missing','Skipped first name is not inferred from full name');
});

test('direction radio mapping is exact and confined to inspected Southwark choices',()=>{
  assert(directionChoice('southwark','out','out of Southwark'));
  assert(directionChoice('southwark','within','within Southwark'));
  assert(directionChoice('southwark','in','into Southwark'));
  assert(!directionChoice('southwark','out','out of another borough'));
  assert(!directionChoice('newham','out','out of Southwark'));
});

test('tenure radio mapping uses explicit choices and exact inspected Newham IDs',()=>{
  const tenant={id:'rbPMOVEF0302TENANT_0',label:'Tenant',type:'radio'},owner={id:'rbPMOVEF0302OWNER_1',label:'Owner',type:'radio'};
  assert(tenureChoice('newham','tenant',tenant));
  assert(tenureChoice('newham','owner',owner));
  for(const tenure of ['other','',undefined])assert(!tenureChoice('newham',tenure,tenant));
  assert(!tenureChoice('newham','owner',tenant));
  assert(!tenureChoice('southwark','tenant',tenant));
  assert(!tenureChoice('newham','tenant',{...tenant,id:'uninspected'}));
  assert(!tenureChoice('newham','tenant',{...tenant,label:'Person'}));
  assert(!tenureChoice('newham','tenant',{...tenant,type:'checkbox'}));
  assert.equal(fieldValue('newham',field({label:'Are you a person?'}),{tenure:'tenant'},'tenure').kind,'unsupported');
});

test('optional phone facts remain exact and empty contact details are never filled',()=>{
  assert(validPayload({...payload(),facts:{tenure:'tenant',mobilePhone:'+44 (0)7700 900123',homePhone:'020 7946 0123 ext 12'}}));
  assert(validPayload({...payload(),facts:{tenure:'',mobilePhone:'',homePhone:''}}));
  for(const facts of [{tenure:'renter'},{mobilePhone:'1'.repeat(33)},{homePhone:'1'.repeat(33)},{homePhone:'020\n7946'}])assert.equal(validPayload({...payload(),facts}),false);
  const phone=field({label:'Mobile phone',type:'tel'});
  assert.equal(fieldValue('newham',phone,{mobilePhone:'+44 7700 900123'},'mobilePhone').value,'+44 7700 900123');
  assert.equal(fieldValue('newham',phone,{mobilePhone:''},'mobilePhone').kind,'missing');
  assert.equal(fieldValue('newham',phone,{fullName:'Asha Test'},'fullName').kind,'unsupported');
});

test('no unverified form action or Continue label permits helper navigation',()=>{
  const state={steps:0,blocked:false,knownFields:1,fields:[{required:true,known:true,satisfied:true,conflict:false}],buttons:['Next']};
  for(const change of [{},{buttons:['Continue']},{buttons:['Submit']},{verified:true},{steps:10},{blocked:true},{knownFields:0},{buttons:['Next','Continue']},{buttons:[]},{fields:[]}])assert.match(continuationGuard({...state,...change}),/yourself/);
  for(const url of ['https://coa.myforms.southwark.gov.uk/CoaPlus/whoareyou','https://coa.myforms.southwark.gov.uk/CoaPlus/submit','https://newham-self.achieveservice.com/service/CTax_Contact_Us?request=SUBMIT','https://espws.necsws.com/ords/pwslive/f?p=CARPWS:400','https://evil.test/collect']) {
    for(const council of ['newham','southwark'])assert.equal(safeFormAction(url,council),false,url);
  }
  const content=readFileSync(new URL('../extension/council.js',import.meta.url),'utf8');
  assert(!/\.click\(|\.submit\(|\.requestSubmit\(/.test(content),'Content script must have no council navigation or submission call');
  assert(!content.includes('id="next"'),'No misleading helper Continue control');
  assert(content.includes("el('fill').addEventListener"),'Reviewed field entry remains available');
});

test('task routing and manifest grant only the bounded required capabilities',()=>{
  assert.equal(startURL(payload()),START_URLS.southwark);
  assert.equal(startURL({...payload(),task:'refund'}),'https://www.southwark.gov.uk/council-tax');
  assert.equal(startURL({...payload(),task:'complaint'}),null,'A service complaint must not be silently sent to general enquiries');
  assert.equal(startURL({...payload(),council:'newham',task:'complaint'}),null,'Complaint automation waits for a verified integration');
  const manifest=JSON.parse(readFileSync(new URL('../extension/manifest.json',import.meta.url),'utf8'));
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(manifest.permissions,['storage','alarms']);
  assert(!manifest.host_permissions.some(value=>value.includes('<all_urls>')||value.startsWith('*:')));
  assert(manifest.content_scripts.every(script=>script.all_frames===false));
  assert.equal(manifest.background.type,'module');
});
