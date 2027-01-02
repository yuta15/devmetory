import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToString} from 'react-dom/server';
import * as echarts from 'echarts';
const server=await createServer({server:{middlewareMode:true,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const h=React.createElement;
const render=component=>renderToString(component).replace(/<!--.*?-->/g,'');
try{
 const {SimilarityView}=await server.ssrLoadModule('/src/similarity-view.tsx');
 const {initialNavigation,openPage,drill,goBack,primaryPages,defaultTaskFilter}=await server.ssrLoadModule('/src/analysis-context.ts');
 const {actionCounts,memberIds,timeKey,timeWindow}=await server.ssrLoadModule('/src/analysis-scope.ts');
 const {indexSnapshot,selectRecords,groupRecords,summarizeSessions,knownTotal}=await server.ssrLoadModule('/src/analysis-data.ts');
 const {prepareMetrics}=await server.ssrLoadModule('/server/metrics.ts');
 const {Overview}=await server.ssrLoadModule('/src/overview.tsx');
 const {FileReferences}=await server.ssrLoadModule('/src/file-references.tsx');
 const {PeriodTrends}=await server.ssrLoadModule('/src/period-trends.tsx');
 const {aroundChange}=await server.ssrLoadModule('/src/period-analysis.ts');
 const {emptySnapshot}=await server.ssrLoadModule('/src/snapshot.ts');
 const {Behavior}=await server.ssrLoadModule('/src/behavior.tsx');
 const {SessionSummary}=await server.ssrLoadModule('/src/session-summary.tsx');
 const {PeriodControls}=await server.ssrLoadModule('/src/period-controls.tsx');
 const {TrendCharts,trendAxisMax}=await server.ssrLoadModule('/src/trend-charts.tsx');
 const {chartOptions}=await server.ssrLoadModule('/src/charts.tsx');
 const {cohortDefaults}=await server.ssrLoadModule('/src/similarity.ts');
 const {exploreDefaults}=await server.ssrLoadModule('/src/analysis-context.ts');
 const {Explore}=await server.ssrLoadModule('/src/explore.tsx');
 const {PercentField}=await server.ssrLoadModule('/src/number-field.tsx');
 const {WorkView}=await server.ssrLoadModule('/src/work-view.tsx');
 const {indexActivity}=await server.ssrLoadModule('/server/process.ts');
 const {activitySessions,activityTotals,activityCoverage,parentOverlap,overlapSignals,signalTotals}=await server.ssrLoadModule('/src/activity-cost.ts');
 const {ActivityCosts,ActivityPeriod,ActivityTimeline}=await server.ssrLoadModule('/src/activity-cost-view.tsx');
 const row=(id,total)=>({id,total,model:'m',effort:'low',role:'main',events:10,uncached:10,output:2,users:1,reads:4,searches:1,edits:2,tests:1,work:'design',complete:true,date:'2026-12-29'});
 const rows=[row('a',100),row('b',120),row('c',110),row('d',500)];
 const html=render(h(SimilarityView,{rows,actions:[],prompts:[],ready:true,onSelect:()=>{},options:cohortDefaults,onOptions:()=>{}}));
 assert.ok(html.includes('比較する作業')&&html.includes('総トークンが特に大きかった作業'));
 assert.ok(!html.includes('基準セッション（ID'));
 const empty=render(h(SimilarityView,{rows:rows.slice(0,1),actions:[],prompts:[],ready:true,onSelect:()=>{},options:cohortDefaults,onOptions:()=>{}}));
 assert.ok(empty.includes('比較に必要な記録が足りません')&&!empty.includes('近い作業の中央値の1.5倍以上だった割合'));
 const session=render(h(SessionSummary,{row:rows[0],rows,actions:[],prompts:[]}));
 assert.ok(session.includes('session-kpis')&&session.includes('操作の内訳')&&session.includes('近い作業と比較する'));
 const work=render(h(WorkView,{actions:[],files:[],agents:[],tokens:{a:100},covered:new Set(['a']),ready:true}));
 assert.ok(!work.includes('セッション別の根拠')&&!work.includes('work-sessions'));
 const a={start:'2026-12-20',end:'2026-12-23'},b={start:'2026-12-24',end:'2026-12-27'};
 const controls=render(h(PeriodControls,{a,b:a,onA:()=>{},onB:()=>{}}));assert.ok(controls.includes('AとBが同じ期間です'));
 const period=render(h(Explore,{rows:[row('a',100)],other:[row('b',300)],mode:'compare',options:exploreDefaults,onOptions:()=>{},onCohort:()=>{},periods:{a,b,excludedA:0,excludedB:0}}));
 assert.ok(period.includes('A 基準期間')&&period.includes('B 比較期間')&&period.includes('2026/12/20')&&period.includes('2026/12/24')&&period.includes('+200%'));
 assert.ok(period.includes('期間 A、更新イベント数 0〜20 の作業内容を開く（1件）'));
 const validControls=render(h(PeriodControls,{a,b,onA:()=>{},onB:()=>{},directory:h('div',null,'対象ディレクトリ')}));
 assert.ok(validControls.includes('filters period-filters')&&validControls.includes('対象ディレクトリ')&&validControls.includes('A 基準期間')&&validControls.includes('B 比較期間'));
 assert.ok(!validControls.includes('period-picker')&&!period.includes('period-legend')&&!period.includes('period-value-a'));
 const base=initialNavigation('/repo');
 Object.assign(base.view,{range:b,source:'codex',model:'m',periodOptions:{...exploreDefaults,y:'output',effort:'low'}});
 const fromPeriod=openPage(base,'period');
 const cohort={range:a,ids:new Set(['outlier','missing']),label:'期間 A · 更新イベント数 0〜20'};
 const periodWork=drill(fromPeriod,{page:'work',periodCohort:cohort});
 assert.deepEqual(periodWork.view.range,a);
 assert.equal(periodWork.view.periodCohort.from,'period');
 assert.equal(periodWork.view.periodCohort.value.ids,cohort.ids);
 const periodBehavior=drill(periodWork,{page:'behavior',work:'implementation'});
 const fromBehavior=drill(periodBehavior,{page:'session',behavior:'read'});
 assert.equal(fromBehavior.view.behavior.from,'behavior');
 assert.equal(fromBehavior.view.work.from,'work');
 assert.equal(fromBehavior.view.source,'codex');
 assert.equal(goBack(fromBehavior).view,periodBehavior.view);
 assert.equal(goBack(goBack(goBack(fromBehavior))).view,fromPeriod.view);
 assert.equal(openPage(fromBehavior,'overview').view.range,b);
 assert.equal(openPage(fromBehavior,'overview').view.periodCohort,undefined);
 assert.deepEqual(primaryPages,['overview','tasks','behavior']);
 const workPage=openPage(base,'work');
 const workComparison=drill(workPage,{page:'work',work:'implementation'});
 assert.equal(workComparison.view.compareOpen,true);
 assert.equal(workComparison.view.work.value,'implementation');
 assert.equal(goBack(workComparison).view,workPage.view);
 workComparison.view.cohortOptions={...cohortDefaults,metric:'reads',tolerance:.25};
 assert.equal(goBack(drill(workComparison,{page:'session',session:'outlier'})).view.cohortOptions,workComparison.view.cohortOptions);
 const periodFile=drill(fromPeriod,{page:'behavior',periodCohort:cohort,filePath:'/repo/AGENTS.md'});
 const fileSession=drill(periodFile,{page:'session',reference:'/repo/AGENTS.md',session:'missing',activityLine:5});
 assert.equal(fileSession.view.reference.value,'/repo/AGENTS.md');
 assert.equal(fileSession.view.periodCohort.value.ids,cohort.ids);
 assert.equal(fileSession.view.activityLine,5);
 assert.equal(goBack(fileSession).view.filePath,'/repo/AGENTS.md');
 assert.equal(aroundChange('2026-02-30',b),null);
 assert.deepEqual(aroundChange('2026-01-02',b),{a:{start:'2025-12-29',end:'2026-01-01'},b:{start:'2026-01-02',end:'2026-01-05'}});

 const before='2026-12-23T14:59:59.999Z',early='2026-12-23T15:00:00Z',late='2026-12-23T15:59:59.999Z',next='2026-12-23T16:00:00Z';
 const hour={key:'2026-12-24 00:00',unit:'時間'};
 const month={key:'2026-12',unit:'月'};
 assert.equal(timeKey(early,'時間'),hour.key);
 assert.equal(timeKey('2026-12-27T14:59:59Z','週'),'2026-12-21');
 assert.equal(timeKey('2026-12-27T15:00:00Z','週'),'2026-12-28');
 assert.deepEqual(timeWindow(b,{key:'2026-12-21',unit:'週'}),timeWindow(b));
 assert.deepEqual(timeWindow(b,hour),{start:Date.parse(early),end:Date.parse(next)});
 assert.equal(timeWindow(b,month).start,Date.parse(early));
 assert.equal(timeWindow({start:'',end:''},{key:'2026-12',unit:'月'}).end,Date.parse('2026-12-31T15:00:00Z'));
 assert.equal(timeWindow(b,{key:'2026-12-23',unit:'日'}).start,timeWindow(b,{key:'2026-12-23',unit:'日'}).end);
 const token=(session_id,timestamp,total_tokens)=>({session_id,timestamp,event_no:3,total_tokens,input_tokens:total_tokens,output_tokens:0,cached_input_tokens:0,reasoning_output_tokens:0,source:'delta',mismatch:0});
 const action=(session_id,timestamp,kind,line_no=4)=>({session_id,timestamp,kind,line_no,target:null,amount:null});
 const context=(session_id,timestamp,model,line_no)=>({session_id,timestamp,model,line_no,kind:'context',effort:'low',cwd:'/repo',name:null,call_id:null});
 const snapshot={...emptySnapshot,cwds:{outlier:'/repo/sub',missing:'/repo',zero:'/repo',partial:'/repo',mixed:'/repo',outsider:'/repository',otherAgent:'/repo'},sources:{otherAgent:'claude-code'},
  tokens:[token('outlier',early,120000001),token('zero',late,0),token('partial',before,1),token('partial',late,null),token('outsider',late,7),token('otherAgent',late,8)],
  activity:[context('outlier',early,'m',1),context('missing',early,'m',1),context('zero',late,'m',1),context('partial',before,'m',1),context('mixed',before,'older',1),context('mixed',late,'m',2),context('outsider',late,'m',1),context('otherAgent',late,'m',1)],
  actions:[action('outlier',early,'edit'),action('missing',early,'read'),action('missing',late,'read',5),action('missing',next,'test',6),action('partial',late,'read')],
  behaviorIds:['outlier','missing','partial'],files:[{session_id:'outlier',timestamp:early,line_no:4,operation:'edit',path:'demo.ts',category:'source',scope:'inside_cwd',evidence:'static'}],
 };
 const index=indexSnapshot(snapshot);
 assert.equal(index.model.get('mixed'),'複数');
 assert.equal(index.work.get('outlier'),'implementation');
 const selectView=drill(base,{page:'behavior',bucket:hour}).view;
 const members=memberIds(index.ids,selectView,snapshot.sources,snapshot.cwds,index.model,index.work,index.intent);
 assert.deepEqual([...members],['outlier','missing','zero','partial']);
 const records=selectRecords(snapshot,members,timeWindow(b,hour));
 assert.equal(knownTotal(records.tokens,'total_tokens'),120000001);
 assert.deepEqual([...actionCounts(records.actions,'read')],[['missing',2],['partial',1]]);
 const exact=memberIds(index.ids,{...selectView,periodCohort:{value:cohort,from:'period'}},snapshot.sources,snapshot.cwds,index.model,index.work,index.intent);
 assert.deepEqual([...exact],['outlier','missing']);
 const onlyWork=memberIds(index.ids,periodBehavior.view,snapshot.sources,snapshot.cwds,index.model,index.work,index.intent);
 assert.deepEqual([...onlyWork],['outlier']);
 const pathEvidence={session_id:'missing',timestamp:late,line_no:5,operation:'read',path:'/repo/AGENTS.md',category:'agent_guide',scope:'inside_cwd',evidence:'static'};
 const scope={page:'behavior',range:b,source:'',directory:'',model:'',unit:'日'};
 const jan1='2026-12-31T15:00:00Z',jan2='2027-01-01T15:00:00Z';
 const boundaryUsage=prepareMetrics({...emptySnapshot,cwds:snapshot.cwds,tokens:[
  token('outlier',jan2,20),token('outlier',jan1,5),token('outlier','2027-01-01T14:59:59.999Z',0),
  token('outlier','2026-12-31T14:59:59.999Z',2),
 ],activity:[context('outlier','2027-01-03T00:00:00Z','m',1)]});
 assert.equal(boundaryUsage.metadata.latest,'2027-01-03T00:00:00Z');
 assert.equal(prepareMetrics({...emptySnapshot,activity:[context('outlier',late,'m',1)],files:[pathEvidence]}).metadata.latest,late);
 const january1={start:'2027-01-01',end:'2027-01-01'};
 for(const page of ['overview','usage','work','behavior','period']){
  const result=boundaryUsage.metrics({...scope,page,range:january1,baseline:{start:'2026-12-31',end:'2026-12-31'}});
  assert.equal(result.current.updates,2);
  assert.equal(result.current.total.total,5);
  if(page==='period'){
   assert.equal(result.period.a.usage.total,2);
   assert.deepEqual(result.period.weekly,[{key:'2026-12-28',group:'総トークン',value:5}]);
  }
 }
 const {timeline:openEnd}=boundaryUsage.metrics({...scope,page:'overview',range:{start:'2026-12-30',end:''}});
 assert.deepEqual(openEnd.map(row=>[row.key,row.total]),[['2026-12-30',null],['2026-12-31',2],['2027-01-01',5],['2027-01-02',20]]);
 const {timeline:openStart}=boundaryUsage.metrics({...scope,page:'usage',range:{start:'',end:'2027-01-03'}});
 assert.deepEqual(openStart.map(row=>row.key),['2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
 assert.deepEqual(boundaryUsage.metrics({...scope,page:'overview',range:{start:'2027-01-04',end:''}}).timeline,[]);
 const monthly=boundaryUsage.metrics({...scope,page:'usage',unit:'月',range:{start:'2026-12-31',end:'2027-02-01'}});
 assert.deepEqual(monthly.timeline.map(row=>[row.key,row.total]),[['2026-12',2],['2027-01',25],['2027-02',null]]);
 const browseProps={files:prepareMetrics({...snapshot,files:[pathEvidence]}).metrics(scope).files,index,sources:{},onPath:()=>{},onSession:()=>{}};
 assert.ok(render(h(FileReferences,{...browseProps,path:''})).includes('/repo/AGENTS.md'));
 assert.ok(render(h(FileReferences,{...browseProps,path:pathEvidence.path})).includes('参照したセッション'));
 const overviewProps={unit:'日',choice:'',onChoice:()=>{},onAxis:()=>{},onDrill:()=>{}};
 const overview=(tokens)=>prepareMetrics({...snapshot,tokens:[token('outlier',before,10),...tokens]})
  .metrics({...scope,page:'overview'});
 const summary=render(h(Overview,{...overviewProps,metrics:overview([token('zero',late,0)])}));
 assert.ok(summary.includes('観測セッション')&&summary.includes('-100%'));
 const incomplete=render(h(Overview,{...overviewProps,metrics:overview([token('zero',late,0),token('partial',late,null)])}));
 assert.ok(incomplete.includes('使用量記録が不足')&&!incomplete.includes('-100%'));
 const periodData=prepareMetrics({...snapshot,tokens:[],activity:[],actions:[],files:[pathEvidence]})
  .metrics({...scope,page:'period',baseline:a}).period;
 const composition=render(h(PeriodTrends,{data:periodData,periodA:a,periodB:b,onCohort:()=>{}}));
 assert.ok(composition.includes('A 0 件 · B 1 件')&&composition.includes('100.0%'));
 const byId=Object.fromEntries(summarizeSessions(groupRecords(records),members,snapshot,index,timeWindow(b,hour)).map(row=>[row.id,row]));
 assert.equal(byId.missing.total,null);
 assert.equal(byId.missing.reads,2);
 assert.equal(byId.missing.complete,false);
 assert.equal(byId.zero.total,0);
 assert.equal(byId.partial.total,null);
 assert.equal(byId.partial.complete,false);
 assert.equal(byId.outlier.complete,true);
 const baselineWindow=timeWindow({start:'2026-12-23',end:'2026-12-23'});
 const baselineRecords=groupRecords(selectRecords(snapshot,members,baselineWindow));
 const baselineRows=summarizeSessions(baselineRecords,baselineRecords.tokens.keys(),snapshot,index,baselineWindow);
 const compareRecords=groupRecords(selectRecords(snapshot,members,timeWindow(b)));
 const compareRows=summarizeSessions(compareRecords,compareRecords.tokens.keys(),snapshot,index,timeWindow(b));
 assert.deepEqual(baselineRows.map(row=>[row.id,row.complete]),[['partial',false]]);
 assert.deepEqual(compareRows.filter(row=>row.complete).map(row=>row.id),['outlier','zero']);
 const actionOnly=render(h(SessionSummary,{row:byId.missing,rows:[],actions:records.actions,prompts:[]}));
 assert.ok(actionOnly.includes('使用量の更新記録がありません')&&!actionOnly.includes('近い作業と比較する'));
 const usage=(id,line,total,stamp=early)=>({...token(id,stamp,total),event_no:line});
 const tagged=(id,line,kind,target,stamp=early,amount=null)=>({...action(id,stamp,kind,line),target,amount});
 const tool=(id,line,phase,stamp=early)=>[tagged(id,line,'work_phase',phase,stamp),tagged(id,line,'observed_event','CommandExecution',stamp)];
 const link=(id,event,line)=>({session_id:id,event_no:event,line_no:line,method:'codex_window'});
 const taskActivity=(session_id,line_no,kind,call_id,timestamp=early)=>
  ({session_id,line_no,kind,call_id,timestamp,cwd:'/repo',name:null,model:kind==='context'?'m':null,effort:null});
 const priced={...usage('parent',6,100),input_tokens:80,cached_input_tokens:40,
  cache_write_input_tokens:10,output_tokens:20,reasoning_output_tokens:15};
 const phaseFixture={...emptySnapshot,cwds:{parent:'/repo',child:'/repo',claude:'/repo'},sources:{claude:'claude-code'},
  agents:[{session_id:'parent',source:'cli'},{session_id:'child',parent_id:'parent'}],
  activity:[taskActivity('parent',1,'context',null),taskActivity('parent',2,'task_started','t1'),
   taskActivity('parent',3,'turn_started','t1'),taskActivity('parent',10,'task_complete','t1'),
   taskActivity('parent',11,'turn_complete','t1'),taskActivity('parent',12,'task_started','t2'),
   taskActivity('parent',15,'turn_aborted','t2'),taskActivity('child',1,'task_started','child'),
   taskActivity('claude',1,'user_message_fallback',null)],
  actions:[tagged('parent',4,'process_cue','design'),tagged('parent',5,'edit',null),tagged('parent',5,'tool_call','Edit'),
   tagged('parent',7,'process_cue','verify'),tagged('parent',8,'test',null),tagged('parent',8,'tool_call','Bash'),
   tagged('parent',12,'process_boundary',null),tagged('parent',13,'git',null),tagged('parent',13,'tool_call','Bash')],
  files:[{...pathEvidence,session_id:'parent'},{...pathEvidence,session_id:'parent',line_no:9}],
  tokens:[priced,usage('parent',9,0),usage('parent',14,null),usage('child',2,5)],
  usageLinks:[{...link('parent',6,5),method:'assistant_response'},{...link('parent',9,8),method:'assistant_response'}],
 };
 const backend=prepareMetrics(phaseFixture);
 const taskScope={...scope,page:'work'};
 const phaseResult=backend.metrics(taskScope);
 assert.deepEqual(phaseResult,backend.metrics(taskScope));
 assert.deepEqual([phaseResult.task.count,phaseResult.task.completed,phaseResult.task.eligible,phaseResult.task.average],[2,1,1,100]);
 assert.deepEqual(phaseResult.task.phases.map(row=>[row.phase,row.tasks,row.share]),[['design',1,.5],['unknown',1,.5],['verify',1,.5]]);
 assert.equal(phaseResult.phases.reduce((sum,row)=>sum+(row.tokens??0),0),105);
 assert.equal(phaseResult.phases.find(row=>row.phase==='design').tokens,100);
 assert.equal(phaseResult.phases.find(row=>row.phase==='verify').tokens,0);
 const usageResult=backend.metrics({...scope,page:'usage'});
 assert.equal(usageResult.current.total.total,105);
 assert.equal(usageResult.current.cacheRate,40/85);
 assert.equal(usageResult.current.reasoning.total,15);
 assert.ok(!Object.hasOwn(usageResult,'costs'));
 const behaviorResult=backend.metrics(scope);
 assert.deepEqual(behaviorResult.operations.map(row=>row.kind),['edit','git','test']);
 assert.equal(behaviorResult.agents.children,1);
 assert.deepEqual(behaviorResult.files.map(row=>[row.count,row.repeated]),[[2,1]]);
 assert.equal(backend.metrics({...taskScope,source:'claude-code'}).task.count,0);
 const compositionData=phaseResult.taskComposition;
 const overviewTasks=backend.metrics({...scope,page:'overview'});
 assert.deepEqual([overviewTasks.task.sessions,overviewTasks.task.averagePerSession,compositionData.eligible],[1,2,2]);
 assert.ok(render(h(Overview,{...overviewProps,metrics:overviewTasks})).includes('1セッションあたりのタスク数'));
 assert.deepEqual(compositionData.composition.operations.rows.map(row=>[row.kind,row.count,row.share]),
  [['edit',1,1/3],['git',1,1/3],['test',1,1/3]]);
 assert.deepEqual(compositionData.composition.phases.find(row=>row.phase==='design')?.operations.rows,
  [{kind:'edit',count:1,share:1}]);
 assert.deepEqual(compositionData.composition.phases.filter(row=>row.tokenTasks).map(row=>[row.phase,row.averageTokens,row.tokenTasks]),
  [['design',100,1],['verify',0,1]]);
 assert.equal(compositionData.composition.phases.find(row=>row.phase==='unassigned').averageTokens,null);
 assert.deepEqual(compositionData.items.map(row=>[row.line,row.complete]),[[12,false],[2,true]]);
 const {TaskOverview,TaskList,TaskLedgerDetail,OperationLedger}=await server.ssrLoadModule('/src/task-ledger.tsx');
 const taskFilter={...defaultTaskFilter,min:0,max:0};
 const ranged={...scope,range:{start:'2026-12-22',end:'2026-12-24'}};
 // Two uses of one path on a single observed command must survive the normalized file projection.
 const readPath='/repo/read.txt';
 const ledgerFixture={...phaseFixture,workReady:true,behaviorIds:['parent'],structuredIds:['parent'],
  activity:[...phaseFixture.activity,taskActivity('parent',4,'user_message',null)],
  actions:[tagged('parent',5,'observed_event','CommandExecution'),tagged('parent',5,'read',null),
   tagged('parent',5,'read_file',readPath),tagged('parent',5,'read_file',readPath),
   tagged('parent',5,'read_bytes',readPath,early,0),tagged('parent',7,'edit',null),
   tagged('parent',8,'observed_event','FileChange'),tagged('parent',8,'edit',null),
   tagged('parent',8,'edit_file',readPath)],
  files:[{...pathEvidence,path:readPath,session_id:'parent',operation:'read',line_no:5,timestamp:early},
   {...pathEvidence,path:readPath,session_id:'parent',operation:'edit',line_no:8,timestamp:early}],
  tokens:[{...priced,total_tokens:777777},usage('parent',9,0),usage('parent',14,null)],
 };
 const ledger=prepareMetrics(ledgerFixture);
 const top=ledger.metrics({...ranged,page:'overview'}).taskOverview;
 assert.deepEqual([top.completed,top.usage.total,top.averageTokens,top.averageDuration],[1,100,100,0]);
 assert.deepEqual(Object.values(top.trends).map(period=>period.rows.length),[6,30,7]);
 assert.equal(top.trends.week.rows.find(row=>row.reads.count).reads.average,2);
 assert.ok(render(h(TaskOverview,{data:top})).includes('タスクあたりの平均ファイル読込回数'));
 const ledgerScope={...ranged,page:'tasks'};
 assert.equal(ledger.metrics({...ledgerScope,taskFilter}).taskList.count,0);
 const filteredScope={...ledgerScope,taskFilter:{...taskFilter,max:150,session:'parent',taskId:'t1'}};
 const list=ledger.metrics(filteredScope).taskList;
 assert.deepEqual(ledger.dashboard(filteredScope),{taskOverview:null,taskList:list,taskLedger:null,operationLedger:null});
 assert.deepEqual(list.items.map(row=>[row.taskId,row.sessionId]),[['t1','parent']]);
 assert.equal(ledger.metrics({...ledgerScope,taskFilter:{...defaultTaskFilter,startAt:'2027-01-02T12:00'}}).taskList.count,0);
 const listHtml=render(h(TaskList,{data:list,onTask:()=>{},onFilter:()=>{}}));
 assert.ok(listHtml.includes('消費トークン下限')&&listHtml.includes('ledger-id-table')&&listHtml.includes('ledger-pagination'));
 const pendingList=render(h(TaskList,{data:list,busy:true,onTask:()=>{},onFilter:()=>{}}));
 assert.ok(pendingList.includes('aria-busy="true"')&&pendingList.includes('t1'));
 const ledgerScopeDetail={...ranged,page:'task',task:{id:'parent',line:2}};
 const taskLedger=ledger.metrics(ledgerScopeDetail).taskLedger;
 assert.deepEqual([taskLedger.total,taskLedger.input,taskLedger.output,taskLedger.cached,taskLedger.calls,taskLedger.reads,taskLedger.unique],
  [100,80,20,40,2,2,1]);
 assert.deepEqual(ledger.logSelection(ledgerScopeDetail),[{id:'parent',commands:[5],prompt:4}]);
 assert.ok(render(h(TaskLedgerDetail,{data:taskLedger})).includes('リクエスト単位の入力トークン推移'));
 const operationLedger=ledger.metrics(ranged).operationLedger;
 assert.deepEqual(operationLedger.files,[{path:readPath,reads:2,edits:1,bytes:0,measured:1}]);
 assert.equal(operationLedger.trend.reduce((n,row)=>n+row.value,0),2);
 assert.ok(render(h(OperationLedger,{data:operationLedger,unit:'日'})).includes('ファイル操作一覧'));
 const target={id:'parent',line:2};
 const detailScope={...scope,page:'task',task:target};
 const selectedTask=backend.metrics(detailScope).taskDetail;
 assert.deepEqual([selectedTask.complete,selectedTask.data.operations.total,selectedTask.data.tokens],[true,2,100]);
 assert.equal(backend.metrics({...detailScope,directory:'/outside'}).taskDetail,null);
 assert.equal(backend.metrics({...detailScope,task:{...target,line:100}}).taskDetail,null);
 const {TaskCompositionPanel,TaskDetailPage,compositionChartOptions}=await server.ssrLoadModule('/src/task-composition.tsx');
 const workComposition=render(h(TaskCompositionPanel,{data:compositionData,onTask:()=>{},onPage:()=>{},onPurpose:()=>{}}));
 assert.ok(!workComposition.includes('セッションあたりのタスク数')&&!workComposition.includes('USD'));
 assert.ok(workComposition.includes('各タスクの内訳')&&workComposition.includes('工程ごとの平均トークン')&&
  workComposition.includes('工程ごとの処理種別（割合）'));
 assert.ok(workComposition.includes('全タスクに占める主目的別の構成比（割合）'));
 assert.ok(workComposition.includes('内訳グラフの表示単位')&&workComposition.includes('絶対数'));
 const taskHtml=render(h(TaskDetailPage,{task:selectedTask}));
 assert.equal((taskHtml.match(/role="img"/g)??[]).length,3);
 assert.ok(taskHtml.includes('ログ行 2')&&!taskHtml.includes('工程ごとの平均トークン'));
 assert.ok(!taskHtml.includes('<table'));
 const purposesFixture={...phaseFixture,
  activity:[...phaseFixture.activity,
   taskActivity('parent',4,'user_message',null),taskActivity('parent',5,'tool_call','tool'),
   taskActivity('parent',7,'user_message',null),
   taskActivity('parent',13,'user_message',null),
   taskActivity('parent',16,'turn_started','t3'),taskActivity('parent',17,'tool_call','other'),
   taskActivity('parent',18,'user_message',null),
  ],
  actions:[...phaseFixture.actions,
   tagged('parent',4,'work_intent_hint','implementation'),tagged('parent',4,'work_intent_hint','bugfix'),
   tagged('parent',7,'work_intent_hint','review'),
   tagged('parent',13,'work_intent_hint','investigation'),tagged('parent',13,'work_intent_hint','review'),
   tagged('parent',18,'work_intent_hint','design'),
  ],
 };
 const purposeBackend=prepareMetrics(purposesFixture);
 const purposeData=purposeBackend.metrics(taskScope).taskComposition;
 assert.deepEqual(purposeData.purposes.map(row=>[row.purpose,row.tasks,row.share,row.eligible,row.tokens,row.known,row.updates]),
  [['implementation',1,1/3,1,100,2,2],['mixed',1,1/3,1,null,0,1],['unknown',1,1/3,0,null,0,0]]);
 const byPurpose=purposeBackend.metrics({...taskScope,taskPurpose:'implementation'}).taskComposition;
 assert.deepEqual(byPurpose.items.map(row=>[row.line,row.purpose]),[[2,'implementation']]);
 assert.deepEqual(byPurpose.purposes,purposeData.purposes);
 assert.deepEqual(byPurpose.processing.rows.map(row=>row.kind),['edit','test']);
 assert.equal(purposeBackend.metrics({...detailScope}).taskDetail.purpose,'implementation');
 const purposeHtml=render(h(TaskCompositionPanel,{data:byPurpose,onTask:()=>{},onPage:()=>{},onPurpose:()=>{}}));
 assert.ok(purposeHtml.includes('タスク主目的別の内訳')&&purposeHtml.includes('目的不明')&&purposeHtml.includes('実装・修正の処理'));
 const shareChart=chartOptions([{key:'処理数',group:'工程',value:100/3}],compositionChartOptions('share','件',150),'bar',true);
 const countChart=chartOptions([{key:'トークン数',group:'工程',value:123456789}],compositionChartOptions('count','トークン',150),'bar',true);
 assert.deepEqual([shareChart.xAxis.max,shareChart.tooltip.trigger,shareChart.tooltip.valueFormatter(100/3)],[100,'item','33.3%']);
 assert.deepEqual([countChart.xAxis.max,countChart.tooltip.trigger,countChart.tooltip.valueFormatter(123456789)],
  [undefined,'item','123,456,789 トークン']);
 assert.equal(compositionChartOptions('count','件',150).tooltip.valueFormatter(7),'7 件');
 const workNavigation=openPage(base,'work');
 workNavigation.view.taskListPage=2;
 const taskNavigation=drill(workNavigation,{page:'task',task:target});
 assert.equal(taskNavigation.view.page,'task');
 assert.equal(taskNavigation.view.task,target);
 assert.equal(goBack(taskNavigation).view.taskListPage,2);
 assert.equal(openPage(taskNavigation,'overview').view.task,undefined);
 const crossFixture={...phaseFixture,
  activity:[...phaseFixture.activity,
   taskActivity('parent',16,'turn_started','t3'),taskActivity('parent',26,'turn_complete','t3'),
   taskActivity('parent',27,'turn_started','partial'),
   taskActivity('outside',1,'turn_started','outside',before),taskActivity('outside',2,'turn_complete','outside',before),
   taskActivity('outside',3,'context',null,early)],
  agents:[...phaseFixture.agents,{session_id:'outside',source:'cli'}],
  cwds:{...phaseFixture.cwds,outside:'/repo'},
  actions:[...phaseFixture.actions,tagged('parent',16,'process_boundary',null),
   tagged('parent',17,'process_cue','design'),tagged('parent',18,'search',null),tagged('parent',18,'tool_call','Grep'),
   tagged('parent',20,'process_cue','review'),tagged('parent',21,'git',null),tagged('parent',21,'tool_call','Bash')],
  tokens:[...phaseFixture.tokens,usage('parent',19,300),usage('parent',22,20),usage('parent',23,33),usage('parent',24,7)],
  usageLinks:[...phaseFixture.usageLinks,
   ...[[19,18],[22,18],[22,21],[23,13],[24,21]].map(([event,line])=>({...link('parent',event,line),method:'assistant_response'}))],
 };
 const crossMetrics=prepareMetrics(crossFixture).metrics(taskScope);
 const cross=crossMetrics.taskComposition;
 assert.deepEqual([crossMetrics.task.sessions,crossMetrics.task.averagePerSession,cross.count,cross.eligible],[2,2,4,3]);
 const crossPhases=new Map(cross.composition.phases.map(row=>[row.phase,row]));
 assert.equal(crossPhases.get('design').averageTokens,200);
 assert.equal(crossPhases.get('review').averageTokens,7);
 assert.equal(crossPhases.get('mixed').tokens,20);
 assert.equal(crossPhases.get('unassigned').tokens,33);
 assert.equal(cross.composition.tokens,460);
 const other=cross.composition.chartPhases.find(row=>row.phase==='other');
 assert.deepEqual([other.operations.total,other.tokens,other.tokenShare],[1,53,53/460]);
 assert.ok(cross.composition.chartPhases.every(row=>!['unknown','mixed','unassigned','unknown_use'].includes(row.phase)));
 assert.equal(cross.composition.chartPhases.reduce((sum,row)=>sum+row.operations.total,0),cross.composition.operations.total);
 assert.equal(cross.composition.chartPhases.reduce((sum,row)=>sum+(row.tokens??0),0),cross.composition.tokens);
 assert.equal(crossPhases.get('design').operations.rows.reduce((sum,row)=>sum+row.count,0),2);
 assert.equal(cross.items[0].unavailable,'missing_end');
 const longList={...phaseFixture,activity:Array.from({length:21},(_,i)=>[
  taskActivity('parent',3*i+1,'turn_started',String(i)),taskActivity('parent',3*i+2,'turn_complete',String(i)),
 ]).flat(),actions:[],tokens:[],usageLinks:[]};
 const pagesBackend=prepareMetrics(longList);
 const ledgerPage=pagesBackend.metrics({...taskScope,page:'tasks',taskFilter:{...defaultTaskFilter,page:1}}).taskList;
 assert.equal(ledgerPage.items.length,10);
 assert.equal(ledgerPage.page,1);
 const firstPage=pagesBackend.metrics(taskScope).taskComposition;
 const secondPage=pagesBackend.metrics({...taskScope,taskPage:1}).taskComposition;
 assert.equal(firstPage.items.length,20);
 assert.equal(secondPage.items.length,1);
 assert.equal(secondPage.items[0].line,1);
 assert.deepEqual(secondPage.composition,firstPage.composition);
 const overlapFixture={...longList,activity:[
  taskActivity('parent',1,'turn_started','a'),taskActivity('parent',2,'turn_started','b'),
  taskActivity('parent',3,'turn_complete','b'),taskActivity('parent',4,'turn_started','c'),
  taskActivity('parent',5,'turn_complete','c'),taskActivity('parent',6,'turn_complete','a'),
 ]};
 const overlap=prepareMetrics(overlapFixture).metrics(taskScope).taskComposition;
 assert.equal(overlap.eligible,0);
 assert.deepEqual(overlap.items.map(row=>row.unavailable),['overlap','overlap','overlap']);
 assert.equal(backend.metrics({...scope,page:'overview'}).taskComposition,null);
 const refs=[{session_id:'parent',line_no:2,timestamp:before,operation:'read',path:'/repo/sample',category:'source',scope:'inside_cwd',evidence:'observed'},
  {session_id:'child',line_no:3,timestamp:early,operation:'read',path:'/repo/sample',category:'source',scope:'inside_cwd',evidence:'observed'}];
 const agents=[{session_id:'child',parent_id:'parent'}];
 const forCosts={...emptySnapshot,cwds:{parent:'/repo',child:'/repo'},agents,files:refs,activityLinksReady:true,
  tokens:[usage('parent',4,120000001),usage('parent',6,7),usage('parent',8,1),usage('parent',9,null),usage('child',6,0)],
  actions:[tagged('parent',1,'process_cue','investigate',before),...tool('parent',2,'investigate',before),
   tagged('parent',4,'process_cue','verify'),...tool('parent',5,'verify'),
   tagged('child',2,'process_cue','investigate'),...tool('child',3,'investigate'),
   tagged('parent',2,'duration_ms','CommandExecution',before,0),
   tagged('parent',1,'work_intent_hint','implementation'),tagged('parent',1,'work_intent_hint','review')],
  usageLinks:[link('parent',4,2),link('parent',6,2),link('parent',6,5),link('parent',8,5),link('parent',8,7),link('child',6,3)]};
 assert.deepEqual(indexSnapshot(forCosts).purposes.get('parent'),['implementation','review']);
 assert.deepEqual(indexSnapshot(forCosts).processPurposes.get('child'),['implementation','review']);
 assert.deepEqual(indexSnapshot(forCosts).purposes.get('child'),['missing']);
 const fullCosts=activitySessions(indexActivity(forCosts),['parent','child'],timeWindow({start:'',end:''}));
 const costs=activitySessions(indexActivity(forCosts),['parent','child'],timeWindow(b,hour));
 const totals=activityTotals(costs);
 assert.deepEqual(totals.map(row=>[row.phase,row.tokens,row.missing]),[['investigate',120000001,0],['verify',null,0],['mixed',7,0],['unassigned',1,1]]);
 assert.deepEqual(activityCoverage(totals),{assigned:2,known:4,missing:1,tokenSum:120000009,assignedTokens:120000001,classified:2,operations:2,context:2});
 assert.equal(activityTotals(fullCosts)[0].duration,0);
 assert.deepEqual(parentOverlap(fullCosts,agents,new Set(['parent'])).map(row=>[row.reads,row.checks,row.parentTokens,row.childTokens]),[[1,null,120000009,0]]);
 const timeline=render(h(ActivityTimeline,{session:costs[0],purposes:['implementation','review'],phase:'investigate',onPhase:()=>{}}));
 assert.ok(timeline.includes('期間外')&&timeline.includes('120,000,001 tokens')&&timeline.includes('ログ順から関連付け（推定）'));
 const workCosts=render(h(ActivityCosts,{sessions:costs,all:fullCosts,agents,purpose:'review',phase:'investigate',ready:true,onPurpose:()=>{},onPhase:()=>{},onSession:()=>{}}));
 assert.ok(workCosts.includes('調査を記録したセッション')&&workCosts.includes('共通の読込パス'));
 const costsPeriod=render(h(ActivityPeriod,{a:[costs[0]],b:[costs[1]],purpose:'',onPurpose:()=>{},onCohort:()=>{}}));
 assert.ok(costsPeriod.includes('期間 Bの調査を調べる（1件）'));
 assert.ok(!costsPeriod.includes('期間 Aの調査を調べる（1件）')); // Partial session has no comparison median.
 const costDrill=drill(fromPeriod,{page:'work',periodCohort:cohort,activityPhase:'investigate'});
 assert.equal(drill(costDrill,{page:'session',session:'outlier',activityPhase:'investigate'}).view.activityPhase,'investigate');
 const op=(line,...kinds)=>[tagged('parent',line,'observed_event','CommandExecution'),
  ...kinds.map(kind=>tagged('parent',line,kind,null))];
 const file=(id,line,stamp,operation,path,category='source')=>
  ({session_id:id,line_no:line,timestamp:stamp,operation,path,category,scope:'inside_cwd',evidence:'observed'});
 const fixture={...emptySnapshot,
  actions:[
   tagged('parent',1,'process_cue','design'),...op(2,'read'),...op(3,'read'),
   tagged('parent',4,'process_boundary',null),...op(5,'git'),...op(6,'git'),
   ...[5,6].flatMap(line=>[tagged('parent',line,'git_detail','status'),tagged('parent',line,'process_workdir','/repo')]),
   ...op(7,'test'),tagged('parent',7,'process_exit_code',null,early,1),
   ...op(8,'edit'),...op(9,'test'),tagged('parent',9,'process_command_repeat',null,early,7),
   ...op(10,'read'),...op(11,'execution'),...op(12,'agent'),tagged('parent',12,'agent_observed','wait'),
   ...Array.from({length:10},(_,i)=>op(13+i,'search')).flat(),
   ...tool('child',1,'review',late),...tool('sibling',1,'investigate',next),
  ],
  files:[file('parent',2,early,'read','/repo/AGENTS.md','agent_guide'),file('parent',3,early,'read','/repo/AGENTS.md','agent_guide'),
   file('parent',8,early,'edit','/repo/AGENTS.md','agent_guide'),file('parent',10,early,'read','/repo/AGENTS.md','agent_guide'),
   file('child',1,late,'read','/repo/AGENTS.md'),file('sibling',1,next,'read','/repo/AGENTS.md')],
  tokens:[{...usage('parent',23,42),input_tokens:40,cached_input_tokens:30,cache_write_input_tokens:5,output_tokens:2},
   usage('parent',24,99),usage('parent',25,11),usage('parent',26,0)],
  usageLinks:[link('parent',23,2),link('parent',23,3),link('parent',24,9),link('parent',24,10),
   link('parent',25,9),link('parent',26,11)],
 };
 const proc=activitySessions(indexActivity(fixture),['parent','child','sibling'],timeWindow(b));
 const parent=proc[0];
 assert.deepEqual(parent.observations.slice(0,8).map(row=>row.phase),['design','design','unknown','unknown','unknown','unknown','unknown','unknown']);
 assert.equal(parent.observations.find(row=>row.line===11).phase,'unknown');
 const local=signalTotals([parent],new Map());
 assert.deepEqual(local.map(({kind,count,tokens})=>[kind,count,tokens]).sort(),[
  ['context',1,null],['delegation',1,null],['git',1,null],['guidance',1,null],['rework',1,11],
 ]);
 assert.equal(local.find(row=>row.kind==='rework').eligible,2);
 const processTotals=activityTotals(proc);
 const design=processTotals.find(row=>row.phase==='design');
 assert.deepEqual([design.tokens,design.cached.value,design.uncached.value,design.cacheWrite.value,design.output.value],[42,30,10,5,2]);
 assert.equal(activityCoverage(processTotals).tokenSum,152);
 const scoped=indexActivity({...emptySnapshot,
  actions:[tagged('parent',0,'process_cue','change'),...op(1,'edit'),...op(2,'execution'),...op(3,'edit'),
   tagged('parent',4,'process_boundary',null),...op(5,'edit'),...op(6,'execution'),...op(7,'test'),
   tagged('parent',8,'process_cue','design'),...op(9,'other')],
  tokens:[usage('parent',20,30),usage('parent',21,40),usage('parent',22,50),usage('parent',23,60)],
  usageLinks:[link('parent',20,2),link('parent',21,6),link('parent',22,9)],
 }).get('parent');
 assert.deepEqual(scoped.usage.map(row=>row.phase),['change','unknown_use','design','unassigned']);
 assert.deepEqual(scoped.observations.find(row=>row.line===2).basis,{kind:'cue',line:0});
 assert.equal(scoped.observations.find(row=>row.line===5).phase,'unknown');
 assert.deepEqual(scoped.observations.find(row=>row.line===9).basis,{kind:'cue',line:8});
 assert.equal(activityCoverage(activityTotals([scoped])).tokenSum,180);
 const family=[...agents,{session_id:'sibling',parent_id:'parent'}];
 const relatives=overlapSignals(proc,family);
 assert.ok(relatives.get('sibling')[0].references.some(row=>row.id==='child'));
 const drillEvidence=drill(costDrill,{page:'session',session:'child',activityLine:1});
 assert.equal(drillEvidence.view.activityLine,1);
 assert.equal(drillEvidence.view.periodCohort,undefined);
 assert.equal(goBack(drillEvidence).view,costDrill.view);
 const timelineEvidence=render(h(ActivityTimeline,{session:parent,line:9,purposes:[],onPhase:()=>{}}));
 assert.ok(timelineEvidence.includes('class="activity-selected"')&&timelineEvidence.includes('工程を推定する根拠が不足'));
 const candidates=render(h(ActivityCosts,{sessions:proc,all:proc,agents:family,purpose:'',signal:'rework',ready:true,
  onPurpose:()=>{},onPhase:()=>{},onSignal:()=>{},onSession:()=>{}}));
 assert.ok(candidates.includes('該当操作 #9')&&candidates.includes('先行操作 #7'));
 const behavior=render(h(Behavior,{actions:records.actions,operations:prepareMetrics(snapshot).metrics({...scope,bucket:hour,directory:'/repo'}).operations,agents:[],covered:3,totals:{outlier:120000001},onSelectKind:()=>{}}));
 assert.ok(behavior.includes('読込を記録したセッションを開く'));
 assert.ok(!behavior.includes('検証を記録したセッションを開く'));
 const trendData=[{key:'2026-12-29',group:'初回指示',value:3},{key:'2026-12-29',group:'追加指示',value:6},{key:'2026-12-30',group:'初回指示',value:2},{key:'2026-12-30',group:'追加指示',value:null}];
 const trend=render(h(TrendCharts,{data:trendData,stack:true,options:{height:290,axes:{left:{title:'件'}}}}));
 assert.ok(trend.includes('aria-label="棒グラフと折れ線グラフ"'));
 assert.equal((trend.match(/height:290px/g)??[]).length,1);
 assert.equal(trendAxisMax(trendData,true),10);
 assert.equal(trendAxisMax(trendData,false),6);
 assert.equal(trendAxisMax([{key:'x',group:'g',value:0}],false),1);
 assert.equal(trendAxisMax([{key:'x',group:'g',value:null}],false),undefined);
 assert.ok(trendAxisMax([{key:'x',group:'g',value:120000001}],false)>=120000001);
 assert.ok(render(h(TrendCharts,{data:[trendData[0]]})).includes('折れ線グラフ'));
 assert.ok(render(h(TrendCharts,{data:[]})).includes('対象データがありません'));
 const options={yMin:0,yMax:trendAxisMax(trendData,true),axes:{left:{title:'件'}},trendOverlay:true};
 const tokenData=[{key:'2026-12-28',group:'総使用量',value:100},{key:'2026-12-29',group:'総使用量',value:240},{key:'2026-12-30',group:'総使用量',value:null},{key:'2026-12-31',group:'総使用量',value:80}];
 const tokenOptions={...options,yMax:trendAxisMax(tokenData,false),axes:{left:{title:'トークン'}}};
 for(const dark of [false,true]){
  const stacked=chartOptions(trendData,options,'bar',true,dark);
  assert.equal(stacked.yAxis.min,0);
  assert.equal(stacked.yAxis.max,10);
  assert.deepEqual(stacked.xAxis.data,['2026-12-29','2026-12-30']);
  assert.ok(stacked.series.slice(0,2).every(s=>s.type==='bar'&&s.stack==='total'));
  assert.deepEqual(stacked.series[0].data,[3,2]);
  assert.deepEqual(stacked.series[1].data,[6,null]);
  const total=stacked.series[2];
  assert.equal(total.type,'line');
  assert.deepEqual(total.data,[9,null]);
  assert.ok(!total.stack&&!total.connectNulls&&!total.smooth&&total.z>2);
  assert.equal(stacked.legend.selectedMode,false);
  const tokens=chartOptions(tokenData,tokenOptions,'bar',false,dark);
  assert.equal(tokens.series.length,2);
  assert.equal(tokens.series[0].type,'bar');
  assert.equal(tokens.series[1].type,'line');
  assert.deepEqual(tokens.series[1].data,tokens.series[0].data);
  assert.ok(!tokens.series[1].connectNulls&&tokens.series[1].z>2);
  const regular=chartOptions(tokenData,{axes:{left:{title:'トークン'}}},'bar',false,dark);
  assert.equal(regular.series.length,1);
  for(const [config,barIndex,lineIndex] of [[stacked,1,2],[tokens,0,1]]){
   const chart=echarts.init(null,null,{renderer:'svg',ssr:true,width:800,height:290});
   try{
    chart.setOption(config);
    const svg=chart.renderToSVGString();
    assert.ok(svg.includes('<svg')&&svg.includes('の推移'));
    const bar=chart.getModel().getSeriesByIndex(barIndex).getData().getItemLayout(0);
    const line=chart.getModel().getSeriesByIndex(lineIndex).getData().getLayout('points');
    assert.ok(Math.abs(bar.x+bar.width/2-line[0])<0.01);
    assert.ok(Math.abs(Math.min(bar.y,bar.y+bar.height)-line[1])<0.01);
   }finally{chart.dispose()}
  }
 }
 const n=render(h(PercentField,{label:'許容差',value:25,onChange:()=>{}}));assert.ok(n.includes('type="number"')&&n.includes('inputMode="decimal"')&&n.includes('value="25"'));
 console.log('UI render tests passed (work matching, period filters and table, bar/line overlays, shared axis and alignment, numeric entry, session summary, navigation, period scopes and missing usage).');
}finally{await server.close()}
