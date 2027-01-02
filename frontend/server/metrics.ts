import {group,groupRecords,indexSessions,indexSnapshot,recordsInWindow,selectRecords,summarizeSessions,tokenCoverage} from '../src/analysis-data';
import {memberIds,timeKey,timeWindow} from '../src/analysis-scope';
import {activitySessions,activityTotals} from '../src/activity-cost';
import {operationKind} from '../src/behavior-analysis';
import {previousRange,periodStatus,type DateRange} from '../src/period-analysis';
import {defaultTaskFilter,type Bucket,type Granularity,type TaskRef,type TaskFilter} from '../src/analysis-context';
import type {Snapshot,Usage} from '../src/snapshot';
import {indexTasks,taskSummary} from './tasks';
import {buckets,periodTrends,trend} from './period';
import {workMetrics} from './work-metrics';
import {indexActivity} from './process';
import {overviewAnchor,prepareTaskLedger} from './task-ledger';
import {indexTaskComposition} from './task-composition';

export type Scope={
 range:DateRange;directory:string;source:string;model:string;unit:Granularity;
 page:'overview'|'usage'|'work'|'behavior'|'period'|'task'|'tasks';taskFilter?:TaskFilter;baseline?:DateRange;workGrouping?:'observed'|'intent';bucket?:Bucket;work?:string;cohort?:string[];taskPage?:number;taskPurpose?:string;task?:TaskRef;
};
const fields={
 total:'total_tokens',input:'input_tokens',cached:'cached_input_tokens',cacheWrite:'cache_write_input_tokens',
 output:'output_tokens',reasoning:'reasoning_output_tokens',
} as const;

function usageTotals(rows:Usage[]){
 const components=Object.fromEntries(Object.entries(fields).map(([name,field])=>[name,tokenCoverage(rows,field)])) as
  Record<keyof typeof fields,ReturnType<typeof tokenCoverage>>;
 let eligible=0, input=0, cached=0;
 for(const row of rows){
  if(row.input_tokens==null||row.cached_input_tokens==null||row.cached_input_tokens>row.input_tokens)continue;
  eligible++;
  input+=row.input_tokens;
  cached+=row.cached_input_tokens;
 }
 return {...components,updates:rows.length,sessions:new Set(rows.map(row=>row.session_id)).size,
  cacheRate:input?cached/input:null,cacheEligible:eligible};
}

function latestTimestamp(...streams:ReadonlyArray<ReadonlyArray<{timestamp:string}>>){
 let latest:string|null=null;
 let latestTime=-Infinity;
 for(const rows of streams)for(const {timestamp} of rows){
  const time=Date.parse(timestamp);
  if(time>latestTime){latest=timestamp;latestTime=time}
 }
 return latest;
}

export function prepareMetrics(snapshot:Snapshot){
 const index=indexSessions(snapshot);
 let legacy:ReturnType<typeof indexSnapshot>|undefined;
 const noClassification=new Map<string,string>();
 const tasks=indexTasks(snapshot);
 let ledger:ReturnType<typeof prepareTaskLedger>|undefined;
 const getLedger=()=>ledger??=prepareTaskLedger(snapshot,tasks);
 let process:ReturnType<typeof indexActivity>|undefined;
 const getProcess=()=>process??=indexActivity(snapshot);
 let taskCompositionIndex:ReturnType<typeof indexTaskComposition>|undefined;
 const getTaskComposition=()=>taskCompositionIndex??=indexTaskComposition(snapshot,tasks,getProcess());
 const directories=new Set<string>();
 for(const path of Object.values(snapshot.cwds)){
  if(!path)continue;
  directories.add(path);
  const parts=path.split('/');
  for(let count=4;count<parts.length;count++)directories.add(parts.slice(0,count).join('/'));
 }
 const latest=latestTimestamp(snapshot.tokens,snapshot.activity,snapshot.actions,snapshot.files);
 const metadata={latest,directories:[...directories].sort(),
  sources:[...new Set(index.ids.map(id=>snapshot.sources[id]??'codex'))].sort(),
  models:[...new Set(index.model.values())].sort()};
 function selectMembers(scope:Scope){
  const classification=scope.work||scope.workGrouping||scope.page==='period'?(legacy??=indexSnapshot(snapshot)):undefined;
  return memberIds(index.ids,{...scope,work:scope.work?{from:'work',value:scope.work}:undefined,
   periodCohort:scope.cohort?{from:'period',value:{ids:new Set(scope.cohort),range:scope.range,label:''}}:undefined},
   snapshot.sources,snapshot.cwds,index.model,classification?.work??noClassification,classification?.intent??noClassification);
 }
 function dashboard(scope:Scope,members=selectMembers(scope),window=timeWindow(scope.range,scope.bucket)){
  const {page,range,unit,task}=scope;
  return {
   taskOverview:page==='overview'?getLedger().overview(members,window,overviewAnchor(range.end,latest)):null,
   taskList:page==='tasks'?getLedger().list(members,window,scope.taskFilter??defaultTaskFilter):null,
   taskLedger:page==='task'&&task&&members.has(task.id)?getLedger().detail(task):null,
   operationLedger:page==='behavior'?getLedger().operations(
    recordsInWindow(snapshot.files,members,window),recordsInWindow(snapshot.actions,members,window),window,unit):null,
  };
 }
 function metrics(scope:Scope){
  const {range,unit,bucket}=scope;
  const window=timeWindow(range,bucket);
  const members=selectMembers(scope);
  const records=selectRecords(snapshot,members,window);
  const observed=new Set<string>();
  for(const rows of [records.tokens,records.activity,records.actions,records.files])for(const row of rows)observed.add(row.session_id);
  const classification=legacy;
  const current=usageTotals(records.tokens);
  const task=taskSummary(tasks,members,records.tokens,window,observed,scope.page==='work'?getProcess():undefined);
  const taskComposition=scope.page==='work'?getTaskComposition().rollup(members,window,scope.taskPage,scope.taskPurpose):null;
  const taskDetail=scope.page==='task'&&scope.task?getTaskComposition().detail(members,window,scope.task):null;
  const priorRange=scope.page==='overview'?previousRange(range):null;
  const previous=priorRange?usageTotals(recordsInWindow(snapshot.tokens,members,timeWindow(priorRange))):null;
  const delta=current.total.total!==null&&current.total.count===current.updates&&previous?.total.total!=null&&
   previous.total.count===previous.updates?current.total.total-previous.total.total:null;
  const percent=delta!==null&&previous!.total.total!>0?100*delta/previous!.total.total!:null;
  const source=(id:string)=>snapshot.sources[id]??'codex';
  const dimensions={
   source,model:(id:string)=>index.model.get(id)??'不明',effort:(id:string)=>index.effort.get(id)??'不明',
   directory:(id:string)=>snapshot.cwds[id]||'不明',
  };
  const conditions=scope.page==='usage'?Object.fromEntries(Object.entries(dimensions).map(([key,label])=>[key,
   [...group(records.tokens,row=>label(row.session_id))].map(([label,rows])=>({label,...usageTotals(rows)}))
    .sort((a,b)=>(b.total.total??-1)-(a.total.total??-1)||a.label.localeCompare(b.label,'ja')),
  ])):null;
  const hours=scope.page==='usage'?[...group(records.tokens,row=>timeKey(row.timestamp,'時間').slice(-5))]
   .sort(([a],[b])=>a.localeCompare(b)).map(([key,rows])=>({key,group:'総トークン',value:tokenCoverage(rows,'total_tokens').total})):[];
  const instructions=scope.page==='usage'?[...group(records.activity.filter(row=>row.kind==='user_message'&&index.main.has(row.session_id)),
   row=>timeKey(row.timestamp,unit))].sort(([a],[b])=>a.localeCompare(b)).flatMap(([key,rows])=>{
    const first=rows.filter(row=>index.firstUser.get(row.session_id)===row.line_no).length;
    return [{key,group:'初回指示',value:first},{key,group:'追加指示',value:rows.length-first}];
   }):[];
  const durations=scope.page==='usage'?records.actions.filter(row=>row.kind==='duration_ms'&&row.amount!=null&&row.amount>=0):[];
  const phases=scope.page==='work'?activityTotals(activitySessions(getProcess(),members,window)).map(row=>({
   phase:row.phase,tokens:row.tokens,known:row.known,missing:row.missing})):[];

  // Only normalized operation rows. Outer requests, inferred inner references and
  // completion markers stay separate from this composition.
  const operations=new Map<string,number>();
  let operationCount=0,requests=0,spawnRequests=0,internalReferences=0,observedAgent=0,observedSpawn=0;
  if(scope.page==='behavior')for(const row of records.actions){
   if(row.kind==='agent_request'){requests++;spawnRequests+=Number(row.target==='spawn')}
   if(row.kind==='agent_inner_reference')internalReferences++;
   if(row.kind==='agent_observed'){observedAgent++;observedSpawn+=Number(row.target==='spawn')}
   if(operationKind(row.kind)){
    operations.set(row.kind,(operations.get(row.kind)??0)+1);
    operationCount++;
   }
  }
  const fileReads=scope.page==='behavior'?records.files.filter(row=>row.operation==='read'):[];
  const files=[...group(fileReads,row=>row.path)].map(([path,rows])=>{
   const observed=rows.filter(row=>row.evidence==='observed').length;
   const bySession=group(rows,row=>row.session_id);
   return {path,category:rows[0].category,count:rows.length,repeated:rows.length-bySession.size,
    sessions:[...bySession].map(([id,reads])=>({id,count:reads.length,observed:reads.filter(row=>row.evidence==='observed').length,
     line:reads[0].line_no})).sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id)),observed};
  }).sort((a,b)=>b.count-a.count||a.path.localeCompare(b.path));
  const childIds=new Set(snapshot.agents.filter(row=>(row.parent_id||row.source==='subagent')&&observed.has(row.session_id)).map(row=>row.session_id));
  const timeline=scope.page==='overview'||scope.page==='usage'?trend(records.tokens,unit,window):[];
  const period=scope.page==='period'&&scope.baseline&&periodStatus(scope.baseline,scope.range)==='valid'?
   periodTrends(selectRecords(snapshot,members,timeWindow(scope.baseline)),records,classification!.work,snapshot.sources,window):null;
  let workCharts=null;
  if(scope.page==='work'&&scope.workGrouping&&classification){
   const grouped=groupRecords(records);
   const useIntent=scope.workGrouping==='intent';
   const workById=useIntent?classification.intent:classification.work;
   const rows=summarizeSessions(grouped,grouped.tokens.keys(),snapshot,classification,window);
   const analysisRows=useIntent?rows.map(row=>({...row,work:workById.get(row.id)??'intent:missing'})):rows;
   const result=workMetrics(analysisRows,records.tokens,records.actions,workById,stamp=>timeKey(stamp,unit),
    buckets(records.tokens,unit,window).map(([key])=>key));
   workCharts={...result,usageByType:Object.fromEntries(result.usageByType)};
  }
  return {...dashboard(scope,members,window),current,observed:observed.size,task,taskComposition,taskDetail,priorRange,delta,percent,timeline,conditions,hours,instructions,phases,period,workCharts,
   operationTime:{sessions:new Set(durations.map(row=>row.session_id)).size,count:durations.length,
    seconds:durations.reduce((sum,row)=>sum+row.amount!,0)/1000},
   operations:[...operations].map(([kind,count])=>({kind,count,share:count/operationCount}))
    .sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind)),
   agents:{requests,spawnRequests,internalReferences,observedAgent,observedSpawn,children:childIds.size,
    usage:tokenCoverage(records.tokens.filter(row=>childIds.has(row.session_id)),'total_tokens')},
   files};
 }
 function logSelection(scope:Scope){
  const members=selectMembers(scope);
  if(scope.page==='task'&&scope.task&&members.has(scope.task.id))return getLedger().logSelection(scope.task,[]);
  if(scope.page==='behavior')return getLedger().logSelection(undefined,
   recordsInWindow(snapshot.actions,members,timeWindow(scope.range,scope.bucket)));
  return [];
 }
 return {metadata,metrics,dashboard,getProcess,logSelection};
}

export type Metrics=ReturnType<ReturnType<typeof prepareMetrics>['metrics']>;

export type DashboardMetrics=ReturnType<ReturnType<typeof prepareMetrics>['dashboard']>;
