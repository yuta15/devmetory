import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
// Compile only our pure analysis module. No DOM or network required.
const src=fs.readFileSync(new URL('./src/work-analysis.ts',import.meta.url),'utf8');
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {summarizeWork}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const a=(session_id,line_no,kind,target=null)=>({session_id,line_no,kind,target,timestamp:'2026-12-29T00:00:00Z',amount:null});
const f=(session_id,line_no,operation,path,category='source',evidence='observed')=>({session_id,line_no,operation,path,category,evidence,scope:'inside_cwd',timestamp:'2026-12-29T00:00:00Z'});
const agents=[{session_id:'child1',parent_id:'parent'},{session_id:'child2',parent_id:'parent'},{session_id:'unrelated',parent_id:null}];
const actions=[
 a('parent',1,'read'),a('parent',1,'observed_event','CommandExecution'),a('parent',1,'work_phase','investigate'),
 a('parent',2,'read'),a('parent',2,'work_phase','investigate'),
 a('parent',3,'edit'),a('parent',3,'work_phase','change'),
 a('parent',4,'test'),a('parent',4,'work_phase','verify'),a('parent',4,'observed_event','CommandExecution'),a('parent',4,'work_verify_run','test:abc'),a('parent',4,'work_verify_result','failed'),
 a('parent',5,'edit'),a('parent',5,'work_phase','change'),
 a('parent',6,'test'),a('parent',6,'work_phase','verify'),a('parent',6,'observed_event','CommandExecution'),a('parent',6,'work_verify_run','test:abc'),a('parent',6,'work_verify_result','exit_zero'),
 a('parent',7,'work_intent_hint','implementation'),a('parent',7,'work_intent_hint','verification'),
 a('child1',1,'read'),a('child1',1,'work_phase','investigate'),a('child2',1,'read'),a('child2',1,'work_phase','investigate'),
 a('unrelated',1,'read'),a('unrelated',1,'work_phase','investigate'),
 a('legacy',1,'test'),a('legacy',1,'work_phase','verify'),a('legacy',1,'work_verify_run','lint:def'),a('legacy',1,'work_verify_run','lint:def'),
 a('legacy',2,'test'),a('legacy',2,'work_phase','verify'),a('legacy',2,'work_verify_run','lint:def'),
 a('unknown',3,'other'),a('unknown',3,'work_phase','unknown')
];
const files=[f('parent',1,'read','/repo/AGENTS.md','agent_guide'),f('parent',1,'read','/repo/AGENTS.md','agent_guide'),f('parent',2,'read','/repo/AGENTS.md','agent_guide'),f('parent',3,'edit','/repo/a.py'),f('parent',5,'edit','/repo/a.py'),
 f('child1',1,'read','/repo/AGENTS.md','agent_guide'),f('child1',1,'read','/repo/b.py'),f('child2',1,'read','/repo/AGENTS.md','agent_guide'),f('child2',1,'read','/repo/c.py'),f('unrelated',1,'read','/repo/AGENTS.md','agent_guide')];
const d=summarizeWork(actions,files,agents,{parent:1000,child1:20,child2:30,legacy:5,unknown:null,uncollected:11,empty:0},new Set(['parent','child1','child2','legacy','unknown','empty']));
assert.equal(d.sessions.find(x=>x.id==='parent').type,'implementation');
assert.equal(d.sessions.find(x=>x.id==='parent').readCount,2);
assert.equal(d.readRepeat,1);
assert.equal(d.editRepeat,1);
assert.equal(d.inputRecords,1);
assert.equal(d.inputMatched,1);
assert.equal(d.intentCounts.length,2);
assert.equal(d.repeatRuns,2);
assert.equal(d.failedEditReruns,1);
assert.equal(d.phasePatterns.find(x=>x.key==='implementation').count,1);
assert.equal(d.phasePatterns.find(x=>x.key==='reverify').count,1);
assert.equal(d.parentPairs.length,2);
assert.equal(d.parentPairs.reduce((s,r)=>s+r.common,0),2);
assert.equal(d.siblingGroups[0].sharedOccurrences,1);
assert.equal(d.siblingGroups[0].sharedPaths,1);
assert.equal(d.sessions.find(x=>x.id==='uncollected').type,'uncollected');
assert.equal(d.sessions.find(x=>x.id==='empty').type,'no_evidence');
assert.equal(d.sessions.find(x=>x.id==='unknown').tokens,null);
assert.equal(d.workGroups.reduce((s,r)=>s+(r.total??0),0),1066);
assert.equal(d.workGroups.reduce((s,r)=>s+r.count,0),d.sessions.length);
// A filtered view with only one sibling must not infer overlap.
assert.equal(summarizeWork([],files.filter(x=>x.session_id==='child1'),agents,{},new Set()).siblingGroups.length,0);
// Same-line change cannot prove an intervening edit.
const mixed=summarizeWork([a('p',1,'work_verify_run','test:1'),a('p',1,'observed_event'),a('p',1,'work_verify_result','failed'),a('p',2,'edit'),a('p',2,'work_verify_run','test:1'),a('p',2,'observed_event')],[],[],{},new Set(['p']));
assert.equal(mixed.failedEditReruns,0);
console.log('Work aggregation tests passed');
