import {group,recordsInWindow} from '../src/analysis-data';
import {day,timeKey,timeWindow} from '../src/analysis-scope';
import {operationKind} from '../src/behavior-analysis';
import type {Snapshot,Usage} from '../src/snapshot';
import type {TaskRef,TaskFilter,Granularity} from '../src/analysis-context';
import {quantile} from '../src/statistics';
import {buckets} from './period';
import type {Task,indexTasks} from './tasks';

type Window=ReturnType<typeof timeWindow>;
type TaskRows={sessionId:string;task:Task;usage:Usage[];files:FileRow[];actions:Snapshot['actions'];promptLine:number|null;covered:boolean};
export type LogSelection={id:string;commands:number[];prompt:number|null};
const sum=(values:number[])=>values.reduce((total,value)=>total+value,0);
const average=(values:number[])=>values.length?sum(values)/values.length:null;
const known=(values:(number|null)[])=>values.filter((value):value is number=>value!==null);
const stats=(values:number[])=>({average:average(values),median:quantile(values,.5),p95:quantile(values,.95),count:values.length});
const inside=(stamp:number,window:Window)=>stamp>=window.start&&stamp<window.end;
const totalFor=(row:Usage)=>row.input_tokens!==null&&row.output_tokens!==null?row.input_tokens+row.output_tokens:null;
function sumKnown(values:(number|null)[]){
 return values.length&&values.every(value=>value!==null)?sum(values as number[]):null;
}
function totals(rows:Usage[]){
 const total=known(rows.map(totalFor));
 const input=known(rows.map(row=>row.input_tokens)),output=known(rows.map(row=>row.output_tokens));
 return {total:total.length?sum(total):null,input:input.length?sum(input):null,output:output.length?sum(output):null,
  updates:rows.length,totalCount:total.length,inputCount:input.length,outputCount:output.length};
}

type FileRow={path:string;reads:number;edits:number;bytes:number|null;measured:number};
function fileCounts(files:Snapshot['files'],actions:Snapshot['actions']){
 const evidence=new Map<string,{reads:number;edits:number;bytes:number|null}>();
 for(const row of actions){
  if(!row.target||!['read_file','edit_file','read_bytes'].includes(row.kind))continue;
  const key=JSON.stringify([row.session_id,row.line_no,row.target]);
  const counts=evidence.get(key)??{reads:0,edits:0,bytes:null};
  if(row.kind==='read_file')counts.reads++;
  if(row.kind==='edit_file')counts.edits++;
  if(row.kind==='read_bytes')counts.bytes=row.amount;
  evidence.set(key,counts);
 }
 const result=new Map<string,FileRow>();
 for(const file of files){
  const row=result.get(file.path)??{path:file.path,reads:0,edits:0,bytes:null,measured:0};
  const counts=evidence.get(JSON.stringify([file.session_id,file.line_no,file.path]));
  if(file.operation==='read'){
   row.reads+=counts?.reads||1;
   if(counts?.bytes!=null){
    row.measured++;
    row.bytes=(row.bytes??0)+counts.bytes;
   }
  }else row.edits+=counts?.edits||1;
  result.set(file.path,row);
 }
 return [...result.values()].sort((a,b)=>b.reads-a.reads||b.edits-a.edits||a.path.localeCompare(b.path));
}

function operationRows(rows:Snapshot['actions']){
 const normalized=rows.filter(row=>operationKind(row.kind));
 const count=new Map<string,number>();
 for(const {kind} of normalized)count.set(kind,(count.get(kind)??0)+1);
 return [...count].map(([kind,count])=>({kind,count})).sort((a,b)=>b.count-a.count||a.kind.localeCompare(b.kind));
}

function byLine<T>(rows:T[],lineOf:(row:T)=>number){
 const ordered=[...rows].sort((a,b)=>lineOf(a)-lineOf(b));
 return (task:Task,allowOpen=false)=>{
  if(task.overlap||(!allowOpen&&(task.end===undefined||task.lastLine===undefined)))return [];
  const lastLine=task.lastLine??Infinity;
  let left=0,right=ordered.length;
  while(left<right){
   const mid=(left+right)>>>1;
   if(lineOf(ordered[mid])<task.line)left=mid+1;
   else right=mid;
  }
  const rows:T[]=[];
  for(let i=left;i<ordered.length&&lineOf(ordered[i])<=lastLine;i++)rows.push(ordered[i]);
  return rows;
 };
}

function describe({sessionId,task,usage}:TaskRows){
 return {id:sessionId,line:task.line,sessionId,taskId:task.taskId,start:task.start,end:task.end??null,
  complete:task.complete,overlap:!!task.overlap,total:sumKnown(usage.map(totalFor))};
}
const pageSize=10;
function taskList(rows:TaskRows[],window:Window,filter:TaskFilter){
 const start=filter.startAt?Date.parse(filter.startAt+'+09:00'):-Infinity;
 const end=filter.endAt?Date.parse(filter.endAt+'+09:00')+60_000:Infinity;
 const ids={session:filter.session.trim().toLowerCase(),task:filter.taskId.trim().toLowerCase()};
 const items=rows.filter(({task})=>inside(task.start,window)&&task.start>=start&&task.start<end).map(describe).filter(row=>
  row.sessionId.toLowerCase().includes(ids.session)&&
  row.taskId.toLowerCase().includes(ids.task)&&
  (filter.min===null||row.total!==null&&row.total>=filter.min)&&
  (filter.max===null||row.total!==null&&row.total<=filter.max));
 const page=Math.min(filter.page,Math.max(0,Math.ceil(items.length/pageSize)-1));
 return {items:items.slice(page*pageSize,(page+1)*pageSize),count:items.length,page};
}

const dayMs=86_400_000;
function trendRange(anchor:string,period:'half'|'month'|'week'){
 const end=new Date(anchor+'T00:00:00Z');
 let start=new Date(end);
 if(period==='half'){
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth()-5);
 }else if(period==='month'){
  const exclusive=new Date(end.getTime()+dayMs);
  const year=exclusive.getUTCFullYear(),month=exclusive.getUTCMonth(),date=exclusive.getUTCDate();
  const last=new Date(Date.UTC(year,month,0)).getUTCDate();
  start=new Date(Date.UTC(year,month-1,Math.min(date,last)));
 }else start.setUTCDate(start.getUTCDate()-6);
 return {start:start.toISOString().slice(0,10),end:anchor};
}

function coveredTasks(rows:TaskRows[],window:Window){
 return rows.filter(({task})=>task.complete&&inside(task.start,window)&&task.end!<window.end);
}

function taskOverview(rows:TaskRows[],snapshot:Snapshot,members:ReadonlySet<string>,window:Window,anchor:string){
 const completed=coveredTasks(rows,window);
 const durations=(tasks:TaskRows[])=>tasks.map(({task})=>(task.end!-task.start)/1000);
 const tokenValues=(tasks:TaskRows[])=>known(tasks.map(({usage})=>sumKnown(usage.map(totalFor))));
 const reads=(tasks:TaskRows[])=>tasks.filter(row=>row.covered&&!row.task.overlap).map(row=>sum(row.files.map(file=>file.reads)));
 const tokens=tokenValues(completed);
 const trends=Object.fromEntries((['half','month','week'] as const).map(period=>{
  const range=trendRange(anchor,period),selected=timeWindow(range);
  const unit=period==='half'?'月':'日';
  const usage=recordsInWindow(snapshot.tokens,members,selected);
  const byStart=group(coveredTasks(rows,selected),row=>timeKey(new Date(row.task.start).toISOString(),unit));
  return [period,{range,rows:buckets(usage,unit,selected).map(([key,items])=>{
   const tasks=byStart.get(key)??[],fileReads=reads(tasks);
   return {key,usage:totals(items),tokens:stats(tokenValues(tasks)),duration:stats(durations(tasks)),
    reads:{average:average(fileReads),count:fileReads.length},completed:tasks.length};
  })}];
 })) as Record<'half'|'month'|'week',{range:{start:string;end:string};rows:{
  key:string;usage:ReturnType<typeof totals>;tokens:ReturnType<typeof stats>;duration:ReturnType<typeof stats>;
  reads:{average:number|null;count:number};completed:number;
 }[]}>;
 return {completed:completed.length,usage:totals(recordsInWindow(snapshot.tokens,members,window)),
  averageTokens:average(tokens),tokenTasks:tokens.length,averageDuration:average(durations(completed)),trends};
}

function operationAnalysis(files:Snapshot['files'],actions:Snapshot['actions'],window:Window,unit:Granularity){
 const executions=actions.filter(row=>operationKind(row.kind));
 const bins=group(executions,row=>timeKey(row.timestamp,unit));
 // Use the actual operation coverage for open-ended filters.
 const first=executions[0],last=executions.at(-1);
 const start=Number.isFinite(window.start)?window.start:Date.parse(first?.timestamp??'');
 const end=Number.isFinite(window.end)?window.end:Date.parse(last?.timestamp??'')+1;
 const operations=operationRows(actions);
 const trend:{key:string;group:string;value:number}[]=[];
 for(let time=start,i=0;time<end&&i<100000;i++){
  const key=timeKey(new Date(time).toISOString(),unit);
  const counts=new Map(operationRows(bins.get(key)??[]).map(({kind,count})=>[kind,count]));
  for(const {kind} of operations)trend.push({key,group:kind,value:counts.get(kind)??0});
  time=timeWindow({start:'',end:''},{key,unit}).end;
 }
 return {operations,trend,files:fileCounts(files,actions)};
}

export function prepareTaskLedger(snapshot:Snapshot,tasks:ReturnType<typeof indexTasks>){
 const activity=group(snapshot.activity,row=>row.session_id);
 const isCommandCandidate=(row:Snapshot['actions'][number])=>row.kind==='observed_event'&&row.target==='CommandExecution'||
  row.kind==='tool_call'&&['Bash','exec_command','shell_command','shell','exec'].includes(row.target??'');
 const behavior=group(snapshot.actions,row=>row.session_id);
 const rawStructured=new Set(snapshot.structuredIds??[]);
 const commandLinesBySession=new Map<string,number[]>();
 const allowedCodexLines=new Map<string,Set<number>>();
 for(const [id,rows] of behavior){
  const observed=rows.filter(row=>row.kind==='observed_event').map(row=>row.line_no);
  const claude=snapshot.sources[id]==='claude-code';
  if(observed.length||rawStructured.has(id)){
   allowedCodexLines.set(id,new Set(observed));
   commandLinesBySession.set(id,rows.filter(row=>row.kind==='observed_event'&&isCommandCandidate(row)).map(row=>row.line_no));
   continue;
  }
  if(claude){
   commandLinesBySession.set(id,[...new Set(rows.filter(isCommandCandidate).map(row=>row.line_no))]);
   continue;
  }
  const session=activity.get(id)??[];
  const results=new Set(session.flatMap(row=>row.kind==='tool_result'&&row.call_id?[row.call_id]:[]));
  const wrappers=new Set(rows.flatMap(row=>row.kind==='inner_tool'?[row.line_no]:[]));
  const executed=new Set(session.flatMap(row=>row.kind==='tool_call'&&row.call_id&&results.has(row.call_id)&&
   !wrappers.has(row.line_no)?[row.line_no]:[]));
  allowedCodexLines.set(id,executed);
  commandLinesBySession.set(id,[...new Set(rows.filter(row=>isCommandCandidate(row)&&executed.has(row.line_no)).map(row=>row.line_no))]);
 }
 const included=({session_id,line_no}:{session_id:string;line_no:number})=>
  snapshot.sources[session_id]==='claude-code'||allowedCodexLines.get(session_id)?.has(line_no)===true;
 const normalized=group(snapshot.tokens,row=>row.session_id),files=group(snapshot.files,row=>row.session_id);
 const covered=new Set(snapshot.behaviorIds);
 const indexed=new Map<string,TaskRows[]>();
 for(const [id,items] of tasks){
  const usageRows=byLine(normalized.get(id)??[],row=>row.event_no);
  const fileRows=byLine(files.get(id)??[],row=>row.line_no);
  const actionRows=byLine(behavior.get(id)??[],row=>row.line_no);
  const activityRows=byLine(activity.get(id)??[],row=>row.line_no);
  indexed.set(id,items.map(task=>{
   const fits=(row:{timestamp:string})=>Date.parse(row.timestamp)>=task.start&&Date.parse(row.timestamp)<=task.end!;
   const context=activityRows(task,true).filter(row=>Date.parse(row.timestamp)>=task.start&&
    (task.end===undefined||Date.parse(row.timestamp)<=task.end));
   const firstResponse=context.find(row=>['agent_message','tool_call','tool_result'].includes(row.kind));
   const prompt=context.find(row=>row.kind==='user_message'&&(!firstResponse||row.line_no<firstResponse.line_no));
   const actions=actionRows(task).filter(row=>fits(row)&&included(row));
   const taskFiles=fileCounts(fileRows(task).filter(row=>fits(row)&&included(row)),actions);
   return {task,sessionId:id,usage:usageRows(task).filter(fits),files:taskFiles,
    actions,covered:covered.has(id)&&snapshot.workReady,promptLine:prompt?.line_no??null};
  }));
 }
 const entries=(members:ReadonlySet<string>)=>[...members].flatMap(id=>indexed.get(id)??[]);
 const get=({id,line}:TaskRef)=>indexed.get(id)?.find(row=>row.task.line===line);
 const commands=(id:string,rows:Snapshot['actions'])=>{
  const lines=new Set(rows.map(row=>row.line_no));
  return (commandLinesBySession.get(id)??[]).filter(line=>lines.has(line));
 };
 return {
  overview(members:ReadonlySet<string>,window:Window,anchor:string){
   return taskOverview(entries(members),snapshot,members,window,anchor);
  },
  list(members:ReadonlySet<string>,window:Window,filter:TaskFilter){
   return taskList(entries(members).sort((a,b)=>b.task.start-a.task.start||a.sessionId.localeCompare(b.sessionId)||b.task.line-a.task.line),window,filter);
  },
  detail(ref:TaskRef){
   const row=get(ref);
   if(!row)return null;
   const {task,usage,actions}=row;
   const files=row.files.filter(file=>file.reads>0);
   const measured=row.covered&&task.end!==undefined&&!task.overlap;
   return {...describe(row),input:sumKnown(usage.map(row=>row.input_tokens)),output:sumKnown(usage.map(row=>row.output_tokens)),
    cached:sumKnown(usage.map(row=>row.cached_input_tokens)),duration:task.end===undefined?null:(task.end-task.start)/1000,
    calls:usage.length||null,reads:measured?sum(files.map(row=>row.reads)):null,unique:measured?files.length:null,
    inputs:usage.map(row=>row.input_tokens),operations:operationRows(actions),files};
  },
  operations(files:Snapshot['files'],actions:Snapshot['actions'],window:Window,unit:Granularity){
   return {...operationAnalysis(files.filter(included),actions.filter(included),window,unit),fileCoverage:snapshot.workReady};
  },
  logSelection(ref:TaskRef|undefined,rows:Snapshot['actions']):LogSelection[]{
   if(ref){
    const row=get(ref);
    return row?[{id:row.sessionId,commands:commands(row.sessionId,row.actions),prompt:row.promptLine}]:[];
   }
   return [...group(rows,row=>row.session_id)].flatMap(([id,rows])=>{
    const selected=commands(id,rows);
    return selected.length?[{id,commands:selected,prompt:null}]:[];
   });
  },
 };
}

export const overviewAnchor=(end:string,latest:string|null)=>end||(latest?day(latest):day(new Date().toISOString()));
