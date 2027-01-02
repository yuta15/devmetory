import React from 'react';
import {Autocomplete,Button,TextField,createFilterOptions} from '@mui/material';
import type {SnapshotIndex} from './analysis-data';
import type {Metrics} from './analysis-api';
import {agentKind} from './activity';
import {FILE_NAMES} from './work-analysis';

const filterPaths=createFilterOptions<string>({limit:100});
const fmt=(value:number)=>value.toLocaleString('ja-JP');
type Props={
 files:Metrics['files'];index:SnapshotIndex;sources:Record<string,string>;path:string;onPath:(path:string)=>void;
 onSession:(path:string,session:string,line:number)=>void;
};
export function FileReferences({files,index,sources,path,onPath,onSession}:Props){
 const paths=files.map(row=>row.path);
 const selected=files.find(row=>row.path===path);
 return <section className="panel">
  <h3>ファイル参照</h3>
  <p className="muted">同一セッション・ログ行・読込操作・パスごとに1件。構造化記録と静的識別を含みます。重複は期間内の同じセッション・パスの2件目以降です。</p>
  {paths.length?<>
   <div className="analysis-links"><Autocomplete options={paths} value={selected?.path??null} size="small" filterOptions={filterPaths}
    onChange={(_,next)=>onPath(next??'')} renderInput={props=><TextField {...props} label="参照パスを調べる"/>}/></div>
   {selected?<div className="work-table-scroll"><table className="work-table activity-table">
    <thead><tr><th>参照したセッション</th><th>エージェント</th><th>読込記録</th><th>構造化 / 静的</th></tr></thead>
    <tbody>{selected.sessions.map(({id,count,observed,line})=>{
     const agent=index.agents.get(id);
     return <tr key={id}><td><Button size="small" onClick={()=>onSession(selected.path,id,line)}>{id}</Button></td>
      <td>{sources[id]??'codex'} · {agent?.role??agentKind(agent)}</td><td>{fmt(count)}</td><td>{fmt(observed)} / {fmt(count-observed)}</td></tr>;
    })}</tbody>
   </table></div>:<div className="work-table-scroll"><table className="work-table">
    <thead><tr><th>参照パス（上位30件）</th><th>種類</th><th>読込記録</th><th>重複読込</th></tr></thead>
    <tbody>{files.slice(0,30).map(row=><tr key={row.path}>
     <td><Button size="small" onClick={()=>onPath(row.path)}>{row.path}</Button></td>
     <td>{FILE_NAMES[row.category]??'不明'}</td><td>{fmt(row.count)}</td><td>{fmt(row.repeated)}</td>
    </tr>)}</tbody>
   </table></div>}
  </>:<p>選択期間に識別できた参照パスがありません。</p>}
 </section>;
}
