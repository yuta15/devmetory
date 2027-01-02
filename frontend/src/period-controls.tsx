import React from 'react';
import {Alert,Button} from '@mui/material';
import {DateField} from './date-field';
import {aroundChange,periodStatus,previousRange,type DateRange} from './period-analysis';

const messages={missing:'A・Bそれぞれの開始日と終了日を選択してください。',invalid:'終了日は開始日以降の日付を選択してください。',same:'AとBが同じ期間です。別の期間を選択してください。',overlap:'AとBの期間が重なっています。重ならない期間を選択してください。'};

function RangeFields({id,title,range,onChange}:{id:string;title:string;range:DateRange;onChange:(v:DateRange)=>void}){
 return <fieldset className="period-range">
  <legend>{title}</legend>
  <div className="period-dates">
   <DateField id={id+'-start'} labelText="開始日" value={range.start} onChange={e=>onChange({...range,start:e.target.value})}/>
   <DateField id={id+'-end'} labelText="終了日" value={range.end} onChange={e=>onChange({...range,end:e.target.value})}/>
  </div>
 </fieldset>;
}

export function PeriodControls({a,b,onA,onB,onChangePeriods,directory}:{a:DateRange;b:DateRange;onA:(v:DateRange)=>void;onB:(v:DateRange)=>void;onChangePeriods?:(a:DateRange,b:DateRange)=>void;directory?:React.ReactNode}){
 const status=periodStatus(a,b),prev=previousRange(b);
 return <>
  <section className="filters period-filters" aria-label="比較期間">
   <div className="period-filter-top">
    {directory}
    <Button variant="text" size="small" disabled={!prev} onClick={()=>prev&&onA(prev)}>AをBの直前期間に設定</Button>
   </div>
   {onChangePeriods&&<details><summary>設定を変更した日から期間を選ぶ</summary>
    <div className="analysis-links"><DateField id="change-date" labelText="設定の変更日" value="" onChange={e=>{
     const periods=aroundChange(e.target.value,b);
     if(periods)onChangePeriods(periods.a,periods.b);
    }}/></div>
    {prev?<p className="muted">変更日を期間 B の初日にし、現在の期間 B と同じ日数で前後を設定します。</p>:<p className="muted">期間 B の開始日と終了日を先に選択してください。</p>}
   </details>}
   <div className="period-ranges">
    <RangeFields id="period-a" title="A 基準期間" range={a} onChange={onA}/>
    <RangeFields id="period-b" title="B 比較期間" range={b} onChange={onB}/>
   </div>
  </section>
  {status!=='valid'&&<Alert className="period-validation" severity="info" role="status">{messages[status]}</Alert>}
 </>;
}
