export type SourceTurn={id:string;role:string;text:string}
export type Checkpoint={run:string;at:number;summary:string;reason:string;items:SourceTurn[]}
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
export function compareContext(turns:SourceTurn[],summary:string){
 const items=new Map<string,SourceTurn>();
 for(const m of turns){
 for(const line of m.text.split(/(?<=[.!?])\s+|\n/)){
 const text=line.trim().slice(0,400);
 if(text.length<5)continue;
 const restriction=/\b(don['’]t|never|unchanged|only|must|leave|skip|avoid|instead|without|do not|before|wait|keep|require|preserve|use|always|stop|no longer)\b/i.test(text);
 const failed=/\b(failed|failure|didn['’]t work|timed out|rejected)\b/i.test(text);
 if(!(m.role==='user'&&restriction||failed))continue;
 const key=normalize(text);
 items.set(key,{...m,text});
 }
 }
 return [...items.entries()].filter(([k])=>k&&!normalize(summary).includes(k)).map(([,v])=>v).slice(-12)
}
