import React,{useMemo} from 'react';
import {TextField,MenuItem,Button} from '@mui/material';
import {SimpleBarChart,StackedBarChart} from './charts';
import {workName as name,PHASE_NAMES} from './work-analysis';
import {workMetrics,type Usage} from './work-metrics';
import type {SessionRecord,PhaseRow} from './similarity';
const n=(v:number|null)=>v==null?'—':v.toLocaleString('ja-JP',{maximumFractionDigits:1});
type Props={
 rows:SessionRecord[];tokens:Usage[];actions:PhaseRow[];workById:Map<string,string>;bucket:(stamp:string)=>string;bucketKeys:string[];
 intentById:Map<string,string>;grouping:'observed'|'intent';onGrouping:(value:'observed'|'intent')=>void;
 choice:string;onChoice:(value:string)=>void;onDrill:(page:'behavior'|'efficiency',work:string)=>void;
};
export function WorkCharts({rows,tokens,actions,workById,bucket,bucketKeys,intentById,grouping,onGrouping,choice,onChoice,onDrill}:Props){
 const map=grouping==='observed'?workById:intentById;
 const analysisRows=useMemo(()=>grouping==='observed'?rows:rows.map(r=>({...r,work:map.get(r.id)??'intent:missing'})),[rows,map,grouping]);
 const d=useMemo(()=>workMetrics(analysisRows,tokens,actions,map,bucket,bucketKeys),[analysisRows,tokens,actions,map,bucket,bucketKeys]);
 const costLabel=(type:string,count:number)=>`${name(type)}（n=${count}）`;
 const stats=d.stats.filter(x=>x.n).sort((a,b)=>b.mean!-a.mean!);
 const costs=stats.flatMap(x=>[{key:costLabel(x.type,x.n),group:'平均',value:x.mean},{key:costLabel(x.type,x.n),group:'中央値',value:x.median}]);
 const trend=d.trend.map(x=>({...x,group:name(x.group)}));
 const behavior=d.behavior.map(x=>({...x,key:name(x.key)+'（n='+d.coverage[x.key]+'）',group:PHASE_NAMES[x.group]??x.group}));
 const highest=stats[0],topBehavior=d.behavior.filter(x=>x.group==='investigate').sort((a,b)=>b.value!-a.value!)[0];
 const categories=[...new Set([...d.stats.map(row=>row.type),...d.trend.map(row=>row.group)])].filter(type=>type!=='__other');
 const selected=categories.includes(choice)?choice:'';
 return <>
 <section className="panel"><div className="work-toolbar"><TextField select size="small" label="作業分類の根拠" value={grouping} onChange={e=>onGrouping(e.target.value as Props['grouping'])}><MenuItem value="observed">実際の記録（変更先・操作）</MenuItem><MenuItem value="intent">初回指示の目的候補（ルール推定）</MenuItem></TextField><span className="muted">{grouping==='observed'?'全セッションの操作記録から分類。実際の依頼目的とは限りません。':'最初の明示的な人間の指示を分類。複数目的・判定不能は独立カテゴリ。子エージェントは指示記録なし。'}</span></div></section>
 <section className="panel"><h3>作業内容別のトークン消費量</h3><p className="muted">セッションあたり平均と中央値。期間内に全観測範囲が収まる、総トークンがすべて記録されたセッションのみ。n は比較に使ったセッション数。</p>
 {costs.length?<SimpleBarChart data={costs} options={{horizontal:true,unit:'tokens',height:Math.max(240,stats.length*45+75)}} onPoint={(key:string)=>{const match=stats.find(row=>costLabel(row.type,row.n)===key);if(match)onChoice(match.type)}}/>:<p className="empty">比較可能な記録がありません</p>}
 {highest&&<p className="analysis-note"><b>平均が最大：{name(highest.type)}</b>　{n(highest.mean)} tokens（n={highest.n}）。平均と中央値の乖離は一部の高消費ケースの影響を調べる手掛かりです。難易度は未調整です。</p>}
 {categories.length>0&&<div className="analysis-links">
  <TextField select size="small" label="掘り下げる作業分類" value={selected} onChange={e=>onChoice(e.target.value)}>
   <MenuItem value="">分類を選択</MenuItem>{categories.map(type=><MenuItem key={type} value={type}>{name(type)}</MenuItem>)}
  </TextField>
  <Button size="small" disabled={!selected} onClick={()=>onDrill('behavior',selected)}>行動を調べる</Button>
  <Button size="small" disabled={!selected} onClick={()=>onDrill('efficiency',selected)}>効率を比較する</Button>
 </div>}
 </section>
 <section className="panel"><h3>作業内容別のトークン推移</h3><p className="muted">選択した分類根拠を期間内の使用量に対応付け、選択した日・月・時間単位で積み上げます。消費量上位6分類＋その他。使用記録のない区間は0、トークン値が不明な記録は欠損扱い。分類を実作業単位の消費と断定しません。</p>
 {trend.length?<StackedBarChart data={trend} options={{axes:{left:{title:'tokens'}},height:340}}/>:<p className="empty">トークン記録がありません</p>}
 <p className="analysis-note">増加が特定の作業内容に集中しているか、複数の作業が増えているかを確認できます。セッション数の増加と1件あたりの消費増加は別の要因です。</p></section>
 <section className="panel"><h3>作業内容別の行動傾向</h3><p className="muted">期間内の全観測範囲がそろった構造化ログのみ。各操作フェーズの平均件数／セッション（n は対象数）。複合操作は独立カテゴリに分類しています。</p>
 {behavior.length?<StackedBarChart data={behavior} options={{horizontal:true,unit:'平均操作件数',height:Math.max(250,Object.keys(d.coverage).length*46+100)}}/>:<p className="empty">構造化行動の記録がありません</p>}
 {topBehavior&&<p className="analysis-note">調査・読込の平均件数が最も多い分類は <b>{name(topBehavior.key)}</b>（{n(topBehavior.value)} 件/セッション）。設計・調査で多いのは自然な場合があります。同じ分類の中で類似セッションを比較してください。</p>}
 </section>
 </>;
}
