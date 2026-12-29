import React,{useEffect,useState} from 'react';
import {InputAdornment,TextField} from '@mui/material';
// Keep the draft editable (including empty text); commit only valid finite values.
export function PercentField({label,value,onChange,max=100,disabled=false,helperText}:{label:string;value:number;onChange:(v:number)=>void;max?:number;disabled?:boolean;helperText?:string}){
 const [draft,setDraft]=useState(String(value));
 useEffect(()=>setDraft(String(value)),[value]);
 const parsed=draft.trim()===''?NaN:Number(draft);
 const valid=Number.isFinite(parsed)&&parsed>=0&&parsed<=max;
 function finish(){if(valid)onChange(parsed);else setDraft(String(value))}
 return <TextField fullWidth size="small" type="number" label={label} value={draft} disabled={disabled} error={!valid&&!disabled}
  helperText={!valid&&!disabled?`0〜${max} の数値を入力してください`:helperText}
  onChange={e=>{const s=e.target.value;setDraft(s);const v=Number(s);if(s.trim()!==''&&Number.isFinite(v)&&v>=0&&v<=max)onChange(v)}}
  onBlur={finish} onKeyDown={e=>{if(e.key==='Enter'){finish();e.preventDefault()}}}
  slotProps={{inputLabel:{shrink:true},htmlInput:{min:0,max,step:'any',inputMode:'decimal'},input:{endAdornment:<InputAdornment position="end">%</InputAdornment>}}}/>;
}
