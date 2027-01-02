import {group} from '../src/analysis-data';
import {reference,type ActivitySession,type Attribution,type Observation,type ProcessMarker,type Signal,type SignalKind} from '../src/activity-cost';
import type {Snapshot} from '../src/snapshot';
import type {Action} from '../src/behavior-analysis';
import type {WorkFile} from '../src/work-analysis';

const toolItems=new Set(['CommandExecution','FileChange','McpToolCall','WebSearch','ImageView','CollabAgentToolCall','Extension']);
const operationKinds=new Set(['read','search','external_docs','edit','test','build','git','inspection','execution',
 'database','filesystem','dependency','infrastructure','external_tool','other','agent','tool_control']);
const evidenceKinds=new Set([...operationKinds,'tool_call','observed_event','observed_failed','observed_completed',
 'work_phase','duration_ms','work_verify_run','work_verify_result','git_detail','process_cue','process_boundary',
 'process_command_repeat','process_exit_code','process_result','process_workdir','process_agent_target','agent_observed','agent_request']);
const lookupKinds=new Set(['read','search','external_docs','inspection']);
const guideCategories=new Set(['skill','agent_guide','agent_definition','design','specification','adr']);
const contextDistance=3;
const contextTime=120_000;

function observation(rows:Action[],files:WorkFile[],structuredSession:boolean,episode:number):Observation|null{
 const kind=rows.find(row=>row.kind==='observed_event')?.target;
 const observed=!!kind&&toolItems.has(kind);
 const calls=rows.filter(row=>row.kind==='tool_call');
 if(!observed&&(structuredSession||!calls.length))return null;
 const details=(key:string)=>[...new Set(rows.flatMap(row=>row.kind===key&&row.target?[row.target]:[]))];
 const number=(key:string)=>rows.find(row=>row.kind===key)?.amount??null;
 const has=(key:string)=>rows.some(row=>row.kind===key);
 const kinds=[...new Set(rows.flatMap(row=>operationKinds.has(row.kind)?[row.kind]:[]))];
 const result=details('work_verify_result')[0];
 const reported=rows.filter(row=>row.kind==='process_result');
 const report=reported.length===1?reported[0]:undefined;
 const exitCode=number('process_exit_code');
 const outcome=has('observed_failed')||result==='failed'||report?.target==='failed'||(exitCode!==null&&exitCode!==0)?'failed':
  result==='exit_zero'||report?.target==='exit_zero'||exitCode===0?'exit_zero':
  has('observed_completed')&&kind==='FileChange'?'modified':has('observed_completed')||report?.target==='completed'?'completed':'unknown';
 const coordination=details(observed?'agent_observed':'agent_request');
 if(!coordination.length&&kinds.includes('agent'))coordination.push('unknown');
 return {
  line:rows[0].line_no,timestamp:rows.find(row=>row.kind==='tool_call'||row.kind==='observed_event')!.timestamp,
  phase:'unknown',basis:{kind:'unknown'},episode,observed,operation:kind??details('tool_call').join(' / '),
  kinds,calls:observed?0:calls.length,duration:observed?number('duration_ms'):null,
  outcome,resultLine:report?.amount??rows[0].line_no,exitCode,files,git:details('git_detail'),verification:details('work_verify_run'),
  lookups:rows.filter(row=>lookupKinds.has(row.kind)&&row.kind!=='inspection').length,
  commandBefore:number('process_command_repeat')??undefined,coordination,agentTargets:details('process_agent_target'),
  workdir:details('process_workdir')[0],
 };
}

type Cue={phase:string;line:number;position:number;at:number};
function applyCue(row:Observation,cue:Cue|undefined){
 if(!cue)return;
 row.phase=cue.phase;
 row.basis={kind:'cue',line:cue.line};
}

function observationsFor(rows:Action[],files:WorkFile[]){
 const paths=group(files,row=>String(row.line_no));
 const structured=rows.some(row=>row.kind==='observed_event');
 const lines=[...group(rows,row=>String(row.line_no))].sort(([a],[b])=>Number(a)-Number(b));
 const observations:Observation[]=[];
 const byLine=new Map<number,Observation>();
 const byPosition=new Map<number,number>();
 const retries=new Map<number,{previous:Observation;edit?:Observation}>();
 const markers:ProcessMarker[]=[];
 let episode=0,lastEdit:Observation|undefined;
 for(const [line,items] of lines){
  if(items.some(row=>row.kind==='process_boundary')){episode++;lastEdit=undefined}
  const entry=observation(items,paths.get(line)??[],structured,episode);
  if(!entry)continue;
  const previous=entry.commandBefore===undefined?undefined:byLine.get(entry.commandBefore);
  if(previous?.outcome==='failed'&&previous.resultLine<entry.line&&previous.episode===entry.episode&&
     observations.length-byPosition.get(previous.line)!<=10){
   const edit=lastEdit&&lastEdit.line>previous.resultLine?lastEdit:undefined;
   retries.set(entry.line,{previous,edit});
  }
  if(entry.kinds.includes('edit')||entry.files.some(file=>file.operation==='edit'))lastEdit=entry;
  byLine.set(entry.line,entry);
  byPosition.set(entry.line,observations.length);
  observations.push(entry);
 }
 let position=0,cue:Cue|undefined;
 const recent=(hint:Cue|undefined,row:Observation)=>hint&&position-hint.position<=contextDistance&&
  Math.abs(Date.parse(row.timestamp)-hint.at)<=contextTime?hint:undefined;
 for(const [line,items] of lines){
  if(items.some(row=>row.kind==='process_boundary'))cue=undefined;
  const hint=items.find(row=>row.kind==='process_cue');
  if(hint?.target){
   cue={phase:hint.target,line:hint.line_no,position,at:Date.parse(hint.timestamp)};
   markers.push({line:hint.line_no,timestamp:hint.timestamp,phase:hint.target});
  }
  const row=byLine.get(Number(line));
  if(!row)continue;
  applyCue(row,recent(cue,row));
  position++;
 }
 return {observations,byLine,retries,markers};
}

function localSignals(id:string,data:ReturnType<typeof observationsFor>){
 const {observations,byLine,retries}=data;
 const previousReads=new Map<string,Observation>();
 const gitChecks=new Map<string,Observation>();
 const signals:Signal[]=[];
 let streak:Observation[]=[];
 const add=(kind:SignalKind,anchor:Observation,prior:Observation[]=[],targets:string[]=[],costLines=[anchor.line])=>
  signals.push({kind,anchor,references:prior.map(row=>reference(id,row)),targets,costLines});
 for(const row of observations){
  const retry=retries.get(row.line);
  if(retry)add(retry.edit?'rework':'retry',row,[retry.previous,...(retry.edit?[retry.edit]:[])]);
  else{
   const previous=row.commandBefore===undefined?undefined:byLine.get(row.commandBefore);
   if(previous)add('command',row,[previous]);
  }
  const repeated=new Map<SignalKind,{targets:string[];prior:Set<Observation>}>();
  for(const file of row.files){
   if(file.operation!=='read')continue;
   const last=previousReads.get(file.path);
   if(last&&row.outcome!=='failed'){
    const kind=guideCategories.has(file.category)?'guidance':'reread';
    if(!repeated.has(kind))repeated.set(kind,{targets:[],prior:new Set()});
    const item=repeated.get(kind)!;
    item.targets.push(file.path);item.prior.add(last);
   }
   if(row.outcome!=='failed')previousReads.set(file.path,row);
  }
  for(const [kind,{targets,prior}] of repeated)add(kind,row,[...prior],targets);
  for(const file of row.files)if(file.operation==='edit')previousReads.delete(file.path);
  if(row.kinds.includes('edit')||row.kinds.includes('filesystem')||row.git.some(op=>!['status','diff','log','show','blame','rev-parse','ls-files'].includes(op)))gitChecks.clear();
  if(row.workdir){
   const checks=row.git.filter(op=>op==='status'||op==='diff');
   const key=(op:string)=>JSON.stringify([row.workdir,op]);
   const earlier=checks.flatMap(op=>gitChecks.has(key(op))?[gitChecks.get(key(op))!]:[]);
   if(earlier.length)add('git',row,[...new Set(earlier)],checks.filter(op=>gitChecks.has(key(op))));
   for(const op of checks)gitChecks.set(key(op),row);
  }
  const last=streak.at(-1);
  if(last&&(last.episode!==row.episode||last.phase!==row.phase||Math.abs(Date.parse(row.timestamp)-Date.parse(last.timestamp))>120_000))streak=[];
  if(row.lookups>0&&row.kinds.every(kind=>lookupKinds.has(kind))&&row.outcome!=='failed'){
   if(streak.length<9)streak.push(row);
   else streak[8]=row;
  }else streak=[];
  if(streak.length===8)add('context',row,streak.slice(0,-1),[],streak.map(item=>item.line));
  if(row.coordination.length)add('delegation',row,[],[...row.coordination,...row.agentTargets]);
 }
 return signals;
}

export function indexActivity(snapshot:Snapshot){
 const actions=group(snapshot.actions.filter(row=>evidenceKinds.has(row.kind)),row=>row.session_id);
 const files=group(snapshot.files,row=>row.session_id);
 const links=group(snapshot.usageLinks,row=>row.session_id);
 const tokens=group(snapshot.tokens,row=>row.session_id);
 const result=new Map<string,ActivitySession>();
 for(const id of new Set([...tokens.keys(),...actions.keys()])){
  const data=observationsFor(actions.get(id)??[],files.get(id)??[]);
  const byEvent=group(links.get(id)??[],row=>String(row.event_no));
  const usage=(tokens.get(id)??[]).map((row):Attribution=>{
   const related=byEvent.get(String(row.event_no))??[];
   const method=related[0]?.method??null;
   const evidence=related.flatMap(link=>{
    const target=data.byLine.get(link.line_no);
    return target&&target.observed===(method==='codex_window')?[target]:[];
   }).sort((a,b)=>a.line-b.line);
   if(!method||evidence.length!==related.length||related.some(link=>link.method!==method))return {row,phase:'unassigned',method:null,evidence};
   const phases=new Set(evidence.map(row=>row.phase));
   const phase=phases.has('unknown')?'unknown_use':phases.size===1?evidence[0].phase:'mixed';
   return {row,phase,method,evidence};
  });
  const signals=localSignals(id,data);
  if(data.observations.length||usage.length||data.markers.length)result.set(id,{id,observations:data.observations,usage,signals,markers:data.markers});
 }
 return result;
}

