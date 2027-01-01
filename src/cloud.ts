export interface CloudList {id:string;title:string;cover:string;count:number;owned:boolean}
export interface Details extends CloudList {ids:string[];first?:Song[]}
export interface Account {
  id:string
  name:string
  avatar:string
  vip?:{label:string;until:number}
  favorites:Details|null
  lists:CloudList[]
}
export interface Song {id:string;title:string;cover:string;artist:string;album:string;duration:number;artwork?:string;fee?:number;unavailable?:boolean}
export interface CloudAPI {
  discover:(kind:string,key:string)=>Promise<{songs?:Song[],cards?:{id:string,title:string,artist:string,cover:string}[]}>
  account:(force?:boolean)=>Promise<Account|null>
  detail:(id:string,force?:boolean)=>Promise<Details>
  songs:(ids:string[])=>Promise<Song[]>
  like:(uid:string,id:string,wanted:boolean)=>Promise<Account>
  login:()=>Promise<void>
  logout:()=>Promise<void>
  lyrics:(id:string)=>Promise<{original:string;words?:string;translation:string;instrumental:boolean}>
  similar:(id:string)=>Promise<Song[]>
  listen:(id:string,volume:number,token:number,effect:import("./effects").SoundChoice)=>Promise<void>
  effect:(token:number,value:import("./effects").SoundChoice)=>Promise<void>
  player:(token:number,action:'play'|'pause'|'seek'|'volume',value?:number)=>Promise<void>
  onPlayback:(cb:(state:{token:number;time:number;duration:number;playing:boolean;effectBlocked?:boolean;ended?:boolean;error?:string})=>void)=>void
  stop:()=>void
  onClose:(cb:()=>void)=>void
}
