import type {SessionRecord,PhaseRow} from '../src/similarity';
export type Usage={session_id:string;timestamp:string;total_tokens:number|null};
export type Point={key:string;group:string;value:number|null};
export function workMetrics(rows:SessionRecord[],tokens:Usage[],actions:PhaseRow[],workById:Map<string,string>,bucket:(stamp:string)=>string,bucketKeys:string[]=[]){
 const groups=new Map<string,SessionRecord[]>();
 for(const row of rows){const list=groups.get(row.work)??[];list.push(row);groups.set(row.work,list)}
 const stats=[...groups].map(([type,items])=>{
   const full=items.filter(r=>r.complete&&r.total!=null);const vals=full.map(r=>r.total!).sort((a,b)=>a-b),n=vals.length;
   return {type,count:items.length,n,min:vals[0]??null,max:vals.at(-1)??null,total:vals.reduce((s,v)=>s+v,0),mean:n?vals.reduce((s,v)=>s+v,0)/n:null,median:n?(vals[Math.floor(n/2)]+vals[Math.floor((n-1)/2)])/2:null};
 }).sort((a,b)=>b.count-a.count||a.type.localeCompare(b.type));
 // All known interval token records, grouped by full-session observed work type, not per-operation attribution.
 const sums=new Map<string,Map<string,number>>(),times=new Set<string>(bucketKeys),unknown=new Map<string,Set<string>>();
 const usageByType=new Map<string,{total:number|null;known:number;updates:number}>();
 for(const t of tokens){
  const time=bucket(t.timestamp);
  times.add(time);
  const type=workById.get(t.session_id)??'uncollected';
  const usage=usageByType.get(type)??{total:null,known:0,updates:0};
  usage.updates++;
  usageByType.set(type,usage);
  if(t.total_tokens==null){
   const set=unknown.get(time)??new Set<string>();
   set.add(type);
   unknown.set(time,set);
   continue;
  }
  usage.known++;
  usage.total=(usage.total??0)+t.total_tokens;
  const values=sums.get(time)??new Map<string,number>();
  values.set(type,(values.get(type)??0)+t.total_tokens);
  sums.set(time,values);
 }
 const types=[...new Set([...sums.values()].flatMap(m=>[...m.keys()]))];
 const totals=types.map(type=>({type,value:[...sums.values()].reduce((s,m)=>s+(m.get(type)??0),0)})).sort((a,b)=>b.value-a.value);
 const top=new Set(totals.slice(0,6).map(x=>x.type));const other=types.some(t=>!top.has(t));
 const trend:Point[]=[];
 for(const time of [...times].sort()){
   const m=sums.get(time);for(const type of top)trend.push({key:time,group:type,value:m?.get(type)??(unknown.get(time)?.has(type)?null:0)});
   if(other)trend.push({key:time,group:'__other',value:m?[...m].filter(([k])=>!top.has(k)).reduce((s,[,v])=>s+v,0):[...(unknown.get(time)??[])].some(k=>!top.has(k))?null:0});
 }
 // Observed-only line-level phases, full observed interval, average counts/session with evidence.
 const eligible=new Set(rows.filter(r=>r.complete).map(r=>r.id)),observed=new Set(actions.filter(r=>eligible.has(r.session_id)&&r.kind==='observed_event').map(r=>JSON.stringify([r.session_id,r.line_no])));
 const hist=new Map<string,Map<string,number>>();
 for(const r of actions)if(r.kind==='work_phase'&&r.target&&observed.has(JSON.stringify([r.session_id,r.line_no]))){const m=hist.get(r.session_id)??new Map();m.set(r.target,(m.get(r.target)??0)+1);hist.set(r.session_id,m)}
 const phaseKinds=['investigate','review','change','verify','build','environment','git_management','execution','unknown','mixed'];
 const behavior:Point[]=[];const coverage:Record<string,number>={};
 for(const s of stats){const members=(groups.get(s.type)??[]).filter(r=>hist.has(r.id));if(!members.length)continue;coverage[s.type]=members.length;for(const phase of phaseKinds){behavior.push({key:s.type,group:phase,value:members.reduce((sum,r)=>sum+(hist.get(r.id)?.get(phase)??0),0)/members.length})}}
 return {stats,trend,behavior,coverage,usageByType};
}
