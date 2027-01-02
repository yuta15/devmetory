import React,{useState} from 'react';
import {Button,MenuItem,TextField} from '@mui/material';
import type {PeriodMetrics} from '../server/period';
import {operationName} from './behavior-analysis';
import {TrendCharts} from './trend-charts';
import {workName} from './work-analysis';
import type {DateRange} from './period-analysis';
import type {PeriodCohort} from './analysis-context';

const dimensions={work:'推定作業分類',operation:'操作の種別',file:'参照パス',source:'収集元エージェント'} as const;
const descriptions={
 work:'期間内に使用量・活動・操作・ファイルの記録があるセッションを1件ずつ、全観測範囲の作業分類で集計します。',
 operation:'認識された操作行の件数です。1つの呼出から複数の操作が識別されることがあります。',
 file:'ファイルの読込記録を集計します。上位30パスを表示し、構成比の分母には全パスの読込記録を含めます。',
 source:'使用量更新を持つセッション数と、総トークンの記録分です。',
};
const fmt=(v:number|null)=>v===null?'—':v.toLocaleString('ja-JP');

type Props={
 data:PeriodMetrics;periodA:DateRange;periodB:DateRange;
 onCohort:(page:'work'|'behavior',cohort:PeriodCohort,path?:string)=>void;
};
export function PeriodTrends({data,periodA,periodB,onCohort}:Props){
 const [dimension,setDimension]=useState<keyof typeof dimensions>('work');
 const [unit,setUnit]=useState<'週'|'月'>('週');
 const series=unit==='週'?data.weekly:data.monthly;
 const a=data.a[dimension],b=data.b[dimension];
 const itemsA=new Map(a.items.map(item=>[item.key,item]));
 const itemsB=new Map(b.items.map(item=>[item.key,item]));
 const maxCount=(key:string)=>Math.max(itemsA.get(key)?.count??0,itemsB.get(key)?.count??0);
 const rows=[...new Set([...itemsA.keys(),...itemsB.keys()])].sort((x,y)=>maxCount(y)-maxCount(x)||x.localeCompare(y,'ja'));
 const label=(key:string)=>dimension==='work'?workName(key):dimension==='operation'?operationName(key):
  dimension==='source'?({codex:'Codex','claude-code':'Claude Code'}[key]??key):key;
 const column=(side:'A'|'B',key:string)=>{
  const scope=side==='A'?a:b;
  const item=(side==='A'?itemsA:itemsB).get(key);
  if(!scope.total)return '—';
  const count=item?.count??0;
  return <>
   {item&&(dimension==='work'||dimension==='operation'||dimension==='file')?<Button size="small" onClick={()=>onCohort(dimension==='work'?'work':'behavior',{
    ids:new Set(item.ids),range:side==='A'?periodA:periodB,label:`期間 ${side} · ${label(key)}`,
   },dimension==='file'?key:undefined)} aria-label={`期間 ${side}、${label(key)} を記録したセッション`}>{fmt(count)}</Button>:fmt(count)}
   {' '}{(100*(item?.share??0)).toFixed(1)+'%'}
   {dimension==='source'&&<small className="activity-subvalue">{fmt(item?.tokens??null)} tokens</small>}
  </>;
 };
 return <>
  <section className="panel"><h3>利用量の変化</h3>
   <p>A {fmt(data.a.usage.total)} tokens（{fmt(data.a.usage.count)} / {fmt(data.a.usage.updates)} 更新） · B {fmt(data.b.usage.total)} tokens（{fmt(data.b.usage.count)} / {fmt(data.b.usage.updates)} 更新）</p>
   <div className="analysis-links"><TextField select size="small" label="期間 B の集計単位（JST）" value={unit} onChange={e=>setUnit(e.target.value as '週'|'月')}>
    <MenuItem value="週">週（月曜始まり）</MenuItem><MenuItem value="月">月</MenuItem>
   </TextField></div>
   <TrendCharts data={series} options={{height:250,axes:{left:{title:'トークン'}}}}/>
  </section>
  <section className="panel"><h3>期間ごとの構成</h3>
   <div className="analysis-links"><TextField select size="small" label="構成を比較する対象" value={dimension} onChange={e=>setDimension(e.target.value as keyof typeof dimensions)}>
    {Object.entries(dimensions).map(([key,value])=><MenuItem key={key} value={key}>{value}</MenuItem>)}
   </TextField></div>
   <p className="muted">{descriptions[dimension]} 期間差は変更の効果を示すものではありません。</p>
   <p>A {fmt(a.total)} 件 · B {fmt(b.total)} 件（観測分）</p>
   {rows.length?<div className="work-table-scroll"><table className="work-table"><thead><tr><th>{dimensions[dimension]}</th><th>A 件数・構成比</th><th>B 件数・構成比</th></tr></thead>
    <tbody>{rows.slice(0,dimension==='file'?30:rows.length).map(key=><tr key={key}><td>{label(key)}</td><td>{column('A',key)}</td><td>{column('B',key)}</td></tr>)}</tbody></table></div>:
    <p>比較対象の記録がありません。</p>}
  </section>
 </>;
}
