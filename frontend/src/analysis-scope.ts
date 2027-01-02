import type {Activity} from './activity';
import type {Bucket,Granularity,View} from './analysis-context';
import type {DateRange} from './period-analysis';

const jst=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=(timestamp:string)=>jst.format(new Date(timestamp));
export const day=(timestamp:string)=>stamp(timestamp).slice(0,10);
export function timeKey(timestamp:string,unit:Granularity){
 const local=stamp(timestamp);
 if(unit==='月')return local.slice(0,7);
 if(unit==='週'){
  const date=new Date(local.slice(0,10)+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
 }
 if(unit==='時間')return local.slice(0,13)+':00';
 return local.slice(0,10);
}

export function sessionModel(activity:Activity[],requestUsage:boolean){
 const models=new Set(activity.filter(row=>requestUsage||row.kind==='context').flatMap(row=>row.model?[row.model]:[]));
 return models.size===1?[...models][0]:models.size?'複数':'不明';
}

export function memberIds(ids:string[],view:Pick<View,'directory'|'source'|'model'|'work'|'periodCohort'>,sources:Record<string,string>,cwds:Record<string,string>,models:ReadonlyMap<string,string>,work:ReadonlyMap<string,string>,intent:ReadonlyMap<string,string>){
 const category=view.work?.value;
 const classification=category?.startsWith('intent:')?intent:work;
 const periodIds=view.periodCohort?.value.ids;
 return new Set(ids.filter(id=>{
  const cwd=cwds[id];
  return (!view.directory||cwd===view.directory||cwd?.startsWith(view.directory.endsWith('/')?view.directory:view.directory+'/'))
   &&(!view.source||(sources[id]??'codex')===view.source)
   &&(!view.model||models.get(id)===view.model)
   &&(!category||classification.get(id)===category)
   &&(!periodIds||periodIds.has(id));
 }));
}

export function actionCounts(actions:{session_id:string;kind:string}[],kind:string){
 const counts=new Map<string,number>();
 for(const action of actions)if(action.kind===kind)counts.set(action.session_id,(counts.get(action.session_id)??0)+1);
 return counts;
}

const hourMs=3_600_000;
const dayMs=24*hourMs;
const midnight=(date:string)=>Date.parse(date+'T00:00:00+09:00');
export function timeWindow(range:DateRange,bucket?:Bucket){
 let start=range.start?midnight(range.start):-Infinity;
 let end=range.end?midnight(range.end)+dayMs:Infinity;
 if(bucket){
  const first=bucket.unit==='月'?midnight(bucket.key+'-01'):(bucket.unit==='日'||bucket.unit==='週')?midnight(bucket.key):Date.parse(bucket.key.replace(' ','T')+':00+09:00');
  let next=first+(bucket.unit==='時間'?hourMs:bucket.unit==='週'?7*dayMs:dayMs);
  if(bucket.unit==='月'){
   const [year,month]=bucket.key.split('-').map(Number);
   next=Date.UTC(year,month,1)-9*hourMs;
  }
  start=Math.max(start,first);
  end=Math.min(end,next);
 }
 return {start,end};
}
