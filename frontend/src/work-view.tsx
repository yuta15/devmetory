import React,{useMemo} from 'react';
import {Paper} from '@mui/material';
import type {Action} from './behavior-analysis';
import type {Agent} from './activity';
import {summarizeWork,WORK_NAMES,FILE_NAMES,INTENT_NAMES,PHASE_NAMES,VERIFY_NAMES,type WorkFile} from './work-analysis';

const n=(value:number|null)=>value==null?'—':value.toLocaleString('ja-JP',{maximumFractionDigits:1});
const ratio=(num:number,den:number)=>den?(100*num/den).toFixed(1)+'%':'—';
const sourceLabel=(s:string)=>s==='observed'?'構造化':s==='static'?'旧ログ・静的':'記録なし';
function Stat({label,value,desc}:{label:string;value:string;desc:string}){return <Paper elevation={0} className="metric"><span>{label}</span><b>{value}</b><small>{desc}</small></Paper>}
function Section({title,desc,children}:{title:string;desc:string;children:React.ReactNode}){return <section className="panel work-panel"><h3>{title}</h3><p className="muted">{desc}</p>{children}</section>}
function Table({heads,children}:{heads:string[];children:React.ReactNode}){return <div className="work-table-scroll"><table className="work-table"><thead><tr>{heads.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>}
const empty=<p className="empty">比較可能な記録がありません</p>;

export function WorkView({actions,files,agents,tokens,covered,ready}:{actions:Action[];files:WorkFile[];agents:Agent[];tokens:Record<string,number|null>;covered:ReadonlySet<string>;ready:boolean}){
 const d=useMemo(()=>summarizeWork(actions,files,agents,tokens,covered),[actions,files,agents,tokens,covered]);
 if(!ready)return <Section title="作業分類データが見つかりません" desc="v28で再収集が必要です。"><code>make collect FORCE=1</code></Section>;
 const observedVerify=d.verifyGroups.filter(r=>r.source==='observed');
 const verifyTotal=observedVerify.reduce((s,r)=>s+r.runs,0),verifyRepeat=observedVerify.reduce((s,r)=>s+r.repeats,0);
 const classified=d.sessions.filter(r=>!['unknown','no_evidence','uncollected','change_unknown'].includes(r.type)).length;
 const pCommon=d.parentPairs.reduce((s,r)=>s+r.common,0),pTotal=d.parentPairs.reduce((s,r)=>s+r.childPaths,0);
 const sCommon=d.siblingGroups.reduce((s,r)=>s+r.sharedOccurrences,0),sTotal=d.siblingGroups.reduce((s,r)=>s+r.sumPaths,0);
 return <>
 <div className="metrics">
   <Stat label="作業分類の識別" value={n(classified)+' / '+n(d.sessions.length)} desc="期間内のセッション（推定分類）"/>
   <Stat label="読込の再出現率" value={ratio(d.readRepeat,d.reads)} desc={n(d.readRepeat)+' / '+n(d.reads)+' パス記録（静的解析含む）'}/>
   <Stat label="同一検証コマンドの再実行" value={ratio(verifyRepeat,verifyTotal)} desc={n(verifyRepeat)+' / '+n(verifyTotal)+' 構造化コマンド記録'}/>
   <Stat label="失敗→変更→再検証" value={n(d.failedEditReruns)} desc="構造化記録で同じコマンドを再実行した候補"/>
 </div>
 <details className="panel"><summary>補足データ：参照・変更対象、操作遷移、検証・重複</summary><div className="diagnostic-sections">
 <Section title="期間内の作業根拠・集計" desc="この詳細表は選択期間の操作記録に基づきます。上部のグラフは全観測範囲の分類なので、期間をまたぐセッションでは異なることがあります。変更先・操作種別からセッションを重複なしで分類。実装とテストを同時変更した場合は実装変更に分類し、他の複数領域は複合変更として扱います。真の目的・完了品質ではありません。">
   {d.workGroups.length?<Table heads={['作業分類','セッション数','総トークン（記録分）','中央値','トークン記録数']}>{d.workGroups.map(r=><tr key={r.type}><td>{WORK_NAMES[r.type]}</td><td>{n(r.count)}</td><td>{n(r.total)}</td><td>{n(r.median)}</td><td>{n(r.tokenN)}</td></tr>)}</Table>:empty}
   <p className="muted">使用量は選択期間内のセッション全体の記録であり、個々の作業に帰属する消費量ではありません。同一分類でも難易度は異なります。</p>
 </Section>
<Section title="参照・変更対象の内訳" desc="識別できたファイルパスを種類別に分類。1ログ行・操作・パスにつき1件。同一セッションで別の行に再出現したものを反復として計測します。">
   <p className="muted">構造化 {n(d.fileSources.observed)} 件 / 旧ログ・静的 {n(d.fileSources.static)} 件 / セッション時の作業ディレクトリ外 {n(d.outside)} 件（別リポジトリとは限りません）</p>
   {d.fileTypes.length?<Table heads={['対象の種別','読込記録','読込パス数','再読込率','変更記録','変更パス数','再変更率']}>{d.fileTypes.map(r=><tr key={r.category}><td>{FILE_NAMES[r.category]}</td><td>{n(r.read)}</td><td>{n(r.readUnique)}</td><td>{ratio(r.readRepeat,r.read)}</td><td>{n(r.edit)}</td><td>{n(r.editUnique)}</td><td>{ratio(r.editRepeat,r.edit)}</td></tr>)}</Table>:empty}
   <p>AGENTS.md・スキル・設計資料への読込集中や、ソースコード・テストなどの反復変更を確認できます。ファイル内容や実際の読込量は測定していません。</p>
 </Section>
 <div className="work-two">
 <Section title="作業の進み方" desc="セッション内のログ行順。連続する同種の操作をまとめ、順序が確定しない複合操作は独立した種別にします。">
   <Table heads={['連続した操作パターン','セッション数']}>{d.phasePatterns.map(p=><tr key={p.key}><td>{p.phases.map(x=>PHASE_NAMES[x]).join(' → ')}</td><td>{n(p.count)}</td></tr>)}</Table>
   {d.transitions.length?<Table heads={['操作の遷移（上位10件）','回数']}>{d.transitions.slice(0,10).map(([k,v])=><tr key={k}><td>{k.split('|').map(x=>PHASE_NAMES[x]??x).join(' → ')}</td><td>{n(v)}</td></tr>)}</Table>:empty}
 </Section>
 <Section title="指示から推定した作業目的" desc="明示的な人間の指示だけを固定語句ルールで分類。注入情報・子への転送は除外。複数の候補を持つため件数は合算できません。">
   <p>語句が一致した指示：{n(d.inputMatched)} / {n(d.inputRecords)} 件（{ratio(d.inputMatched,d.inputRecords)}）</p>
   {d.intentCounts.length?<Table heads={['目的候補','指示記録数']}>{d.intentCounts.map(([k,v])=><tr key={k}><td>{INTENT_NAMES[k]??k}</td><td>{n(v)}</td></tr>)}</Table>:empty}
   <p className="muted">語句の一致率は正確性ではありません。否定表現や文脈、暗黙の依頼は誤分類や未分類になり得ます。</p>
 </Section>
 </div>
 <Section title="検証の繰り返し" desc="同一セッション・同一作業ディレクトリ・同一コマンドのハッシュを比較。違う書き方の同じテストや、複合コマンドの実行分岐までは識別しません。">
   {d.verifyGroups.length?<Table heads={['記録種別','検証種別','コマンド数','再実行','終了コード0','失敗','結果不明','失敗→変更→再実行']}>{d.verifyGroups.map(r=><tr key={r.source+r.family}><td>{sourceLabel(r.source)}</td><td>{VERIFY_NAMES[r.family]??r.family}</td><td>{n(r.runs)}</td><td>{n(r.repeats)}</td><td>{r.source==='static'?'—':n(r.exitZero)}</td><td>{r.source==='static'?'—':n(r.failed)}</td><td>{n(r.unknown)}</td><td>{r.source==='static'?'—':n(r.failedEditReruns)}</td></tr>)}</Table>:empty}
   <p className="muted">繰り返し自体は正常な検証工程の可能性があります。失敗→変更→再実行も手戻りの候補であり、失敗原因が修正されたことは保証しません。</p>
 </Section>
 <Section title="エージェント間の参照重複" desc="親IDが確認でき、選択範囲内に読込パスのある親子・兄弟のみ比較。共有された文脈そのものは計測していません。">
   <Table heads={['関係','比較対象','共通・再出現数','分母','割合']}>
    <tr><td>親子（子が親と共有したパス）</td><td>{n(d.parentPairs.length)} 組</td><td>{n(pCommon)}</td><td>{n(pTotal)}</td><td>{ratio(pCommon,pTotal)}</td></tr>
    <tr><td>兄弟（同一親の子同士の再出現）</td><td>{n(d.siblingGroups.length)} グループ</td><td>{n(sCommon)}</td><td>{n(sTotal)}</td><td>{ratio(sCommon,sTotal)}</td></tr>
   </Table>
 </Section>
 </div></details>
 </>;
}
