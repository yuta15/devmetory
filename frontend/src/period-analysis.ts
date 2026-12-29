export type DateRange={start:string;end:string};
export type Bounds={min:string;max:string};
const DAY=86400000;
function dateValue(s:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;const v=Date.parse(s+'T00:00:00Z');return Number.isFinite(v)&&new Date(v).toISOString().slice(0,10)===s?v:NaN}
export function rangeValid(r:DateRange){return Number.isFinite(dateValue(r.start))&&Number.isFinite(dateValue(r.end))&&r.start<=r.end}
export function previousRange(r:DateRange):DateRange|null{
 if(!rangeValid(r))return null;
 const start=dateValue(r.start),end=dateValue(r.end),days=(end-start)/DAY+1;
 return {start:new Date(start-days*DAY).toISOString().slice(0,10),end:new Date(start-DAY).toISOString().slice(0,10)};
}
export function periodStatus(a:DateRange,b:DateRange):'valid'|'missing'|'invalid'|'same'|'overlap'{
 if(!a.start||!a.end||!b.start||!b.end)return 'missing';
 if(!rangeValid(a)||!rangeValid(b))return 'invalid';
 if(a.start===b.start&&a.end===b.end)return 'same';
 if(a.start<=b.end&&b.start<=a.end)return 'overlap';
 return 'valid';
}
export function completePeriod<T extends {session_id:string}>(events:T[],range:DateRange,bounds:Map<string,Bounds>,localDay:(e:T)=>string){
 if(!rangeValid(range))return {events:[] as T[],excluded:0};
 const selected=events.filter(e=>{const d=localDay(e);return d>=range.start&&d<=range.end});
 const excluded=new Set<string>();
 const accepted=selected.filter(e=>{const b=bounds.get(e.session_id);const ok=!!b&&b.min>=range.start&&b.max<=range.end;if(!ok)excluded.add(e.session_id);return ok});
 return {events:accepted,excluded:excluded.size};
}
// Fixed meaningful intervals shared by both periods. Upper endpoints are inclusive,
// so decimal rates or fractional readings never fall into a gap.
export function bandsFor(axis:string){
 const limits=axis==='reread'?[20,40,60,80,100]:
  ['total','input','output','reasoning','uncached'].includes(axis)?[10_000,100_000,1_000_000,10_000_000,100_000_000]:
  ['promptChars','outputChars'].includes(axis)?[100,1_000,10_000,100_000,1_000_000]:
  [20,50,100,200];
 const fmt=(v:number)=>v.toLocaleString('ja-JP');
 return [...limits,Infinity].map((upper,i)=>{const lower=i?limits[i-1]:-Infinity;return {lower,upper,label:i===0?`0〜${fmt(upper)}`:upper===Infinity?`${fmt(lower)} 超`:`${fmt(lower)} 超〜${fmt(upper)}`}});
}
const quantile=(values:number[],p:number):number|null=>{if(!values.length)return null;const v=[...values].sort((a,b)=>a-b),i=(v.length-1)*p,l=Math.floor(i);return v[l]+(v[Math.ceil(i)]-v[l])*(i-l)};
export function compareBands(a:Record<string,unknown>[],b:Record<string,unknown>[],axis:string,metric:string){
 const nums=(rows:Record<string,unknown>[],lower:number,upper:number)=>rows.filter(r=>typeof r[axis]==='number'&&Number.isFinite(r[axis])&&(r[axis] as number)>=0&&(r[axis] as number)>lower&&(r[axis] as number)<=upper&&typeof r[metric]==='number'&&Number.isFinite(r[metric])&&(r[metric] as number)>=0).map(r=>r[metric] as number);
 return bandsFor(axis).map(band=>{
  const av=nums(a,band.lower,band.upper),bv=nums(b,band.lower,band.upper);
  const am=quantile(av,.5),bm=quantile(bv,.5);
  return {...band,a:{n:av.length,median:am,p95:av.length>=5?quantile(av,.95):null},b:{n:bv.length,median:bm,p95:bv.length>=5?quantile(bv,.95):null},difference:am==null||bm==null?null:bm-am,percent:am==null||bm==null||am===0?null:(bm/am-1)*100};
 });
}
