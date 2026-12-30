import initSqlJs from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm.wasm?url';
import type {Activity,Agent} from './activity';
import type {Action} from './behavior-analysis';
import type {PromptFeature} from './similarity';
import type {WorkFile} from './work-analysis';

export type Usage={session_id:string;event_no:number;timestamp:string;input_tokens:number|null;cached_input_tokens:number|null;cache_write_input_tokens?:number|null;output_tokens:number|null;reasoning_output_tokens:number|null;total_tokens:number|null;source:string;mismatch:number};
export type UsageActivityLink={session_id:string;event_no:number;line_no:number;method:'codex_window'|'assistant_response'};

export async function loadSnapshot(){
 const SQL=await initSqlJs({locateFile:()=>wasm});
 const bytes=await fetch('./analytics.sqlite3',{cache:'no-store'}).then(response=>{
  if(!response.ok)throw Error('DBが見つかりません。make collect を実行してください。');
  return response.arrayBuffer();
 });
 const db=new SQL.Database(new Uint8Array(bytes));
 try{
  const read=(sql:string)=>{
   const [result]=db.exec(sql);
   return result?result.values.map(row=>Object.fromEntries(result.columns.map((column,index)=>[column,row[index]]))):[];
  };
  const names=new Set(read('SELECT name FROM sqlite_master').map(row=>row.name));
  return {
   tokens:read('SELECT * FROM analysis_events ORDER BY timestamp') as Usage[],
   activityLinksReady:names.has('usage_activity_links'),
   usageLinks:names.has('usage_activity_links')?read('SELECT * FROM usage_activity_links') as UsageActivityLink[]:[],
   activity:read('SELECT a.*,s.cwd FROM activity a JOIN sessions s USING(session_id) ORDER BY timestamp,line_no') as Activity[],
   agents:read('SELECT * FROM agent_meta') as Agent[],
   cwds:Object.fromEntries(read('SELECT session_id,cwd FROM sessions').map(row=>[String(row.session_id),String(row.cwd)])),
   sources:names.has('session_sources')?Object.fromEntries(read('SELECT session_id,agent FROM session_sources').map(row=>[String(row.session_id),String(row.agent)])):{},
   actions:names.has('behavior')?read('SELECT * FROM analysis_behavior ORDER BY timestamp,line_no') as Action[]:[],
   behaviorIds:names.has('behavior')?read('SELECT session_id FROM behavior_meta').map(row=>String(row.session_id)):[],
   processIds:names.has('behavior_meta')?read('SELECT session_id FROM behavior_meta WHERE version>=12').map(row=>String(row.session_id)):[],
   workReady:names.has('analysis_work_files'),
   files:names.has('analysis_work_files')?read('SELECT * FROM analysis_work_files ORDER BY timestamp,line_no') as WorkFile[]:[],
   similarityReady:names.has('prompt_features'),
   prompts:names.has('prompt_features')?read('SELECT * FROM prompt_features') as PromptFeature[]:[],
   quality:names.has('quality_checks')?read('SELECT * FROM quality_checks'):[],
   inventory:names.has('classification_inventory')?Object.fromEntries(read('SELECT * FROM classification_inventory').map(row=>[String(row.name),Number(row.count)])):{},
  };
 }finally{db.close()}
}
export type Snapshot=Awaited<ReturnType<typeof loadSnapshot>>;
export const emptySnapshot:Snapshot={tokens:[],activityLinksReady:false,usageLinks:[],activity:[],agents:[],cwds:{},sources:{},actions:[],behaviorIds:[],processIds:[],workReady:false,files:[],similarityReady:false,prompts:[],quality:[],inventory:{}};
