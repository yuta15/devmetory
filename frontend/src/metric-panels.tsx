import React from 'react';
import {activityNames} from './activity-cost';
import type {Metrics} from './analysis-api';

export const fmt=(value:number|null)=>value===null?'—':value.toLocaleString('ja-JP',{maximumFractionDigits:2});
export const pct=(value:number|null)=>value===null?'—':value.toLocaleString('ja-JP',{style:'percent',maximumFractionDigits:1});

export function TaskPhases({task,phases}:{task:Metrics['task'];phases:Metrics['phases']}){
 const byPhase=new Map(phases.map(row=>[row.phase,row]));
 const tasks=new Map(task.phases.map(row=>[row.phase,row]));
 const keys=[...new Set([...tasks.keys(),...byPhase.keys()])];
 return <section className="panel">
  <h3>工程別のタスクと使用量</h3>
  <p className="muted">{task.covered?`タスクは期間内に開始したメイン Codex ターン ${fmt(task.count)} 件。`:'開始 ID を確認できるメイン Codex セッションがありません。'} 工程はメッセージの手がかりから推定します。
   同じタスクを該当する各工程に1件ずつ含めるため、比率の合計は100%を超える場合があります。</p>
  <p className="muted">使用量は期間内の全エージェントの更新が対象です。対応が確認できる工程に更新を一度だけ計上します。</p>
  {keys.length?<div className="work-table-scroll"><table className="work-table">
   <thead><tr><th>工程</th><th>タスク</th><th>タスクの比率</th><th>関連トークン</th><th>総量取得 / 更新</th></tr></thead>
   <tbody>{keys.map(phase=>{
    const info=byPhase.get(phase),count=tasks.get(phase);
    return <tr key={phase}><td>{activityNames[phase]??phase}</td><td>{task.count?fmt(count?.tasks??0):'—'}</td>
     <td>{pct(count?.share??(task.count?0:null))}</td><td>{fmt(info?.tokens??null)}</td>
     <td>{info?`${fmt(info.known)} / ${fmt(info.known+info.missing)}`:'—'}</td></tr>;
   })}</tbody>
  </table></div>:<p>工程や使用量を集計できる記録がありません。</p>}
 </section>;
}

export function SubagentUsage({agents}:{agents:Metrics['agents']}){
 return <section className="panel">
  <h3>サブエージェントの利用</h3>
  <p>直接呼出 {fmt(agents.requests)} 件（起動要求 {fmt(agents.spawnRequests)} 件） · 内部参照 {fmt(agents.internalReferences)} 件 · 構造化完了記録 {fmt(agents.observedAgent)} 件（起動 {fmt(agents.observedSpawn)} 件）</p>
  <p>観測した子セッション {fmt(agents.children)} 件 · 子の総トークン {fmt(agents.usage.total)}（総量取得 {fmt(agents.usage.count)} 件）</p>
  <p className="muted">呼出・内部参照・完了記録は別々の観測です。子の使用量は子セッションに計上します。</p>
 </section>;
}
