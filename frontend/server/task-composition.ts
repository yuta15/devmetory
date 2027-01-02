import {identified,type ActivitySession} from '../src/activity-cost';
import {group} from '../src/analysis-data';
import {operationKind} from '../src/behavior-analysis';
import type {Snapshot} from '../src/snapshot';
import type {TaskRef} from '../src/analysis-context';
import {INTENT_NAMES} from '../src/work-analysis';
import type {Task,indexTasks} from './tasks';

type Counts=Map<string,number>;
type Part={operations:Counts;tokens:number|null;known:number;updates:number};
type Parts=Map<string,Part>;
const part=():Part=>({operations:new Map(),tokens:null,known:0,updates:0});
const add=(counts:Counts,key:string,n=1)=>counts.set(key,(counts.get(key)??0)+n);
const phasePart=(parts:Parts,phase:string)=>{
 const existing=parts.get(phase);
 if(existing)return existing;
 const next=part();
 parts.set(phase,next);
 return next;
};
function merge(target:Part,source:Part){
 for(const [kind,count] of source.operations)add(target.operations,kind,count);
 if(source.tokens!==null)target.tokens=(target.tokens??0)+source.tokens;
 target.known+=source.known;
 target.updates+=source.updates;
}
const ratio=(part:number,total:number|null)=>total?part/total:null;
function operationMix(operations:Counts){
 const total=[...operations.values()].reduce((sum,count)=>sum+count,0);
 const rows=[...operations].map(([kind,count])=>({kind,count,share:ratio(count,total)}))
  .sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind));
 return {total,rows};
}

type Averages={tokens:number;n:number};
function composition(parts:Parts,eligible?:Map<string,Averages>){
 const total=part();
 for(const row of parts.values())merge(total,row);
 const operations=operationMix(total.operations);
 const visible=(phase:string,row:Part)=>{
  const phaseOperations=operationMix(row.operations);
  const average=eligible?.get(phase);
  return {phase,operations:phaseOperations,tokens:row.tokens,tokenShare:row.tokens===null?null:ratio(row.tokens,total.tokens),
   operationShare:ratio(phaseOperations.total,operations.total),known:row.known,updates:row.updates,
   averageTokens:average?.n?average.tokens/average.n:null,tokenTasks:average?.n??0};
 };
 const phases=[...parts].map(([phase,row])=>visible(phase,row))
  .sort((a,b)=>Number(identified(b.phase))-Number(identified(a.phase))||
   b.operations.total-a.operations.total||(b.tokens??-1)-(a.tokens??-1)||a.phase.localeCompare(b.phase));
 const chartPhases=phases.filter(row=>identified(row.phase));
 if(chartPhases.length<phases.length){
  const other=part();
  for(const [phase,row] of parts)if(!identified(phase))merge(other,row);
  chartPhases.push(visible('other',other));
 }

 return {operations,phases,chartPhases,tokens:total.tokens,updates:total.updates,known:total.known};
}

export type Composition=ReturnType<typeof composition>;
type IndexedTask=Task & {purpose:string;parts?:Parts};
type EndedTask=Task & {end:number;lastLine:number};
const hasBounds=(task:Task):task is EndedTask=>task.end!==undefined&&task.lastLine!==undefined&&!task.overlap;
const inTask=(task:EndedTask,line:number,timestamp:string)=>{
 const at=Date.parse(timestamp);
 return line>=task.line&&line<=task.lastLine&&at>=task.start&&at<=task.end;
};

function taskPurposes(activity:Snapshot['activity'],hints:Snapshot['actions'],tasks:Task[]){
 const byLine=group(hints,row=>String(row.line_no));
 const rows=[...activity].sort((a,b)=>a.line_no-b.line_no);
 let i=0;
 return tasks.map(task=>{
  while(i<rows.length&&rows[i].line_no<task.line)i++;
  if(task.overlap)return 'unknown';
  for(;i<rows.length&&rows[i].line_no<=(task.lastLine??Infinity);i++){
   const row=rows[i];
   if(row.kind==='tool_call'||row.kind==='tool_result'||row.kind==='agent_message')break;
   if(row.kind!=='user_message')continue;
   const at=Date.parse(row.timestamp);
   if(!(at>=task.start&&at<=(task.end??Infinity)))break;
   const candidates=new Set((byLine.get(String(row.line_no))??[]).flatMap(({target})=>{
    if(!target||target==='unclassified'||!Object.hasOwn(INTENT_NAMES,target))return [];
    return [target==='feature_addition'||target==='bugfix'?'implementation':target];
   }));
   return candidates.size>1?'mixed':[...candidates][0]??'unknown';
  }
  return 'unknown';
 });
}

function taskParts(actions:Snapshot['actions'],process:ActivitySession|undefined,tasks:Task[],purposes:string[]){
 const actionsByLine=[...actions].sort((a,b)=>a.line_no-b.line_no);
 const phasesByLine=new Map(process?.observations.map(row=>[row.line,row]));
 const usages=[...(process?.usage??[])].sort((a,b)=>a.row.event_no-b.row.event_no);
 const markers=process?.markers??[];
 let a=0,u=0,m=0;
 return tasks.map((task,index):IndexedTask=>{
  const purpose=purposes[index];
  if(!hasBounds(task))return {...task,purpose};
  const parts:Parts=new Map();
  while(m<markers.length&&markers[m].line<=task.lastLine){
   const marker=markers[m++];
   if(inTask(task,marker.line,marker.timestamp))phasePart(parts,marker.phase);
  }
  while(a<actionsByLine.length&&actionsByLine[a].line_no<=task.lastLine){
   const action=actionsByLine[a++];
   if(!inTask(task,action.line_no,action.timestamp))continue;
   const observation=phasesByLine.get(action.line_no);
   const phase=observation?.basis.kind==='cue'&&observation.basis.line>=task.line?observation.phase:'unknown';
   add(phasePart(parts,phase).operations,action.kind);
  }
  while(u<usages.length&&usages[u].row.event_no<=task.lastLine){
   const {row,phase,evidence}=usages[u++];
   if(!inTask(task,row.event_no,row.timestamp))continue;
   const sameTask=evidence.every(item=>inTask(task,item.line,item.timestamp));
   const sameCue=evidence.every(item=>item.basis.kind!=='cue'||item.basis.line>=task.line);
   const bucket=phasePart(parts,!sameTask?'unassigned':sameCue?phase:'unknown_use');
   bucket.updates++;
   if(row.total_tokens!==null){
    bucket.known++;
    bucket.tokens=(bucket.tokens??0)+row.total_tokens;
   }

  }
  return {...task,purpose,parts};
 });
}

const pageSize=20;
type Window={start:number;end:number};
type TaskEntry={id:string;task:IndexedTask};
const exclusion=(task:IndexedTask,window:Window)=>{
 if(task.overlap)return 'overlap';
 if(!task.parts||task.end===undefined)return 'missing_end';
 if(task.end>=window.end)return 'outside';
 return null;
};

export function indexTaskComposition(snapshot:Snapshot,tasks:ReturnType<typeof indexTasks>,
 process:ReadonlyMap<string,ActivitySession>){
 const actions=group(snapshot.actions.filter(row=>tasks.has(row.session_id)&&operationKind(row.kind)),row=>row.session_id);
 const hints=group(snapshot.actions.filter(row=>row.kind==='work_intent_hint'&&tasks.has(row.session_id)),row=>row.session_id);
 const activity=group(snapshot.activity.filter(row=>tasks.has(row.session_id)),row=>row.session_id);
 const indexed=new Map([...tasks].map(([id,rows])=>[
  id,taskParts(actions.get(id)??[],process.get(id),rows,taskPurposes(activity.get(id)??[],hints.get(id)??[],rows)),
 ]));
 const describe=({id,task}:TaskEntry,window:Window)=>({
  id,line:task.line,cwd:snapshot.cwds[id]??'',start:task.start,purpose:task.purpose,
  complete:task.complete,unavailable:exclusion(task,window),
 });
 function rollup(members:ReadonlySet<string>,window:Window,requestedPage=0,selectedPurpose=''){
  const entries:TaskEntry[]=[];
  const parts:Parts=new Map();
  const averages=new Map<string,Averages>();
  const byPurpose=new Map<string,{count:number;eligible:number;total:Part}>();
  let eligible=0,count=0;
  for(const [id,rows] of indexed){
   if(!members.has(id))continue;
   for(const task of rows){
    if(task.start<window.start||task.start>=window.end)continue;
    count++;
    if(!selectedPurpose||task.purpose===selectedPurpose)entries.push({id,task});
    const purpose=byPurpose.get(task.purpose)??{count:0,eligible:0,total:part()};
    purpose.count++;
    byPurpose.set(task.purpose,purpose);
    if(exclusion(task,window)||!task.parts)continue;
    eligible++;
    purpose.eligible++;
    for(const [phase,row] of task.parts){
     merge(phasePart(parts,phase),row);
     merge(purpose.total,row);
     if(row.tokens===null||row.known!==row.updates)continue;
     const average=averages.get(phase)??{tokens:0,n:0};
     average.tokens+=row.tokens;
     average.n++;
     averages.set(phase,average);
    }
   }
  }
  entries.sort((a,b)=>b.task.start-a.task.start||a.id.localeCompare(b.id)||b.task.line-a.task.line);
  const pages=Math.ceil(entries.length/pageSize);
  const page=Math.min(requestedPage,Math.max(0,pages-1));
  const items=entries.slice(page*pageSize,(page+1)*pageSize).map(entry=>describe(entry,window));
  const overall=composition(parts,averages);
  const purposes=[...byPurpose].map(([purpose,{count:tasks,eligible,total}])=>({
   purpose,tasks,share:tasks/count,eligible,tokens:total.tokens,known:total.known,updates:total.updates,
  })).sort((a,b)=>b.tasks-a.tasks||a.purpose.localeCompare(b.purpose));
  const processing=selectedPurpose?
   operationMix(byPurpose.get(selectedPurpose)?.total.operations??new Map()):overall.operations;
  return {eligible,count,purposes,selectedPurpose,processing,composition:overall,items,page,pages};
 }
 function detail(members:ReadonlySet<string>,window:Window,{id,line}:TaskRef){
  const task=members.has(id)?indexed.get(id)?.find(row=>row.line===line):undefined;
  if(!task||task.start<window.start||task.start>=window.end)return null;
  const info=describe({id,task},window);
  return {...info,data:!info.unavailable&&task.parts?composition(task.parts):null};
 }
 return {rollup,detail};
}

export type TaskComposition=ReturnType<ReturnType<typeof indexTaskComposition>['rollup']>;
export type TaskDetail=NonNullable<ReturnType<ReturnType<typeof indexTaskComposition>['detail']>>;
