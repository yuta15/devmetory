import {group} from './analysis-data';
import type {Snapshot,Usage,UsageActivityLink} from './snapshot';
import type {Action} from './behavior-analysis';
import type {WorkFile} from './work-analysis';

const stageNames={investigate:'調査',design:'設計',change:'実装',review:'レビュー',verify:'検証',repair:'修正'};
export const activityNames:Record<string,string>={
 ...stageNames,
 unknown:'工程不明',mixed:'複数工程の可能性',unassigned:'操作との対応不明',unknown_use:'対応する操作の工程不明',
};
const toolItems=new Set(['CommandExecution','FileChange','McpToolCall','WebSearch','ImageView','CollabAgentToolCall','Extension']);
const operationKinds=new Set(['read','search','external_docs','edit','test','build','git','inspection','execution',
 'database','filesystem','dependency','infrastructure','external_tool','other','agent','tool_control']);
const evidenceKinds=new Set([...operationKinds,'tool_call','observed_event','observed_failed','observed_completed',
 'work_phase','duration_ms','work_verify_run','work_verify_result','git_detail','process_cue','process_boundary',
 'process_command_repeat','process_exit_code','process_result','process_workdir','process_agent_target','agent_observed','agent_request']);
const lookupKinds=new Set(['read','search','external_docs','inspection']);
const guideCategories=new Set(['skill','agent_guide','agent_definition','design','specification','adr']);
const directPhase:Record<string,string>={change:'change',verify:'verify',build:'verify',review:'review',investigate:'investigate'};
const contextDistance=3;
const contextTime=120_000;

type Outcome='failed'|'exit_zero'|'modified'|'completed'|'unknown';
type Basis=
 | {kind:'between';before:number;after:number}
 | {kind:'cue'|'nearby'|'retry';line:number}
 | {kind:'operation'|'unknown'};
export type Observation={
 line:number; timestamp:string; phase:string; basis:Basis; episode:number; observed:boolean; operation:string;
 kinds:string[]; calls:number; duration:number|null; outcome:Outcome; resultLine:number; exitCode:number|null;
 files:WorkFile[]; git:string[]; workdir?:string; verification:string[]; lookups:number; commandBefore?:number;
 coordination:string[];agentTargets:string[];
};
export type Attribution={row:Usage;phase:string;method:UsageActivityLink['method']|null;evidence:Observation[]};
type Window={start:number;end:number};
type Reference={id:string;line:number;timestamp:string};
export type SignalKind='reread'|'guidance'|'git'|'command'|'retry'|'rework'|'context'|'delegation'|'overlap';
export type Signal={kind:SignalKind;anchor:Observation;references:Reference[];targets:string[];costLines:number[]};
type ProcessMarker={line:number;timestamp:string;phase:string};
export type ActivitySession={id:string;observations:Observation[];usage:Attribution[];signals:Signal[];markers:ProcessMarker[]};
type ActivityIndex=ReturnType<typeof indexActivity>;

export const identified=(phase:string)=>Object.hasOwn(stageNames,phase);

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
function infer(row:Observation,legacy:string|undefined,cue:Cue|undefined,nearby:Cue|undefined,repair:number|undefined){
 const known=new Set<string>();
 const add=(phase:string)=>known.add(phase);
 const kinds=new Set(row.kinds);
 let usedCue=false,usedNearby=false;
 if(kinds.has('edit')||row.files.some(file=>file.operation==='edit')){
  if(repair!==undefined){add('repair');row.basis={kind:'retry',line:repair}}
  else if(cue?.phase==='repair'||cue?.phase==='design'){add(cue.phase);usedCue=true}
  else add('change');
 }
 if(kinds.has('test')||kinds.has('build'))add('verify');
 if(row.git.some(git=>git==='diff'||git==='show')){
  add(cue?.phase??'review');
  usedCue=!!cue;
 }
 if([...lookupKinds].some(kind=>kinds.has(kind))||row.git.some(git=>['status','log','blame','ls-files','rev-parse'].includes(git))){
  // With no intent cue, a read in a compound command is ambiguous.
  if(cue){add(cue.phase);usedCue=true}
  else if(nearby&&!known.size){add(nearby.phase);usedNearby=true}
  else add('investigate');
 }
 if(!kinds.size&&legacy&&directPhase[legacy])add(directPhase[legacy]);
 if(kinds.has('other')&&(!cue||known.size>1||(known.size===1&&!known.has(cue.phase)))){
  row.basis={kind:'unknown'};
  return;
 }
 if(cue&&(!known.size||kinds.has('other'))){
  add(cue.phase);usedCue=true;
 }
 if(!known.size)return;
 row.phase=known.size===1?[...known][0]:'mixed';
 if(row.basis.kind==='retry')return;
 row.basis=usedCue?{kind:'cue',line:cue!.line}:usedNearby?{kind:'nearby',line:nearby!.line}:{kind:'operation'};
}

function inferBetween(observations:Observation[],byPosition:ReadonlyMap<number,number>){
 const isAnchor=(row:Observation)=>identified(row.phase)&&
  (row.basis.kind==='cue'||row.basis.kind==='retry'||(row.basis.kind==='operation'&&row.phase!=='investigate'));
 let before:Observation|undefined;
 for(const after of observations){
  // A conflicting identified phase, a mixed operation or a turn boundary cuts the interval.
  if(before?.episode!==after.episode)before=undefined;
  if(after.phase==='unknown')continue;
  if(before?.phase!==after.phase){
   before=isAnchor(after)?after:undefined;
   continue;
  }
  if(!isAnchor(after))continue;
  const start=byPosition.get(before.line)!,end=byPosition.get(after.line)!;
  const sameCue=before.basis.kind==='cue'&&after.basis.kind==='cue'&&before.basis.line===after.basis.line;
  const elapsed=Date.parse(after.timestamp)-Date.parse(before.timestamp);
  if(!sameCue&&end-start<=contextDistance*2&&elapsed>=0&&elapsed<=contextTime){
   for(let index=Math.max(start+1,end-contextDistance);index<end&&index<=start+contextDistance;index++){
    const row=observations[index];
    if(row.phase!=='unknown'||row.kinds.some(kind=>kind==='test'||kind==='build'||kind==='edit')||
       row.files.some(file=>file.operation==='edit'))continue;
    row.phase=after.phase;
    row.basis={kind:'between',before:before.line,after:after.line};
   }
  }
  before=after;
 }
}

function observationsFor(rows:Action[],files:WorkFile[]){
 const paths=group(files,row=>String(row.line_no));
 const structured=rows.some(row=>row.kind==='observed_event');
 const lines=[...group(rows,row=>String(row.line_no))].sort(([a],[b])=>Number(a)-Number(b));
 const observations:Observation[]=[];
 const byLine=new Map<number,Observation>();
 const byPosition=new Map<number,number>();
 const retries=new Map<number,{previous:Observation;edit?:Observation}>();
 const repairs=new Map<number,number>();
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
   if(edit&&entry.kinds.includes('test')&&previous.kinds.includes('test'))repairs.set(edit.line,previous.line);
  }
  if(entry.kinds.includes('edit')||entry.files.some(file=>file.operation==='edit'))lastEdit=entry;
  byLine.set(entry.line,entry);
  byPosition.set(entry.line,observations.length);
  observations.push(entry);
 }
 let position=0,cue:Cue|undefined,nearby:Cue|undefined;
 const recent=(hint:Cue|undefined,row:Observation)=>hint&&position-hint.position<=contextDistance&&
  Math.abs(Date.parse(row.timestamp)-hint.at)<=contextTime?hint:undefined;
 for(const [line,items] of lines){
  if(items.some(row=>row.kind==='process_boundary'))cue=nearby=undefined;
  const hint=items.find(row=>row.kind==='process_cue');
  if(hint?.target){
   cue={phase:hint.target,line:hint.line_no,position,at:Date.parse(hint.timestamp)};
   markers.push({line:hint.line_no,timestamp:hint.timestamp,phase:hint.target});
   nearby=undefined;
  }
  const row=byLine.get(Number(line));
  if(!row)continue;
  infer(row,items.find(item=>item.kind==='work_phase')?.target??undefined,recent(cue,row),recent(nearby,row),repairs.get(row.line));
  if(identified(row.phase)&&row.basis.kind==='operation'&&cue?.phase!==row.phase)cue=undefined;
  if(identified(row.phase)&&row.basis.kind!=='nearby'&&
     (row.basis.kind==='cue'||row.phase==='change'||row.phase==='verify'||row.phase==='repair')){
   nearby={phase:row.phase,line:row.line,position:position+1,at:Date.parse(row.timestamp)};
  }
  position++;
 }
 inferBetween(observations,byPosition);
 return {observations,byLine,retries,markers};
}

function reference(id:string,row:Observation):Reference{return {id,line:row.line,timestamp:row.timestamp}}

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

export function activitySessions(index:ActivityIndex, ids:Iterable<string>, window:Window){
 const includes=(stamp:string)=>{
  const time=Date.parse(stamp);
  return time>=window.start&&time<window.end;
 };
 const result:ActivitySession[]=[];
 for(const id of new Set(ids)){
  const session=index.get(id);
  if(!session)continue;
  const observations=session.observations.filter(row=>includes(row.timestamp));
  const usage=session.usage.filter(row=>includes(row.row.timestamp));
  const signals=session.signals.filter(signal=>includes(signal.anchor.timestamp));
  const markers=session.markers.filter(marker=>includes(marker.timestamp));
  if(observations.length||usage.length||markers.length)result.push({id,observations,usage,signals,markers});
 }
 return result;
}

type Component={value:number|null;known:number};
function component():Component{return {value:null,known:0}}
function record(total:Component,value:number|null|undefined){
 if(value==null)return;
 total.value=(total.value??0)+value;
 total.known++;
}
export function uncachedInput(row:Usage){
 if(row.input_tokens==null||row.cached_input_tokens==null||row.cached_input_tokens>row.input_tokens)return null;
 return row.input_tokens-row.cached_input_tokens;
}

type ActivityTotal={
 phase:string;tokens:number|null;known:number;missing:number;observed:number;calls:number;inferredFromContext:number;
 cached:Component;uncached:Component;cacheWrite:Component;output:Component;duration:number|null;timed:number;
 sessions:Set<string>;tokenSessions:Map<string,number>;timeSessions:Map<string,number>;
};
export function activityTotals(sessions:ActivitySession[]){
 const totals=new Map<string,ActivityTotal>();
 const section=(phase:string,id:string)=>{
  let item=totals.get(phase);
  if(!item){
   item={phase,tokens:null,known:0,missing:0,observed:0,calls:0,inferredFromContext:0,
    cached:component(),uncached:component(),cacheWrite:component(),output:component(),duration:null,timed:0,
    sessions:new Set(),tokenSessions:new Map(),timeSessions:new Map()};
   totals.set(phase,item);
  }
  item.sessions.add(id);
  return item;
 };
 for(const session of sessions){
  for(const row of session.observations){
   const item=section(row.phase,session.id);
   item.observed+=Number(row.observed);
   item.calls+=row.calls;
   item.inferredFromContext+=Number(row.basis.kind!=='operation'&&row.basis.kind!=='unknown');
   if(row.duration!==null){
    item.timed++;
    item.duration=(item.duration??0)+row.duration;
    item.timeSessions.set(session.id,(item.timeSessions.get(session.id)??0)+row.duration);
   }
  }
  for(const {row,phase} of session.usage){
   const item=section(phase,session.id);
   record(item.cached,row.cached_input_tokens);
   record(item.uncached,uncachedInput(row));
   record(item.cacheWrite,row.cache_write_input_tokens);
   record(item.output,row.output_tokens);
   if(row.total_tokens===null){item.missing++;continue}
   item.known++;
   item.tokens=(item.tokens??0)+row.total_tokens;
   item.tokenSessions.set(session.id,(item.tokenSessions.get(session.id)??0)+row.total_tokens);
  }
 }
 return [...totals.values()].sort((a,b)=>
  Number(identified(b.phase))-Number(identified(a.phase))||
  (b.tokens??-1)-(a.tokens??-1)||b.observed+b.calls-a.observed-a.calls||a.phase.localeCompare(b.phase));
}

export function activityCoverage(totals:ActivityTotal[]){
 let assigned=0,known=0,missing=0,tokenSum=0,assignedTokens=0,classified=0,operations=0,context=0;
 for(const row of totals){
  known+=row.known;
  missing+=row.missing;
  tokenSum+=row.tokens??0;
  operations+=row.observed+row.calls;
  context+=row.inferredFromContext;
  if(identified(row.phase)){
   assigned+=row.known;
   assignedTokens+=row.tokens??0;
   classified+=row.observed+row.calls;
  }
 }
 return {assigned,known,missing,tokenSum,assignedTokens,classified,operations,context};
}

// Retain two distinct recent readers for each family/path so that repeated
// reads by a single agent cannot obscure the nearest other agent.
export function overlapSignals(sessions:ActivitySession[],agents:Snapshot['agents']){
 const parents=new Map(agents.flatMap(row=>row.parent_id&&row.parent_id!==row.session_id?[[row.session_id,row.parent_id] as const]:[]));
 const families=new Set(parents.values());
 const entries=sessions.flatMap(session=>{
  const parent=parents.get(session.id);
  if(!parent&&!families.has(session.id))return [];
  return session.observations.filter(row=>row.outcome!=='failed'&&row.files.some(file=>file.operation==='read'))
   .map(row=>({id:session.id,row,families:[...(parent?[parent]:[]),...(families.has(session.id)?[session.id]:[])]}));
 }).sort((a,b)=>Date.parse(a.row.timestamp)-Date.parse(b.row.timestamp)||a.id.localeCompare(b.id)||a.row.line-b.row.line);
 const history=new Map<string,Reference[]>();
 const result=new Map<string,Signal[]>();
 for(const {id,row,families:groups} of entries){
  const refs=new Map<string,Reference>(),targets=new Set<string>();
  for(const file of row.files){
   if(file.operation!=='read')continue;
   for(const family of groups){
    const key=JSON.stringify([family,file.path]);
    const prior=history.get(key)??[];
    const ref=prior.find(item=>item.id!==id&&Date.parse(item.timestamp)<Date.parse(row.timestamp));
    if(ref){
     targets.add(file.path);
     refs.set(JSON.stringify([ref.id,ref.line]),ref);
    }
    history.set(key,[reference(id,row),...prior.filter(item=>item.id!==id).slice(0,1)]);
   }
  }
  if(refs.size){
   if(!result.has(id))result.set(id,[]);
   result.get(id)!.push({kind:'overlap',anchor:row,references:[...refs.values()],targets:[...targets],costLines:[row.line]});
  }
 }
 return result;
}

export function parentOverlap(sessions:ActivitySession[],agents:Snapshot['agents'],selected:ReadonlySet<string>){
 const evidence=new Map(sessions.map(session=>[session.id,{
  reads:new Set(session.observations.flatMap(row=>row.files.flatMap(file=>file.operation==='read'?[file.path]:[]))),
  checks:new Set(session.observations.flatMap(row=>row.verification)),
  phases:[...new Set(session.observations.map(row=>row.phase).filter(identified))],
  total:session.usage.reduce<number|null>((total,{row})=>row.total_tokens===null?total:(total??0)+row.total_tokens,null),
 }]));
 return agents.flatMap(({session_id:child,parent_id:parent,role})=>{
  if(!parent||parent===child||(!selected.has(parent)&&!selected.has(child)))return [];
  const p=evidence.get(parent),c=evidence.get(child);
  if(!p||!c)return [];
  const sharedPaths=[...c.reads].filter(path=>p.reads.has(path));
  const reads=p.reads.size&&c.reads.size?sharedPaths.length:null;
  const checks=p.checks.size&&c.checks.size?[...c.checks].filter(key=>p.checks.has(key)).length:null;
  return [{parent,child,role,reads,sharedPaths,checks,childReads:c.reads.size,childChecks:c.checks.size,
   parentTokens:p.total,childTokens:c.total,parentPhases:p.phases,childPhases:c.phases}];
 }).sort((a,b)=>(b.reads??-1)+(b.checks??-1)-(a.reads??-1)-(a.checks??-1));
}

export function signalTotals(sessions:ActivitySession[],related:ReadonlyMap<string,Signal[]>){
 const totals=new Map<SignalKind,{kind:SignalKind;count:number;tokens:number|null;updates:number;eligible:number;ids:Set<string>;duration:number|null;timed:number}>();
 for(const session of sessions){
  const lines=new Map<SignalKind,Set<number>>();
  const signals=[...session.signals,...(related.get(session.id)??[])];
  for(const signal of signals){
   if(!totals.has(signal.kind))totals.set(signal.kind,{kind:signal.kind,count:0,tokens:null,updates:0,eligible:0,ids:new Set(),duration:null,timed:0});
   const total=totals.get(signal.kind)!;
   total.count++;
   total.ids.add(session.id);
   if(!lines.has(signal.kind))lines.set(signal.kind,new Set());
   for(const line of signal.costLines)lines.get(signal.kind)!.add(line);
  }
  for(const [kind,scope] of lines){
   const total=totals.get(kind)!;
   for(const operation of session.observations){
    if(scope.has(operation.line)&&operation.duration!==null){
     total.duration=(total.duration??0)+operation.duration;
     total.timed++;
    }
   }
   for(const entry of session.usage){
    if(!entry.method||!entry.evidence.some(row=>scope.has(row.line)))continue;
    total.eligible++;
    if(entry.row.total_tokens===null||!entry.evidence.every(row=>scope.has(row.line)))continue;
    total.tokens=(total.tokens??0)+entry.row.total_tokens;
    total.updates++;
   }
  }
 }
 return [...totals.values()].sort((a,b)=>(b.tokens??-1)-(a.tokens??-1)||b.count-a.count);
}
