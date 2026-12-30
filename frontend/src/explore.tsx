import React,{useMemo} from 'react';
import {TextField,MenuItem,Button} from '@mui/material';
import {ScatterChart,SimpleBarChart} from './charts';
import {PercentField} from './number-field';
import {median,quantile,pearson,spearman} from './statistics';
import {bandContributors,compareBands,inBand,type DateRange} from './period-analysis';

import type {ExploreOptions,PeriodCohort} from './analysis-context';

const fmt=(v:any)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('ja-JP',{maximumFractionDigits:1}):'—';
const signed=(v:number|null)=>v==null?'—':(v>0?'+':'')+fmt(v);
const labels:Record<string,string>={events:'更新イベント数',input:'入力トークン',output:'出力トークン',total:'総使用量',users:'追加指示記録数',tools:'ツール呼び出し数',uncached:'非キャッシュ入力',reasoning:'推論トークン',reads:'読込呼出数',searches:'検索呼出数',edits:'変更呼出数',tests:'検証呼出数',uniqueFiles:'識別読込ファイル数',reread:'再読込率 (%)',promptChars:'指示文字数',outputChars:'ツール出力文字数'};
type Props={rows:any[];other:any[];mode:'explore'|'compare';onSelect?:(id:string)=>void;onCohort?:(cohort:PeriodCohort)=>void;options:ExploreOptions;onOptions:(value:ExploreOptions)=>void;periods?:{a:DateRange;b:DateRange;excludedA:number;excludedB:number}};
const rangeLabel=(r:DateRange)=>r.start.replaceAll('-','/')+' 〜 '+r.end.replaceAll('-','/');
function MetricSelect({label,value,onChange,exclude}:{label:string;value:string;onChange:(v:string)=>void;exclude:string}){
 return <TextField select fullWidth size="small" label={label} value={value} onChange={e=>onChange(e.target.value)}>{Object.entries(labels).map(([k,v])=><MenuItem key={k} value={k} disabled={k===exclude}>{v}</MenuItem>)}</TextField>;
}
export function Explore({rows,other,mode,onSelect,periods,onCohort,options,onOptions}:Props){
 const {x,y,effort,tolerance}=options;
 const change=(patch:Partial<ExploreOptions>)=>onOptions({...options,...patch});
 const effortChoices=useMemo(()=>[...new Set([...rows,...other].map(r=>String(r.effort)))].sort(),[rows,other]);
 const rawA=useMemo(()=>effort?rows.filter(r=>r.effort===effort):rows,[rows,effort]);
 const rawB=useMemo(()=>effort?other.filter(r=>r.effort===effort):other,[other,effort]);
 const valid=(r:any)=>inBand(r[x],{lower:-Infinity,upper:Infinity})&&inBand(r[y],{lower:-Infinity,upper:Infinity});
 const a=useMemo(()=>rawA.filter(valid),[rawA,x,y]),b=useMemo(()=>rawB.filter(valid),[rawB,x,y]);
 const bands=useMemo(()=>mode==='compare'?compareBands(rawA,rawB,x,y):[],[rawA,rawB,x,y,mode]);
 const out=useMemo(()=>mode==='explore'?a.map(r=>{
  const peers=a.filter(p=>p.id!==r.id&&p.model===r.model&&p.effort===r.effort&&Math.abs(p[x]-r[x])<=Math.max(1,Math.abs(r[x])*tolerance/100));
  const values=peers.map(p=>p[y]);const m=median(values),q1=quantile(values,.25),q3=quantile(values,.75);
  return {...r,n:peers.length,baseline:m,diff:m==null?null:r[y]-m,upper:q1==null||q3==null?Infinity:q3+1.5*(q3-q1)};
 }).filter(r=>r.n>=5&&r[y]>r.upper&&x!==y).sort((a,b)=>b.diff-a.diff):[],[a,x,y,tolerance,mode]);
 const filters=<section className="panel analysis-condition"><h3>分析条件</h3>
 <div className="analysis-grid three-cols">
  <MetricSelect label="作業規模の指標" value={x} onChange={x=>change({x})} exclude={y}/>
  <MetricSelect label="評価する指標" value={y} onChange={y=>change({y})} exclude={x}/>
  <TextField select fullWidth size="small" label="推論レベル" value={effort} onChange={e=>change({effort:e.target.value})}><MenuItem value="">すべて</MenuItem>{effort&&!effortChoices.includes(effort)&&<MenuItem value={effort}>{effort}（対象なし）</MenuItem>}{effortChoices.map(v=><MenuItem value={v} key={v}>{v}</MenuItem>)}</TextField>
  {mode==='explore'&&<PercentField label="作業規模の許容差" value={tolerance} onChange={tolerance=>change({tolerance})} helperText="同じ規模とみなす範囲（±）"/>}
 </div>
 <p className="muted condition-count">{mode==='compare'?`A：${a.length} / ${rawA.length} 件　 B：${b.length} / ${rawB.length} 件`:`対象 ${a.length} / ${rawA.length} 件`}。指標が欠損した記録は除外します。</p></section>;
 if(mode==='explore')return <>{filters}<section className="panel"><h3>処理規模と評価指標の関係</h3>{a.length?<ScatterChart data={a.map(r=>({key:r[x],value:r[y],group:r.model}))} options={{axes:{bottom:{title:labels[x]},left:{title:labels[y]}}}}/>:<div className="analysis-empty">分析に必要なデータがありません。指標や条件を変更してください。</div>}<p>Pearson: {pearson(a.map(r=>r[x]),a.map(r=>r[y]))?.toFixed(3)??'—'} / Spearman: {spearman(a.map(r=>r[x]),a.map(r=>r[y]))?.toFixed(3)??'—'} / n={a.length}</p><p className="muted">同じ横軸でも縦軸の値が大きい記録を確認します。相関は因果関係を示しません。</p></section>
 <section className="panel"><h3>同規模の作業より値が大きい記録</h3><p className="muted">同モデル・推論レベル、指定許容範囲（最低1）の近傍5件以上で Q3 + 1.5 IQR を超えた記録です。</p>
 {out.length?<div className="work-table-scroll"><table className="work-table"><thead><tr><th>作業日</th><th>{labels[x]}</th><th>{labels[y]}</th><th>近傍中央値</th><th>モデル</th><th>詳細</th></tr></thead><tbody>{out.slice(0,30).map(r=><tr key={r.id}><td>{r.date??'—'}</td><td>{fmt(r[x])}</td><td>{fmt(r[y])}</td><td>{fmt(r.baseline)}</td><td>{r.model}</td><td><Button size="small" onClick={()=>onSelect?.(r.id)}>詳細</Button></td></tr>)}</tbody></table></div>:<div className="analysis-empty">現在の条件に該当する記録はありません。</div>}</section></>;
 if(!periods)return null;
 const periodA=rangeLabel(periods.a),periodB=rangeLabel(periods.b);
 const both=bands.filter(r=>r.a.n&&r.b.n).length;
 const graph=bands.filter(r=>r.a.n||r.b.n).flatMap(r=>[{key:r.label,group:'A 基準期間',value:r.a.median},{key:r.label,group:'B 比較期間',value:r.b.median}]);
 const drill=(side:'A'|'B',band:typeof bands[number])=>{
  const ids=new Set<string>(bandContributors(side==='A'?rawA:rawB,x,y,band).map(row=>row.id));
  const label=`期間 ${side} · ${labels[x]} ${band.label} · ${labels[y]}${effort?' · 推論 '+effort:''}`;
  onCohort?.({ids,label,range:side==='A'?periods.a:periods.b});
 };
 const count=(side:'A'|'B',band:typeof bands[number])=>{
  const n=(side==='A'?band.a:band.b).n;
  return n&&onCohort?<Button size="small" aria-label={`期間 ${side}、${labels[x]} ${band.label} の作業内容を開く（${n}件）`} onClick={()=>drill(side,band)}>{fmt(n)}</Button>:fmt(n);
 };
 return <>{filters}<section className="panel"><h3>作業規模別の期間比較</h3><p className="muted">同じ{labels[x]}の範囲で、{labels[y]}の中央値を比較します。実際の作業難易度・成果の品質は考慮していません。</p>

 {(!a.length||!b.length)&&<p className="empty">{!a.length&&!b.length?'両期間に':!a.length?'基準期間 A に':'比較期間 B に'}比較可能なデータがありません。期間や分析条件を変更してください。</p>}
 {a.length>0&&b.length>0&&both===0&&<p className="empty">同じ作業規模の範囲に両期間のデータがありません。差分を計算できません。</p>}
 {both>0&&<SimpleBarChart data={graph} options={{height:300,axes:{left:{title:labels[y]},bottom:{title:labels[x]}}}}/>}
 <div className="work-table-scroll"><table className="work-table period-table"><thead><tr><th rowSpan={2} className="band-cell">{labels[x]}</th><th colSpan={3} className="group-start">A 基準期間<small>{periodA}</small></th><th colSpan={3} className="group-start">B 比較期間<small>{periodB}</small></th><th colSpan={2} className="group-start">差分（B − A）</th></tr><tr>{['中央値','P95','件数'].map((v,i)=><th key={'a'+v} className={i===0?'group-start':undefined}>{v}</th>)}{['中央値','P95','件数'].map((v,i)=><th key={'b'+v} className={i===0?'group-start':undefined}>{v}</th>)}<th className="group-start">差</th><th>変化率</th></tr></thead><tbody>{bands.map(r=><tr key={r.label}><td className="band-cell">{r.label}</td><td className="group-start">{fmt(r.a.median)}</td><td>{fmt(r.a.p95)}</td><td>{count('A',r)}</td><td className="group-start">{fmt(r.b.median)}</td><td>{fmt(r.b.p95)}</td><td>{count('B',r)}</td><td className="group-start">{signed(r.difference)}</td><td>{r.percent==null?'—':signed(r.percent)+'%'}</td></tr>)}</tbody></table></div>
 <p className="muted">{onCohort&&'A・Bの件数から、その規模帯の作業内容を調べられます。'}P95 は5件以上で表示。Aが0または片方にデータがない場合、変化率は算出しません。期間をまたぐ記録の除外：A {periods.excludedA} 件、B {periods.excludedB} 件。</p>
 </section></>;
}
