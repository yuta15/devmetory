import initSqlJs, {type Database,type SqlValue} from 'sql.js';
import {readFile} from 'node:fs/promises';
import type {Snapshot,Usage,UsageActivityLink} from '../src/snapshot';
import type {Activity,Agent} from '../src/activity';
import type {Action} from '../src/behavior-analysis';
import type {PromptFeature} from '../src/similarity';
import type {WorkFile} from '../src/work-analysis';

const sqlite=initSqlJs();

export type LogSource={path:string;size:number;mtime:string;agent:string;id:string};

export async function readSnapshot(path:string){
 const [SQL,bytes]=await Promise.all([sqlite,readFile(path)]);
 const db=new SQL.Database(bytes);
 try{
  const snapshot=normalizedRows(db);
  const sources=new Map<string,LogSource>();
  const result=db.exec('SELECT session_id,path,size,CAST(mtime_ns AS TEXT) FROM sessions')[0];
  for(const [id,path,size,mtime] of result?.values??[]){
   if(typeof id==='string'&&typeof path==='string'&&typeof size==='number'&&typeof mtime==='string'){
    sources.set(id,{path,size,mtime,agent:snapshot.sources[id]??'codex',id});
   }
  }
  return {snapshot,sources};
 }finally{db.close()}
}

function normalizedRows(db:Database):Snapshot{
  const read=(sql:string)=>{
   const [result]=db.exec(sql);
   if(!result)return [];
   const {columns,values}=result;
   return values.map(row=>{
    const record:Record<string,SqlValue>={};
    for(let i=0;i<columns.length;i++)record[columns[i]]=row[i];
    return record;
   });
  };
  const names=new Set(read('SELECT name FROM sqlite_master').map(row=>row.name));
  const columns=new Set(read('PRAGMA table_info(analysis_events)').map(row=>row.name));
  const cacheWrite=columns.has('cache_write_input_tokens')?'cache_write_input_tokens':'NULL AS cache_write_input_tokens';
  return {
   tokens:read(`SELECT session_id,event_no,timestamp,input_tokens,cached_input_tokens,${cacheWrite},output_tokens,reasoning_output_tokens,total_tokens,source,mismatch FROM analysis_events ORDER BY timestamp`) as Usage[],
   activityLinksReady:names.has('usage_activity_links'),
   usageLinks:names.has('usage_activity_links')?read('SELECT * FROM usage_activity_links') as UsageActivityLink[]:[],
   activity:read('SELECT a.*,s.cwd FROM activity a JOIN sessions s USING(session_id) ORDER BY timestamp,line_no') as Activity[],
   agents:read('SELECT * FROM agent_meta') as Agent[],
   cwds:Object.fromEntries(read('SELECT session_id,cwd FROM sessions').map(row=>[String(row.session_id),String(row.cwd)])),
   sources:names.has('session_sources')?Object.fromEntries(read('SELECT session_id,agent FROM session_sources').map(row=>[String(row.session_id),String(row.agent)])):{},
   actions:names.has('behavior')?read('SELECT * FROM analysis_behavior ORDER BY timestamp,line_no') as Action[]:[],
   behaviorIds:names.has('behavior')?read('SELECT session_id FROM behavior_meta').map(row=>String(row.session_id)):[],
   processIds:names.has('behavior_meta')?read('SELECT session_id FROM behavior_meta WHERE version>=12').map(row=>String(row.session_id)):[],
   structuredIds:names.has('structured_events')?read('SELECT DISTINCT session_id FROM structured_events').map(row=>String(row.session_id)):[],
   workReady:names.has('analysis_work_files'),
   files:names.has('analysis_work_files')?read('SELECT * FROM analysis_work_files ORDER BY timestamp,line_no') as WorkFile[]:[],
   similarityReady:names.has('prompt_features'),
   prompts:names.has('prompt_features')?read('SELECT * FROM prompt_features') as PromptFeature[]:[],
   quality:names.has('quality_checks')?read('SELECT * FROM quality_checks') as Snapshot['quality']:[],
   inventory:names.has('classification_inventory')?Object.fromEntries(read('SELECT * FROM classification_inventory').map(row=>[String(row.name),Number(row.count)])):{},
  };
}
