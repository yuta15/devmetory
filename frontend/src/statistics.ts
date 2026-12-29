export function median(a:number[]){return quantile(a,.5)}
export function quantile(a:number[],p:number){if(!a.length)return null;const b=[...a].sort((x,y)=>x-y),i=(b.length-1)*p,l=Math.floor(i);return b[l]+(b[Math.ceil(i)]-b[l])*(i-l)}
export function pearson(x:number[],y:number[]){if(x.length<3||x.length!==y.length)return null;const mx=x.reduce((a,b)=>a+b,0)/x.length,my=y.reduce((a,b)=>a+b,0)/y.length;let c=0,u=0,v=0;for(let i=0;i<x.length;i++){const a=x[i]-mx,b=y[i]-my;c+=a*b;u+=a*a;v+=b*b}return u&&v?c/Math.sqrt(u*v):null}
function ranks(x:number[]){const s=x.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v),r=x.map(()=>0);for(let i=0;i<s.length;){let j=i+1;while(j<s.length&&s[j].v===s[i].v)j++;for(let k=i;k<j;k++)r[s[k].i]=(i+j+1)/2;i=j}return r}
export const spearman=(x:number[],y:number[])=>pearson(ranks(x),ranks(y));
