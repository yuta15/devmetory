import React from 'react';
import {TextField,MenuItem,Button} from '@mui/material';
import {SimpleBarChart,StackedBarChart} from './charts';
import {workName as name,PHASE_NAMES} from './work-analysis';
import type {Metrics} from './analysis-api';
const n=(v:number|null)=>v==null?'—':v.toLocaleString('ja-JP',{maximumFractionDigits:1});
type Props={
 data:NonNullable<Metrics['workCharts']>;
 grouping:'observed'|'intent';onGrouping:(value:'observed'|'intent')=>void;
 choice:string;onChoice:(value:string)=>void;onDrill:(page:'behavior'|'work',work:string)=>void;
};
export function WorkCharts({data:d,grouping,onGrouping,choice,onChoice,onDrill}:Props){
 const costLabel=(type:string,count:number)=>`${name(type)}（n=${count}）`;
 const stats=d.stats.filter(x=>x.n).sort((a,b)=>b.mean!-a.mean!);
 const costs=stats.flatMap(x=>[{key:costLabel(x.type,x.n),group:'平均',value:x.mean},{key:costLabel(x.type,x.n),group:'中央値',value:x.median}]);
 const trend=d.trend.map(x=>({...x,group:name(x.group)}));
 const behavior=d.behavior.map(x=>({...x,key:name(x.key)+'（n='+d.coverage[x.key]+'）',group:PHASE_NAMES[x.group]??x.group}));
 const categories=[...new Set([...d.stats.map(row=>row.type),...d.trend.map(row=>row.group)])].filter(type=>type!=='__other');
 const selected=categories.includes(choice)?choice:'';
 return <>
 <section className="panel"><div className="work-toolbar"><TextField select size="small" label="作業分類の根拠" value={grouping} onChange={e=>onGrouping(e.target.value as Props['grouping'])}><MenuItem value="observed">実際の記録（変更先・操作）</MenuItem><MenuItem value="intent">初回指示の目的候補（ルール推定）</MenuItem></TextField><span className="muted">{grouping==='observed'?'全セッションの操作記録から分類。実際の依頼目的とは限りません。':'最初の明示的な人間の指示を分類。複数目的・判定不能は独立カテゴリ。子エージェントは指示記録なし。'}</span></div></section>
 <section className="panel"><h3>作業内容別のトークン消費量</h3><p className="muted">セッションあたりの平均・中央値。全観測範囲が期間内に収まり、総量の欠損がないセッションが対象（n は対象数）。難易度は未調整です。</p>
 {costs.length?<SimpleBarChart data={costs} options={{horizontal:true,unit:'tokens',height:Math.max(240,stats.length*45+75)}} onPoint={(key:string)=>{const match=stats.find(row=>costLabel(row.type,row.n)===key);if(match)onChoice(match.type)}}/>:<p className="empty">比較可能な記録がありません</p>}
 {d.stats.length>0&&<div className="work-table-scroll"><table className="work-table activity-table">
  <thead><tr><th>分類</th><th>使用量更新のあるセッション</th><th>総トークン（記録分）</th><th>取得更新</th><th>最小〜最大</th></tr></thead>
  <tbody>{d.stats.map(row=>{
   const usage=d.usageByType[row.type];
   return <tr key={row.type}><td>{name(row.type)}</td><td>{n(row.count)}</td><td>{n(usage?.total??null)}</td>
    <td>{usage?`${n(usage.known)} / ${n(usage.updates)}`:'—'}</td><td>{row.n?`${n(row.min)} 〜 ${n(row.max)}（n=${n(row.n)}）`:'—'}</td></tr>;
  })}</tbody></table></div>}
 {categories.length>0&&<div className="analysis-links">
  <TextField select size="small" label="掘り下げる作業分類" value={selected} onChange={e=>onChoice(e.target.value)}>
   <MenuItem value="">分類を選択</MenuItem>{categories.map(type=><MenuItem key={type} value={type}>{name(type)}</MenuItem>)}
  </TextField>
  <Button size="small" disabled={!selected} onClick={()=>onDrill('behavior',selected)}>行動を調べる</Button>
  <Button size="small" disabled={!selected} onClick={()=>onDrill('work',selected)}>近い作業と比較する</Button>
 </div>}
 </section>
 <section className="panel"><h3>作業内容別のトークン推移</h3><p className="muted">消費量上位6分類とその他。記録のない区間は0、値が不明な記録は欠損です。</p>
 {trend.length?<StackedBarChart data={trend} options={{axes:{left:{title:'tokens'}},height:340}}/>:<p className="empty">トークン記録がありません</p>}
 </section>
 <section className="panel"><h3>作業内容別の行動傾向</h3><p className="muted">期間内の全観測範囲がそろった構造化ログのみ。各操作フェーズの平均件数／セッション（n は対象数）。複合操作は独立カテゴリに分類しています。</p>
 {behavior.length?<StackedBarChart data={behavior} options={{horizontal:true,unit:'平均操作件数',height:Math.max(250,Object.keys(d.coverage).length*46+100)}}/>:<p className="empty">構造化行動の記録がありません</p>}
 </section>
 </>;
}
