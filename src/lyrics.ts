export type Line={at:number;text:string;translation?:string}
function parse(raw:string) {
  const offset=Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1]??0)/1000
  const rows:Line[]=[]
  for(const row of raw.split(/\r?\n/)){
    const tag=/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
    const text=row.replace(tag,'').trim()
    if(!text) continue
    for(const m of row.matchAll(tag)){
      const at=Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||0))-offset
      rows.push({at:Math.max(0,at),text})
    }
  }
  return rows.sort((a,b)=>a.at-b.at)
}
export function parseLyrics(original:string,translation=''){
  const translated=new Map(parse(translation).map(l=>[Math.round(l.at*1000),l.text]))
  const lines:Line[]=[]
  for(const line of parse(original)){
    const last=lines.at(-1)
    if(last?.at===line.at){
      if(last.text!==line.text)last.text+=' · '+line.text
      continue
    }
    const tr=translated.get(Math.round(line.at*1000))
    if(tr && tr!==line.text)line.translation=tr
    lines.push(line)
  }
  return lines
}
export function lineAt(rows:Line[],time:number){
  let left=0,right=rows.length
  while(left<right){
    const mid=(left+right)>>1
    if(rows[mid].at<=time)left=mid+1
    else right=mid
  }
  return left-1
}
