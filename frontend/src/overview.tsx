import React from 'react';
import {Autocomplete,Button,Paper,TextField,createFilterOptions} from '@mui/material';
import {TrendCharts} from './trend-charts';
import type {Metrics} from './analysis-api';
import {fmt as metricNumber,pct} from './metric-panels';
import {type Bucket,type Granularity} from './analysis-context';

const filterBuckets=createFilterOptions<string>({limit:100});
const fmt=(n:number|null)=>n===null?'—':n.toLocaleString('ja-JP');
const compact=(n:number|null)=>n===null?'—':new Intl.NumberFormat('ja-JP',{maximumFractionDigits:1,notation:n>=10000?'compact':'standard'}).format(n);
const signed=(n:number)=>n.toLocaleString('ja-JP',{signDisplay:'exceptZero',maximumFractionDigits:1});

function Stat({label,value,sub}:{label:string;value:string|number;sub:string}){
 return <Paper elevation={0} className="metric"><span>{label}</span><b>{value}</b><small>{sub}</small></Paper>;
}

type Props={
 metrics:Metrics;unit:Granularity;
 choice:string;onChoice:(value:string)=>void;
 onDrill:(page:'work'|'behavior',bucket:Bucket)=>void;
};
export function Overview({metrics,unit,choice,onChoice,onDrill}:Props){
 const {current,observed,task,priorRange:prior,delta,percent,timeline}=metrics;
 const data=timeline.map(row=>({key:row.key,group:'総使用量',value:row.total}));
 const valid=data.filter(point=>point.value!==null).map(point=>point.key);
 const selected=valid.includes(choice)?choice:'';
 return <>
  <div className="metrics overview-metrics">
   <Stat label="総トークン使用量" value={compact(current.total.total)} sub={`${fmt(current.total.total)} tokens（${fmt(current.total.count)} / ${fmt(current.updates)} 記録）`}/>
   <Stat label="前期間との差" value={delta===null?'—':percent===null?signed(delta)+' tokens':signed(percent)+'%'}
    sub={prior?`${prior.start} 〜 ${prior.end}${delta===null?' · 使用量記録が不足':percent===null?'':' · '+signed(delta)+' tokens'}`:'比較期間なし'}/>
   <Stat label="観測セッション" value={fmt(observed)} sub={`使用量の更新記録あり ${fmt(current.sessions)} 件`}/>
   <Stat label="入出力・キャッシュ" value={`${compact(current.input.total)} / ${compact(current.output.total)}`}
    sub={`入力のうちキャッシュ ${fmt(current.cached.total)} tokens（${fmt(current.cached.count)} / ${fmt(current.updates)} 記録）`}/>
   <Stat label="観測タスク / 完了" value={task.covered?`${fmt(task.count)} / ${fmt(task.completed)}`:'—'}
    sub={task.covered?'期間内のメイン Codex ターン':'開始 ID を確認できるメイン Codex セッションなし'}/>
   <Stat label="1セッションあたりのタスク数" value={task.averagePerSession===null?'—':metricNumber(task.averagePerSession)+' 件'}
    sub={`期間内開始 ${fmt(task.count)} タスク / ${fmt(task.sessions)} セッション`}/>
   <Stat label="タスク当たりの平均トークン" value={compact(task.average)}
    sub={`期間内完了・総量既知 ${fmt(task.eligible)} / ${fmt(task.count)} タスク`}/>
   <Stat label="キャッシュ読出率" value={pct(current.cacheRate)}
    sub={`入力・読出の取得 ${fmt(current.cacheEligible)} / ${fmt(current.updates)} 更新`}/>
  </div>
  <section className="panel">
   <h3>日別の利用量（JST）</h3>
   <TrendCharts data={current.updates?data:[]} options={{height:290,axes:{left:{title:'トークン'}}}} onPoint={valid.length?onChoice:undefined}/>
   {valid.length>0&&<div className="analysis-links">
    <Autocomplete size="small" options={valid} value={selected||null} onChange={(_,key)=>onChoice(key??'')}
     filterOptions={filterBuckets} renderInput={props=><TextField {...props} label="掘り下げる集計区間（JST）"/>}/>
    <Button size="small" disabled={!selected} onClick={()=>onDrill('work',{key:selected,unit})}>区間の作業を調べる</Button>
    <Button size="small" disabled={!selected} onClick={()=>onDrill('behavior',{key:selected,unit})}>区間の操作を調べる</Button>
   </div>}
  </section>
 </>;
}
