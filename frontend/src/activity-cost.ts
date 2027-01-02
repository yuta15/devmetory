import type {Snapshot,Usage,UsageActivityLink} from './snapshot';
import type {WorkFile} from './work-analysis';

const stageNames={investigate:'調査',design:'設計',change:'実装',review:'レビュー',verify:'検証',repair:'修正',release:'リリース'};
export const activityNames:Record<string,string>={
 ...stageNames,
 unknown:'工程不明',mixed:'複数工程の可能性',unassigned:'操作との対応不明',unknown_use:'対応する操作の工程不明',
};
type Outcome='failed'|'exit_zero'|'modified'|'completed'|'unknown';
type Basis=
 | {kind:'cue';line:number}
 | {kind:'unknown'};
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
export type ProcessMarker={line:number;timestamp:string;phase:string};
export type ActivitySession={id:string;observations:Observation[];usage:Attribution[];signals:Signal[];markers:ProcessMarker[]};
type ActivityIndex=ReadonlyMap<string,ActivitySession>;

export const identified=(phase:string)=>Object.hasOwn(stageNames,phase);

export function reference(id:string,row:Observation):Reference{return {id,line:row.line,timestamp:row.timestamp}}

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
   item.inferredFromContext+=Number(row.basis.kind==='cue');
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
