import {group,tokenCoverage,type Records} from '../src/analysis-data';
import {timeKey,timeWindow} from '../src/analysis-scope';
import {operationKind} from '../src/behavior-analysis';
import type {Granularity} from '../src/analysis-context';
import type {Usage} from '../src/snapshot';

type Window=ReturnType<typeof timeWindow>;
const openRange={start:'',end:''};

export function buckets(rows:Usage[],unit:Granularity,window:Window){
 const result=group(rows,row=>timeKey(row.timestamp,unit));
 // Rows have already been filtered and sorted by timestamp.
 const start=Number.isFinite(window.start)?window.start:Date.parse(rows[0]?.timestamp??'');
 const end=Number.isFinite(window.end)?window.end:Date.parse(rows.at(-1)?.timestamp??'')+1;
 for(let time=start,i=0;time<end&&i<100000;i++){
  const key=timeKey(new Date(time).toISOString(),unit);
  if(!result.has(key))result.set(key,[]);
  time=timeWindow(openRange,{key,unit}).end;
 }
 return [...result].sort(([a],[b])=>a.localeCompare(b));
}

export function trend(rows:Usage[],unit:Granularity,window:Window){
 return buckets(rows,unit,window).map(([key,items])=>({key,total:tokenCoverage(items,'total_tokens').total,
  input:tokenCoverage(items,'input_tokens').total,output:tokenCoverage(items,'output_tokens').total}));
}

type Item={count:number;ids:Set<string>};

function composition(records:Records,work:ReadonlyMap<string,string>,sources:Record<string,string>){
 const observed=new Set<string>();
 for(const rows of [records.tokens,records.activity,records.actions,records.files])for(const row of rows)observed.add(row.session_id);
 const items={work:new Map<string,Item>(),operation:new Map<string,Item>(),file:new Map<string,Item>(),source:new Map<string,Item>()};
 const add=(map:Map<string,Item>,key:string,id:string)=>{
  const item=map.get(key)??{count:0,ids:new Set<string>()};
  item.count++;
  item.ids.add(id);
  map.set(key,item);
 };
 for(const id of observed)add(items.work,work.get(id)??'uncollected',id);
 for(const row of records.actions)if(operationKind(row.kind))add(items.operation,row.kind,row.session_id);
 for(const row of records.files)if(row.operation==='read')add(items.file,row.path,row.session_id);
 const sourceRows=group(records.tokens,row=>sources[row.session_id]??'codex');
 for(const [key,rows] of sourceRows)for(const id of new Set(rows.map(row=>row.session_id)))add(items.source,key,id);
 const pack=(rows:Map<string,Item>,includeUsage=false)=>{
  const total=[...rows.values()].reduce((sum,row)=>sum+row.count,0);
  return {total,items:[...rows].map(([key,item])=>({key,count:item.count,ids:[...item.ids],
   share:total?item.count/total:null,
   tokens:includeUsage?tokenCoverage(sourceRows.get(key)??[],'total_tokens').total:null}))};
 };
 return {work:pack(items.work),operation:pack(items.operation),file:pack(items.file),source:pack(items.source,true),
  usage:{...tokenCoverage(records.tokens,'total_tokens'),updates:records.tokens.length}};
}

export function periodTrends(baseline:Records,current:Records,work:ReadonlyMap<string,string>,sources:Record<string,string>,window:Window){
 const series=(unit:'週'|'月')=>current.tokens.length?buckets(current.tokens,unit,window)
  .map(([key,rows])=>({key,group:'総トークン',value:tokenCoverage(rows,'total_tokens').total})):[];
 return {a:composition(baseline,work,sources),b:composition(current,work,sources),weekly:series('週'),monthly:series('月')};
}

export type PeriodMetrics=ReturnType<typeof periodTrends>;
