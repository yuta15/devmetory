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
 const {initialNavigation,openPage,drill,goBack}=await server.ssrLoadModule('/src/analysis-context.ts');
 const {actionCounts,memberIds,timeKey,timeWindow}=await server.ssrLoadModule('/src/analysis-scope.ts');
 const {indexSnapshot,selectRecords,groupRecords,summarizeSessions,knownTotal}=await server.ssrLoadModule('/src/analysis-data.ts');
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
 const {indexActivity,activitySessions,activityTotals,activityCoverage,parentOverlap,overlapSignals,signalTotals}=await server.ssrLoadModule('/src/activity-cost.ts');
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
 const fromEfficiency=openPage(base,'efficiency');
 fromEfficiency.view.cohortOptions={...cohortDefaults,metric:'reads',tolerance:.25};
 assert.equal(goBack(drill(fromEfficiency,{page:'session',session:'outlier'})).view.cohortOptions,fromEfficiency.view.cohortOptions);

 const before='2026-12-23T14:59:59.999Z',early='2026-12-23T15:00:00Z',late='2026-12-23T15:59:59.999Z',next='2026-12-23T16:00:00Z';
 const hour={key:'2026-12-24 00:00',unit:'時間'};
 const month={key:'2026-12',unit:'月'};
 assert.equal(timeKey(early,'時間'),hour.key);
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
 const refs=[{session_id:'parent',line_no:2,timestamp:before,operation:'read',path:'/repo/sample',category:'source',scope:'inside_cwd',evidence:'observed'},
  {session_id:'child',line_no:3,timestamp:early,operation:'read',path:'/repo/sample',category:'source',scope:'inside_cwd',evidence:'observed'}];
 const agents=[{session_id:'child',parent_id:'parent'}];
 const forCosts={...emptySnapshot,cwds:{parent:'/repo',child:'/repo'},agents,files:refs,activityLinksReady:true,
  tokens:[usage('parent',4,120000001),usage('parent',6,7),usage('parent',8,1),usage('parent',9,null),usage('child',6,0)],
  actions:[...tool('parent',2,'investigate',before),...tool('parent',5,'verify'),...tool('child',3,'investigate'),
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
 assert.deepEqual(activityCoverage(totals),{assigned:2,known:4,missing:1,tokenSum:120000009,assignedTokens:120000001,classified:2,operations:2,context:0});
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
 assert.deepEqual(parent.observations.slice(0,8).map(row=>row.phase),['design','design','investigate','investigate','verify','repair','verify','verify']);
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
  actions:[...op(1,'edit'),...op(2,'execution'),...op(3,'edit'),
   tagged('parent',4,'process_boundary',null),...op(5,'edit'),...op(6,'execution'),...op(7,'test'),
   tagged('parent',8,'process_cue','design'),...op(9,'other')],
  tokens:[usage('parent',20,30),usage('parent',21,40),usage('parent',22,50),usage('parent',23,60)],
  usageLinks:[link('parent',20,2),link('parent',21,6),link('parent',22,9)],
 }).get('parent');
 assert.deepEqual(scoped.usage.map(row=>row.phase),['change','unknown_use','design','unassigned']);
 assert.deepEqual(scoped.observations.find(row=>row.line===2).basis,{kind:'between',before:1,after:3});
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
 assert.ok(timelineEvidence.includes('class="activity-selected"')&&timelineEvidence.includes('検証失敗と再実行の間の変更'));
 const candidates=render(h(ActivityCosts,{sessions:proc,all:proc,agents:family,purpose:'',signal:'rework',ready:true,
  onPurpose:()=>{},onPhase:()=>{},onSignal:()=>{},onSession:()=>{}}));
 assert.ok(candidates.includes('該当操作 #9')&&candidates.includes('先行操作 #7'));
 const behavior=render(h(Behavior,{actions:records.actions,agents:[],covered:3,totals:{outlier:120000001},onSelectKind:()=>{}}));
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
