import {agentKind} from '../src/agent-kind';
import {group} from '../src/analysis-data';
import {identified,type ActivitySession} from '../src/activity-cost';
import type {Snapshot,Usage} from '../src/snapshot';

const starts=new Set(['task_started','turn_started']);
const completed=new Set(['task_complete','turn_complete']);
const terminal=new Set([...completed,'turn_aborted']);

export type Task={
 taskId:string;start:number;line:number;end?:number;lastLine?:number;complete:boolean;overlap?:boolean;
};

export function indexTasks(snapshot:Snapshot){
 const main=new Set(snapshot.agents.filter(agent=>agentKind(agent)==='メインセッション').map(agent=>agent.session_id));
 const tasks=new Map<string,Task[]>();
 for(const [id,rows] of group(snapshot.activity,row=>row.session_id)){
  if(!main.has(id)||(snapshot.sources[id]??'codex')!=='codex')continue;
  const byId=new Map<string,Task>();
  const inOrder=[...rows].sort((a,b)=>a.line_no-b.line_no);
  for(const row of inOrder){
   if(!row.call_id)continue;
   const existing=byId.get(row.call_id);
   const time=Date.parse(row.timestamp);
   if(starts.has(row.kind)&&!existing)byId.set(row.call_id,{taskId:row.call_id,start:time,line:row.line_no,complete:false});
   if(terminal.has(row.kind)&&existing&&existing.lastLine===undefined&&time>=existing.start){
    existing.end=time;
    existing.lastLine=row.line_no;
    existing.complete=completed.has(row.kind);
   }
  }
  const ordered=[...byId.values()];
  // A missing end or overlapping bounds cannot establish a unique usage cohort.
   let furthestEnd:Task|undefined;
  for(const task of ordered){
   if(furthestEnd&&furthestEnd.lastLine!>=task.line)furthestEnd.overlap=task.overlap=true;
   if(task.lastLine!==undefined&&(!furthestEnd||task.lastLine>furthestEnd.lastLine!))furthestEnd=task;
  }
  for(let i=1;i<ordered.length;i++){
   const previous=ordered[i-1],next=ordered[i];
   if(previous.lastLine===undefined||previous.lastLine>=next.line)previous.lastLine=next.line-1;
  }
  if(ordered.length)tasks.set(id,ordered);
 }
 return tasks;
}

export function taskSummary(tasks:ReturnType<typeof indexTasks>,members:Iterable<string>,tokens:Usage[],
 window:{start:number;end:number},observed:ReadonlySet<string>,process?:ReadonlyMap<string,ActivitySession>){
 const bySession=group(tokens,row=>row.session_id);
 let count=0,completed=0,eligible=0,total=0,covered=0,sessions=0;
 const phases=new Map<string,number>();
 for(const id of members){
  const sessionTasks=tasks.get(id);
  if(!sessionTasks)continue;
  covered++;
  if(observed.has(id))sessions++;
  const usage=(bySession.get(id)??[]).slice().sort((a,b)=>a.event_no-b.event_no);
  const cues=process?.get(id)?.markers??[];
  let u=0,c=0;
  for(const task of sessionTasks){
   if(task.start<window.start||task.start>=window.end)continue;
   count++;
   const fullyObserved=task.complete&&task.end!<window.end;
   if(fullyObserved)completed++;
   const endLine=task.lastLine??Infinity;
   while(u<usage.length&&usage[u].event_no<task.line)u++;
   let known=0,records=0,sum=0;
   while(u<usage.length&&usage[u].event_no<=endLine){
    const value=usage[u++].total_tokens;
    records++;
    if(value!=null){known++;sum+=value}
   }
   if(fullyObserved&&!task.overlap&&known&&known===records){eligible++;total+=sum}
   if(!process)continue;
   while(c<cues.length&&cues[c].line<task.line)c++;
   const tags=new Set<string>();
   while(c<cues.length&&cues[c].line<=endLine){
    const cue=cues[c++];
    if(identified(cue.phase)&&Date.parse(cue.timestamp)>=window.start&&Date.parse(cue.timestamp)<window.end)tags.add(cue.phase);
   }
   if(!tags.size)tags.add('unknown');
   for(const phase of tags)phases.set(phase,(phases.get(phase)??0)+1);
  }
 }
 return {count,completed,eligible,covered,sessions,averagePerSession:sessions?count/sessions:null,average:eligible?total/eligible:null,
  phases:[...phases].map(([phase,tasks])=>({phase,tasks,share:tasks/count}))
   .sort((a,b)=>b.tasks-a.tasks||a.phase.localeCompare(b.phase))};
}
