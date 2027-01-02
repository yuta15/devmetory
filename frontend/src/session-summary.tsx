import React,{useState} from 'react';
import {Chip} from '@mui/material';
import {WORK_NAMES} from './work-analysis';
import {SessionComparison} from './similarity-view';
import type {SessionRecord,PhaseRow,PromptFeature} from './similarity';
const n=(v:number|null)=>v==null?'—':v.toLocaleString('ja-JP',{maximumFractionDigits:1});
export function SessionSummary({row,rows,actions,prompts}:{row:SessionRecord;rows:SessionRecord[];actions:PhaseRow[];prompts:PromptFeature[]}){
 const [open,setOpen]=useState(false);
 return <section className="panel session-summary">
  <div className="session-heading"><div><h3>セッションの要約</h3><p className="muted">初回観測日（JST） {row.date||'不明'} · {row.model} / {row.effort}</p></div><div className="session-tags"><Chip size="small" label={WORK_NAMES[row.work]??row.work} variant="outlined"/><Chip size="small" label={row.role} variant="outlined"/></div></div>
  <div className="session-kpis">{[['総トークン',row.total],['非キャッシュ入力',row.uncached],['出力トークン',row.output]].map(([k,v])=><div key={String(k)}><span>{k}</span><strong>{n(v as number|null)}</strong><small>tokens</small></div>)}</div>
  <h4>操作の内訳</h4><dl className="session-actions">{[['更新イベント',row.events],['追加指示',row.users],['検索',row.searches],['読込',row.reads],['変更',row.edits],['検証',row.tests]].map(([k,v])=><div key={String(k)}><dt>{k}</dt><dd>{n(v as number|null)}</dd></div>)}</dl>
  {!row.complete&&<p className="analysis-note">選択期間の外にも記録があります。表示する使用量・操作量は選択期間内のみです。</p>}
  {row.events===0?<p className="muted">選択期間に使用量の更新記録がありません。</p>:<details className="advanced-controls" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>近い作業と比較する</summary>{open&&<SessionComparison row={row} rows={rows} actions={actions} prompts={prompts}/>}</details>}
 </section>;
}
