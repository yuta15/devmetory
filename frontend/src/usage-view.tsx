import React,{useState} from 'react';
import {MenuItem,TextField} from '@mui/material';
import type {Metrics} from './analysis-api';
import {fmt,pct} from './metric-panels';
import {SimpleBarChart} from './charts';
import {TrendCharts} from './trend-charts';
import type {Granularity} from './analysis-context';

const dimensions={source:'収集元エージェント',model:'セッションのモデル',effort:'セッションの推論レベル',directory:'作業ディレクトリ'} as const;
const sourceNames:Record<string,string>={codex:'Codex','claude-code':'Claude Code'};
export function UsageView({metrics,unit}:{metrics:Metrics;unit:Granularity}){
 const [dimension,setDimension]=useState<keyof typeof dimensions>('source');
 const {conditions,current,hours,instructions,operationTime}=metrics;
 const summary=conditions?.[dimension]??[];
 const timeline=metrics.timeline.flatMap(row=>[
  {key:row.key,group:'入力',value:row.input},{key:row.key,group:'出力',value:row.output},
 ]);
 return <>
  <section className="panel">
   <h3>入力・出力の推移（{unit}別・JST）</h3>
   <TrendCharts data={current.updates?timeline:[]} options={{height:290,axes:{left:{title:'トークン'}}}} stack/>
  </section>
  <section className="panel">
   <h3>条件別の利用量</h3>
   <div className="analysis-links"><TextField select size="small" label="集計する条件" value={dimension} onChange={e=>setDimension(e.target.value as keyof typeof dimensions)}>
    {Object.entries(dimensions).map(([key,label])=><MenuItem key={key} value={key}>{label}</MenuItem>)}
   </TextField></div>
   <p className="muted">括弧内は取得件数 / 更新件数。キャッシュは入力、推論は出力の内数です。</p>
   {summary.length?<div className="work-table-scroll"><table className="work-table activity-table"><thead><tr>
    <th>{dimensions[dimension]}</th><th>更新記録のあるセッション</th><th>総トークン</th><th>入力</th><th>キャッシュ読出</th><th>キャッシュ書込</th><th>キャッシュ読出率</th><th>出力</th><th>推論出力</th>
   </tr></thead><tbody>{summary.map(row=><tr key={row.label}><td>{(dimension==='source'?sourceNames[row.label]:undefined)??row.label}</td><td>{fmt(row.sessions)}</td>
    {[row.total,row.input,row.cached,row.cacheWrite,null,row.output,row.reasoning].map((value,i)=><td key={i}>
     {value?fmt(value.total):pct(row.cacheRate)} <small>（{fmt(value?.count??row.cacheEligible)} / {fmt(row.updates)}）</small>
    </td>)}
   </tr>)}</tbody></table></div>:<p>選択期間に使用量更新がありません。</p>}
  </section>
  <section className="panel">
   <h3>時刻帯別の利用量（JST）</h3>
   {hours.some(point=>point.value!==null)?<SimpleBarChart data={hours} options={{height:240,axes:{left:{title:'トークン'}}}}/>:<p>時刻帯別に集計できるトークン記録がありません。</p>}
  </section>
  <section className="panel">
   <h3>ユーザーの指示</h3><p className="muted">メインセッションの明示的な指示 · {unit}別（JST）</p>
   {instructions.length?<TrendCharts data={instructions} options={{height:260,axes:{left:{title:'件'}}}} stack/>:<p>選択期間に明示的な指示記録がありません。</p>}
  </section>
  <section className="panel">
   <h3>計測操作時間</h3>
   {operationTime.count?<p>{operationTime.seconds.toLocaleString('ja-JP',{maximumFractionDigits:2})} 秒 · {fmt(operationTime.count)} 操作 / {fmt(operationTime.sessions)} セッション</p>:<p>対象期間に開始・終了を計測できた操作がありません。</p>}
   <p className="muted">構造化イベントの計測分。並行処理の重複を含みます。</p>
  </section>
 </>;
}
