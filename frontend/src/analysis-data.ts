import {agentKind} from './agent-kind';
import {features} from './behavior-analysis';
import {day,sessionModel} from './analysis-scope';
import {classifyWorkBySession} from './work-analysis';
import type {Snapshot,Usage} from './snapshot';
import type {SessionRecord} from './similarity';

export function group<T>(rows:T[],key:(row:T)=>string){
 const groups=new Map<string,T[]>();
 for(const row of rows){
  const id=key(row);
  const items=groups.get(id);
  if(items)items.push(row);
  else groups.set(id,[row]);
 }
 return groups;
}

export type TokenField='input_tokens'|'output_tokens'|'total_tokens'|'cached_input_tokens'|'cache_write_input_tokens'|'reasoning_output_tokens';
export const sum=(rows:Usage[],field:TokenField)=>rows.reduce((total,row)=>total+(row[field]??0),0);
export const knownTotal=(rows:Usage[],field:TokenField)=>rows.some(row=>row[field]!=null)?sum(rows,field):null;
export function tokenCoverage(rows:Usage[],field:TokenField){
 let count=0;
 let total=0;
 for(const row of rows){
  const value=row[field];
  if(value==null)continue;
  count++;
  total+=value;
 }
 return {count,total:count?total:null};
}

const strictTotal=(rows:Usage[],field:TokenField)=>rows.length&&rows.every(row=>Number.isFinite(row[field]))?sum(rows,field):null;

type Times={start:number;end:number};
const sessionKey=(row:{session_id:string})=>row.session_id;

function purposeOwners(purposes:Map<string,string[]>,parents:ReadonlyMap<string,{parent_id:string|null}>){
 const owners=new Map<string,string|null>();
 for(const [id,tags] of purposes)if(!tags.includes('missing'))owners.set(id,id);
 for(const id of purposes.keys()){
  const chain=new Set<string>();
  let cursor:string|null=id;
  while(cursor&&purposes.has(cursor)&&!owners.has(cursor)&&!chain.has(cursor)){
   chain.add(cursor);
   cursor=parents.get(cursor)?.parent_id??null;
  }
  const owner=cursor?owners.get(cursor)??null:null;
  for(const child of chain)owners.set(child,owner);
 }
 return owners;
}

export function indexSessions(snapshot:Snapshot){
 const ids=Object.keys(snapshot.cwds);
 const tokens=group(snapshot.tokens,row=>row.session_id),activity=group(snapshot.activity,row=>row.session_id);
 const agents=new Map(snapshot.agents.map(row=>[row.session_id,row]));
 const model=new Map(ids.map(id=>[id,sessionModel(activity.get(id)??[],tokens.get(id)?.some(row=>row.source==='request')??false)]));
 const effort=new Map(ids.map(id=>[id,[...new Set(activity.get(id)?.flatMap(row=>row.kind==='context'&&row.effort?[row.effort]:[]))].join(',')||'不明']));
 const firstUser=new Map<string,number>();
 for(const row of snapshot.activity)if(row.kind==='user_message'&&!firstUser.has(row.session_id))firstUser.set(row.session_id,row.line_no);
 const main=new Set(snapshot.agents.filter(row=>agentKind(row)==='メインセッション').map(sessionKey));
 return {ids,agents,model,effort,firstUser,main};
}

export function indexSnapshot(snapshot:Snapshot){
 const sessionIndex=indexSessions(snapshot);
 const {ids,agents}=sessionIndex;
 const behavior=new Set(snapshot.behaviorIds);
 const work=classifyWorkBySession(snapshot.actions,snapshot.files,ids,behavior);
 const bounds=new Map<string,Times>();
 for(const stream of [snapshot.tokens,snapshot.activity,snapshot.actions,snapshot.files])for(const row of stream){
  const time=Date.parse(row.timestamp);
  if(!Number.isFinite(time))continue;
  const old=bounds.get(row.session_id);
  if(old){old.start=Math.min(time,old.start);old.end=Math.max(time,old.end)}
  else bounds.set(row.session_id,{start:time,end:time});
 }
 const hints=new Map<string,{line:number;tags:Set<string>}>();
 for(const row of snapshot.actions){
  if(row.kind!=='work_intent_hint'||!row.target)continue;
  const old=hints.get(row.session_id);
  if(!old||row.line_no<old.line)hints.set(row.session_id,{line:row.line_no,tags:new Set([row.target])});
  else if(row.line_no===old.line)old.tags.add(row.target);
 }
 const intent=new Map(ids.map(id=>{
  const hint=hints.get(id);
  return [id,'intent:'+(!hint?'missing':hint.tags.size>1?'mixed':[...hint.tags][0])];
 }));
 const purposes=new Map(ids.map(id=>[id,[...(hints.get(id)?.tags??['missing'])]]));
 const processPurposeOwners=purposeOwners(purposes,agents);
 const processPurposes=new Map(ids.map(id=>[id,purposes.get(processPurposeOwners.get(id)??id)!]));
 return {...sessionIndex,behavior,work,bounds,intent,purposes,processPurposes,processPurposeOwners};
}
export type SnapshotIndex=ReturnType<typeof indexSnapshot>;

const timeIndexes=new WeakMap<object,{index:number;time:number}[]>();

export function recordsInWindow<T extends {session_id:string;timestamp:string}>(rows:T[],members:ReadonlySet<string>,window:Times){
 let sorted=timeIndexes.get(rows);
 if(!sorted){
  sorted=rows.map((row,index)=>({index,time:Date.parse(row.timestamp)}))
   .filter(row=>Number.isFinite(row.time)).sort((a,b)=>a.time-b.time);
  timeIndexes.set(rows,sorted);
 }
 const bound=(time:number)=>{
  let low=0,high=sorted.length;
  while(low<high){
   const middle=Math.floor((low+high)/2);
   if(sorted[middle].time<time)low=middle+1;
   else high=middle;
  }
  return low;
 };
 const result:T[]=[];
 for(let i=bound(window.start),end=bound(window.end);i<end;i++){
  const row=rows[sorted[i].index];
  if(members.has(row.session_id))result.push(row);
 }
 return result;
}
export function selectRecords(snapshot:Snapshot,members:ReadonlySet<string>,window:Times){
 const select=<T extends {session_id:string;timestamp:string}>(rows:T[])=>recordsInWindow(rows,members,window);
 return {tokens:select(snapshot.tokens),activity:select(snapshot.activity),actions:select(snapshot.actions),files:select(snapshot.files)};
}
export type Records=ReturnType<typeof selectRecords>;

export function groupRecords(records:Records){
 return {tokens:group(records.tokens,row=>row.session_id),activity:group(records.activity,row=>row.session_id),actions:group(records.actions,row=>row.session_id)};
}

export function summarizeSessions(records:ReturnType<typeof groupRecords>,ids:Iterable<string>,snapshot:Snapshot,index:SnapshotIndex,window:Times){
 return Array.from(ids,id=>{
  const tokens=records.tokens.get(id)??[],activity=records.activity.get(id)??[],actions=records.actions.get(id)??[];
  const agent=index.agents.get(id),role=agentKind(agent),bounds=index.bounds.get(id),first=index.firstUser.get(id);
  const input=strictTotal(tokens,'input_tokens'),cached=strictTotal(tokens,'cached_input_tokens');
  return {
   ...features(actions,index.behavior.has(id)),id,events:tokens.length,input,output:strictTotal(tokens,'output_tokens'),total:strictTotal(tokens,'total_tokens'),
   users:index.main.has(id)&&first!==undefined?activity.filter(row=>row.kind==='user_message'&&row.line_no!==first).length:null,
   uncached:input===null||cached===null?null:input-cached,reasoning:strictTotal(tokens,'reasoning_output_tokens'),
   tools:activity.filter(row=>row.kind==='tool_call').length,effort:index.effort.get(id)??'不明',model:index.model.get(id)??'不明',
   work:index.work.get(id)??'uncollected',cwd:snapshot.cwds[id]??'',date:bounds?day(new Date(bounds.start).toISOString()):'',
   role:role==='子エージェント'?`${role} / ${agent?.role??'役割不明'}`:role,
   complete:!!bounds&&bounds.start>=window.start&&bounds.end<window.end,
  } satisfies SessionRecord & {input:number|null;reasoning:number|null;tools:number};
 });
}
