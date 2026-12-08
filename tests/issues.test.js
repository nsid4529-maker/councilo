import test from 'node:test';
import assert from 'node:assert/strict';
import {createIssuePack,validateAgentSeed,ISSUE_KINDS,caseFromIssue,validStoredIssue} from '../dist/issues.js';

const council={id:'newham',name:'Newham'};
const facts=()=>({kind:'no-reply',intent:'inquiry',what:'I asked for an explanation on 1 November.',outcome:'Please explain the bill and confirm the next step.',contactDate:'2026-11-01',deadline:'',checkDate:'',reference:'Enquiry-123',confirmation:'unsure',followUp:true,evidence:['application']});
test('draft uses supplied facts, requests written confirmation and makes no claim about an unsure acknowledgement',()=>{
  const input=facts(),pack=createIssuePack(input,council,'2026-12-03');
  assert(pack.draft.includes(input.what));assert(pack.draft.includes(input.outcome));assert(pack.draft.includes(input.reference));
  assert.match(pack.draft,/Please confirm receipt in writing/);assert.doesNotMatch(pack.draft,/I have not received written confirmation/);
  assert.match(pack.draft,/No documents are attached/);assert.equal(pack.track.due,'');assert.equal(pack.canUseAgent,true);
  assert.equal(pack.seed.task,'billing');assert(pack.draft.length<=4000);
});
test('local tracking omits sensitive narratives, references and editable drafts',()=>{
  const input=facts(),pack=createIssuePack(input,council,'2026-12-03');const local=JSON.stringify(pack.track);
  assert(!local.includes(input.what));assert(!local.includes(input.outcome));assert(!local.includes(input.reference));
  assert.deepEqual(Object.keys(pack.track).sort(),['checkDate','dateKind','deadline','due','hearingDate','notes','title','type','urgent']);assert.match(pack.track.notes,/Evidence labels/);
});
test('service complaints and decision challenges never gain an enquiry-agent handoff while first enquiries do',()=>{
  for(const intent of ['complaint','challenge']){const pack=createIssuePack({...facts(),intent},council,'2026-12-03');assert.equal(pack.canUseAgent,false);assert.equal(pack.route,intent);}
  const first=createIssuePack({...facts(),followUp:false},council,'2026-12-03');
  assert.equal(first.canUseAgent,true);assert.doesNotMatch(first.draft,/following up an existing/);assert.match(first.seed.goal,/Prepare my/);
  assert.equal(createIssuePack({...facts(),kind:'refund-delay'},council,'2026-12-03').seed.task,'billing');
});
test('personal next-check dates stay out of messages and cannot override urgent notice deadlines',()=>{
  const ordinary=createIssuePack({...facts(),checkDate:'2026-12-12',deadline:'2026-12-15'},council,'2026-12-03');
  assert.equal(ordinary.track.due,'2026-12-12');assert(!ordinary.draft.includes('2026-12-12'));assert.match(ordinary.track.notes,/Personal next check date/);
  const urgent=createIssuePack({...facts(),kind:'urgent-notice',checkDate:'2026-12-12',deadline:'2026-12-05'},council,'2026-12-03');
  assert.equal(urgent.track.due,'2026-12-05');assert(!urgent.draft.includes('2026-12-12'));assert.match(urgent.track.notes,/Date copied from notice/);
  assert.match(urgent.track.notes,/Notice date: 2026-12-05/);assert.match(urgent.track.notes,/Your next check: 2026-12-12/);
});
test('urgent issues preserve the exact entered deadline without inventing a countdown',()=>{
  const pack=createIssuePack({...facts(),kind:'urgent-notice',deadline:'2026-11-30',confirmation:'no'},council,'2026-12-03');
  assert.equal(pack.urgent,true);assert.equal(pack.track.due,'2026-11-30');assert.equal(pack.route,'support');assert.match(pack.draft,/2026-11-30/);assert.match(pack.draft,/I have not received written confirmation/);
  assert.equal(createIssuePack({...facts(),kind:'urgent-notice'},council,'2026-12-03').track.due,'');
});
test('all supported issues stay within draft limits and use evidence labels rather than attachments',()=>{
  for(const kind of Object.keys(ISSUE_KINDS)){const pack=createIssuePack({...facts(),kind,what:'a'.repeat(1000),outcome:'b'.repeat(500),reference:'r'.repeat(80),deadline:'2026-12-05',evidence:['bill','payment','application','reply','notice','contacts']},council,'2026-12-03');assert(pack.draft.length<4000);assert.match(pack.draft,/No documents are attached/);}
});
test('reject unsupported routes, invented evidence, invalid dates and overlong input',()=>{
  for(const change of [{kind:'unknown'},{intent:'tribunal'},{what:''},{outcome:'a'.repeat(501)},{reference:'a\nb'},{confirmation:'maybe'},{evidence:['uploaded-bank-record']},{evidence:['bill','bill']},{contactDate:'2027-01-01'},{deadline:'2026-02-30'}])assert.throws(()=>createIssuePack({...facts(),...change},council,'2026-12-03'));
});
test('agent seeds preserve the exact reviewed message and cannot smuggle consent or extra facts',()=>{
  const seed={task:'billing',goal:'Follow up my existing query',message:'  Exact text\nwith newlines.  '};
  assert.deepEqual(validateAgentSeed(seed),seed);
  for(const bad of [{...seed,aiConsent:true},{...seed,confirmed:true},{...seed,facts:{}},{...seed,task:'moving'},{...seed,message:'x'.repeat(4001)},{...seed,message:''}])assert.throws(()=>validateAgentSeed(bad));
});

test('reviewed case survives serialisation and later edits replace the same case without discarding acknowledgement or log',()=>{
 const input={...facts(),kind:'urgent-notice',noticeStage:'summons',deadline:'2026-12-10',checkDate:'2026-12-05',hearingDate:'2026-12-12'};
 const reviewed='Resident-edited wording: synthetic case only.';
 const created=caseFromIssue(createIssuePack(input,council),input,reviewed,null,'case-synthetic');
 const restored=JSON.parse(JSON.stringify(created));
 assert.equal(restored.issue.draft,reviewed);assert.deepEqual(restored.issue.facts,input);assert.equal(restored.type,'summons');assert.equal(restored.dateKind,'notice');assert.equal(validStoredIssue(restored.issue),true);
 restored.status='Awaiting council';restored.logs.push({date:'2026-12-03',text:'Synthetic acknowledgement received'});
 const edited={...input,deadline:'2026-12-09',checkDate:'2026-12-06'};
 const updated=caseFromIssue(createIssuePack(edited,council),edited,'New reviewed message',restored,'unused');
 assert.equal(updated.id,'case-synthetic');assert.equal(updated.due,'2026-12-09');assert.equal(updated.checkDate,'2026-12-06');assert.equal(updated.issue.facts.reference,input.reference);assert.equal(updated.status,'Awaiting council');assert.deepEqual(updated.logs,restored.logs);assert.equal(restored.issue.draft,reviewed);
});
test('hearing dates remain distinct and take priority only when earlier than a notice deadline',()=>{
 const pack=createIssuePack({...facts(),kind:'urgent-notice',noticeStage:'summons',deadline:'2026-12-20',hearingDate:'2026-12-10',checkDate:'2026-12-05'},council);
 assert.equal(pack.track.type,'summons');assert.equal(pack.track.due,'2026-12-10');assert.equal(pack.track.dateKind,'hearing');assert.equal(pack.track.deadline,'2026-12-20');assert.match(pack.track.notes,/Hearing date copied/);
 const blank=createIssuePack({...facts(),kind:'urgent-notice',noticeStage:'enforcement',hearingDate:''},council);assert.equal(blank.track.dateKind,'unknown');assert.equal(blank.track.due,'');
});
test('stored issues reject credential-like extra fields and malformed dates without retaining them',()=>{
 const valid={facts:facts(),draft:'Reviewed message'};
 assert.equal(validStoredIssue(valid),true);
 for(const bad of [{...valid,password:'x'},{...valid,facts:{...facts(),password:'x'}},{...valid,draft:''},{...valid,facts:{...facts(),hearingDate:'2026-02-30'}}])assert.equal(validStoredIssue(bad),false);
});

test('editing a case with linked redacted evidence preserves evidence and replaces only its generated issue summary',()=>{
 const input=facts(),pack=createIssuePack(input,council),created=caseFromIssue(pack,input,'Original draft',null,'linked-case');
 const evidence='Reviewed document: b2d223c4-bb24-4783-96d8-212a84204129\nEvidence kind: attach\nResident attached this reviewed copy.\n\nPrevious case notes:\n';
 created.notes=evidence+created.notes;
 const edited={...input,confirmation:'yes'},updated=caseFromIssue(createIssuePack(edited,council),edited,'Edited draft',created);
 assert(updated.notes.startsWith(evidence));assert.match(updated.notes,/Written confirmation: received/);assert.doesNotMatch(updated.notes,/Written confirmation: unsure/);assert.equal(updated.issue.draft,'Edited draft');
 const repeated=caseFromIssue(createIssuePack(edited,council),edited,'Edited draft',updated);assert.equal(repeated.notes,updated.notes);
});
