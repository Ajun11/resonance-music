import {ref} from 'vue'
import {presets,curves} from './effects'
const numberIn=(x:unknown,min:number,max:number)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max
const bool=(x:unknown)=>typeof x==='boolean'
const rules:Record<string,(v:any)=>boolean>={
  dark:bool,motion:bool,volume:v=>numberIn(v,0,1),
  'playback-mode':v=>['ordered','loop','once','one','heart','random'].includes(v),
  'sound-preset':v=>Object.hasOwn(presets,v),
  mix:v=>v&&Array.isArray(v.bands)&&v.bands.length===10&&v.bands.every((n:unknown)=>numberIn(n,-12,12))&&bool(v.normalize)&&numberIn(v.balance,-1,1),
  opacity:v=>numberIn(v,.25,1),style:v=>['art','clock','vinyl','pure'].includes(v),
  autoUpdate:bool,preload:bool
}
export const initialMix=()=>({bands:[...curves['平直']],normalize:false,balance:0})
export function backup(){
  const values:Record<string,unknown>={}
  for(const k in rules){
    const v=JSON.parse(localStorage.getItem(k)??'null')
    if(rules[k](v))values[k]=v
  }
  return JSON.stringify({app:'resonance',format:1,values},null,2)
}
export function validate(text:string){
  const data=JSON.parse(text)
  if(data.app!=='resonance'||data.format!==1||!data.values||!Object.keys(data.values).length)throw Error()
  for(const [k,v] of Object.entries(data.values)){
    if(!Object.hasOwn(rules,k)||!rules[k](v))throw Error()
  }
  return data.values
}
type Stats={seconds:number,plays:number,artists:Record<string,number>,days:Record<string,number>}
function read(){try{return JSON.parse(localStorage.getItem('monthly')||'{}')}catch{return {}}}
export const months=ref<Record<string,Stats>>(read())
export function monthKey(date=new Date()){
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')
}
export function addTime(artist:string,seconds:number,play:boolean){
  const d=new Date(), k=monthKey(d)
  months.value[k]??={seconds:0,plays:0,artists:{},days:{}}
  const m=months.value[k]
  m.seconds+=seconds
  if(play)m.plays++
  const id=':'+artist
  m.artists[id]=(m.artists[id]||0)+seconds
  m.days[d.getDate()]=(m.days[d.getDate()]||0)+seconds
  for(const key of Object.keys(months.value).sort().slice(0,-12))delete months.value[key]
}
export function flushStats(){
  try{localStorage.setItem('monthly',JSON.stringify(months.value))}catch{}
}
window.addEventListener('pagehide',flushStats)
