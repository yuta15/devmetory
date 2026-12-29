// Pure deterministic analysis shared by the browser and the local audit CLI.
export type Vector=Map<string,number>;
export type PromptFeature={session_id:string;feature:string;count:number};
export type PhaseRow={session_id:string;line_no:number;kind:string;target:string|null};
export type SessionRecord={id:string;model:string;effort:string;role:string;events:number;total:number|null;uncached:number|null;users:number|null;output:number|null;reads:number|null;searches:number|null;edits:number|null;tests:number|null;work:string;complete:boolean;date?:string;cwd?:string};
export type Mode='prompt'|'behavior'|'combined';
export type Options={mode:Mode;threshold:number;matchModel:boolean;matchRole:boolean;matchWork:boolean;tolerance:number};
export const defaults:Options={mode:'combined',threshold:.45,matchModel:true,matchRole:true,matchWork:false,tolerance:.5};
const add=(v:Vector,k:string,n=1)=>v.set(k,(v.get(k)??0)+n);
export function cosine(a?:Vector,b?:Vector):number|null{
 if(!a?.size||!b?.size)return null;
 let dot=0,aa=0,bb=0;
 for(const [k,x] of a){aa+=x*x;dot+=x*(b.get(k)??0)}
 for(const x of b.values())bb+=x*x;
 return aa&&bb?Math.max(0,Math.min(1,dot/Math.sqrt(aa*bb))):null;
}
export function promptVectors(features:PromptFeature[],ids:Set<string>){
 const raw=new Map<string,Vector>(),df=new Map<string,number>();
 for(const f of features){if(!ids.has(f.session_id)||f.count<=0)continue;const v=raw.get(f.session_id)??new Map();add(v,f.feature,f.count);raw.set(f.session_id,v)}
 for(const v of raw.values())for(const k of v.keys())add(df,k);
 for(const v of raw.values())for(const [k,c] of v)v.set(k,(1+Math.log(c))*(1+Math.log((1+raw.size)/(1+(df.get(k)??0)))));
 return raw;
}
export function behaviorVectors(actions:PhaseRow[],ids:Set<string>){
 const observed=new Set<string>(),phases=new Map<string,PhaseRow[]>();
 const key=(r:PhaseRow)=>JSON.stringify([r.session_id,r.line_no]);
 for(const r of actions)if(ids.has(r.session_id)&&r.kind==='observed_event')observed.add(key(r));
 for(const r of actions)if(r.kind==='work_phase'&&r.target&&observed.has(key(r))){const a=phases.get(r.session_id)??[];a.push(r);phases.set(r.session_id,a)}
 const result=new Map<string,{hist:Vector;trans:Vector;count:number}>();
 for(const [id,rows] of phases){
   const sorted=rows.sort((a,b)=>a.line_no-b.line_no),hist:Vector=new Map(),trans:Vector=new Map();
   // At least two observed phases and at least one identifiable phase.
   if(sorted.length<2||sorted.every(r=>r.target==='unknown'||r.target==='mixed'))continue;
   let previous:string|null=null;
   for(const r of sorted){const p=r.target!;add(hist,p);if(previous&&previous!==p)add(trans,previous+'|'+p);previous=p}
   result.set(id,{hist,trans,count:sorted.length});
 }
 return result;
}
export function buildIndex(rows:SessionRecord[],actions:PhaseRow[],features:PromptFeature[]){
 const eligible=rows.filter(x=>x.complete),ids=new Set(eligible.map(r=>r.id));
 return {rows:eligible,prompt:promptVectors(features,ids),behavior:behaviorVectors(actions,ids)};
}
export type Index=ReturnType<typeof buildIndex>;
export function scorePair(index:Index,a:string,b:string,mode:Mode){
 const prompt=cosine(index.prompt.get(a),index.prompt.get(b)),av=index.behavior.get(a),bv=index.behavior.get(b);
 const hist=cosine(av?.hist,bv?.hist),trans=cosine(av?.trans,bv?.trans);
 const behavior=hist==null?null:trans==null?hist:.6*hist+.4*trans;
 const score=mode==='prompt'?prompt:mode==='behavior'?behavior:prompt==null||behavior==null?null:.65*prompt+.35*behavior;
 return {score,prompt,behavior,transition:trans};
}
const known=(s:string)=>!!s&&!s.includes('不明')&&!s.includes('複数');
export function comparable(a:SessionRecord,b:SessionRecord,o:Options){
 if(a.id===b.id||!a.complete||!b.complete)return false;
 if(o.matchRole&&(!known(a.role)||!known(b.role)||a.role!==b.role))return false;
 if(o.matchModel&&(!known(a.model)||!known(a.effort)||a.effort.includes(',')||b.model!==a.model||b.effort!==a.effort))return false;
 if(o.matchWork&&a.work!==b.work)return false;
 if(o.tolerance>=0&&(a.events===0||Math.abs(b.events-a.events)/a.events>o.tolerance))return false;
 return true;
}
export function findPeers(index:Index,id:string,o:Options){
 const target=index.rows.find(r=>r.id===id);
 if(!target)return {target,eligible:0,scorable:0,matches:[]};
 const eligible=index.rows.filter(r=>comparable(target,r,o));
 const scored=eligible.map(row=>({row,...scorePair(index,target.id,row.id,o.mode)})).filter(r=>r.score!=null);
 return {target,eligible:eligible.length,scorable:scored.length,matches:scored.filter(r=>r.score!>=o.threshold).sort((a,b)=>b.score!-a.score!||a.row.id.localeCompare(b.row.id))};
}
export function median(values:(number|null)[]){
 const a=values.filter((v):v is number=>v!=null&&Number.isFinite(v)).sort((x,y)=>x-y); const m=Math.floor(a.length/2);
 return {n:a.length,value:!a.length?null:a.length%2?a[m]:(a[m-1]+a[m])/2};
}
export function efficiency(target:SessionRecord,peers:SessionRecord[]){
 const fields=['total','uncached','output','users','reads','searches','edits','tests'] as const;
 return fields.map(field=>{const x=median(peers.map(p=>p[field])),v=target[field];return {field,target:v,median:x.value,n:x.n,delta:v==null||x.value==null||x.value===0?null:(v/x.value-1)*100}});
}

// Work-level exploration. The unit remains a recorded session internally,
// but all cases are matched automatically rather than asking for an ID.
export type MatchMode='category'|Mode;
export type MetricKey='total'|'uncached'|'output'|'users'|'reads'|'searches'|'edits'|'tests';
export type CohortOptions=Omit<Options,'mode'|'matchWork'> & {mode:MatchMode;category:string;metric:MetricKey;minPeers:number};
export const cohortDefaults:CohortOptions={mode:'category',threshold:.45,matchModel:true,matchRole:true,tolerance:.5,category:'',metric:'total',minPeers:3};
const unknownWork=new Set(['unknown','uncollected','no_evidence','change_unknown']);
const finite=(v:number|null):v is number=>v!=null&&Number.isFinite(v)&&v>=0;
export type CaseComparison={row:SessionRecord;observed:number;baseline:number;peers:SessionRecord[];ratio:number|null;difference:number;matchScore:number|null};
export function compareWork(index:Index,o:CohortOptions){
 const selected=index.rows.filter(r=>!o.category||r.work===o.category);
 const groups=new Map<string,SessionRecord[]>();
 for(const r of selected){if(!groups.has(r.work))groups.set(r.work,[]);groups.get(r.work)!.push(r)}
 const excluded={unclassified:0,missingMetric:0,fewCandidates:0,missingFeatures:0,lowSimilarity:0};
 const cases:CaseComparison[]=[];
 const byWork=[...groups].map(([work,list])=>{
  const matched:CaseComparison[]=[];
  for(const row of list){
   if(unknownWork.has(work)){excluded.unclassified++;continue}
   if(!finite(row[o.metric])){excluded.missingMetric++;continue}
   const options:Options={...o,mode:o.mode==='category'?'behavior':o.mode,matchWork:true};
   const candidates=list.filter(other=>finite(other[o.metric])&&comparable(row,other,options));
   if(candidates.length<o.minPeers){excluded.fewCandidates++;continue}
   const scored=candidates.map(other=>({row:other,score:o.mode==='category'?1:scorePair(index,row.id,other.id,o.mode).score})).filter(v=>v.score!=null);
   if(scored.length<o.minPeers){excluded.missingFeatures++;continue}
   const peers=scored.filter(v=>o.mode==='category'||v.score!>=o.threshold).sort((a,b)=>b.score!-a.score!||Math.abs(a.row.events-row.events)-Math.abs(b.row.events-row.events)||a.row.id.localeCompare(b.row.id)).slice(0,20);
   if(peers.length<o.minPeers){excluded.lowSimilarity++;continue}
   const reference=median(peers.map(p=>p.row[o.metric])).value!;
   const observed=row[o.metric]!;
   const item:CaseComparison={row,observed,baseline:reference,peers:peers.map(p=>p.row),ratio:reference>0?observed/reference:null,difference:observed-reference,matchScore:o.mode==='category'?null:median(peers.map(p=>p.score)).value};
   cases.push(item);matched.push(item);
  }
  const comparableRatios=matched.filter(c=>c.ratio!=null);
  return {work,total:list.length,matched:matched.length,ratioN:comparableRatios.length,high:comparableRatios.filter(c=>c.ratio!>=1.5).length,zeroBaseline:matched.length-comparableRatios.length,ratio:median(comparableRatios.map(c=>c.ratio)).value};
 }).sort((a,b)=>b.total-a.total||a.work.localeCompare(b.work));
 const high=cases.filter(c=>c.ratio!=null&&c.ratio>=1.5).sort((a,b)=>b.ratio!-a.ratio!||b.difference-a.difference||a.row.id.localeCompare(b.row.id));
 const zero=cases.filter(c=>c.baseline===0&&c.observed>0).sort((a,b)=>b.difference-a.difference);
 return {selected:selected.length,cases,byWork,high,zero,excluded,ratioN:cases.filter(c=>c.ratio!=null).length};
}
