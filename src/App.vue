<script setup lang="ts">
import Controls from './Controls.vue'
import VirtualRows from './VirtualRows.vue'
import {initialMix,addTime,flushStats} from './session'
import {parseLyrics,timedLyrics,lineAt,type Line} from './lyrics'
import {presets,soundStage,type Preset,type SoundChoice} from './effects'
import {version} from '../package.json'
import NowPlaying from './NowPlaying.vue'
import {computed, ref, watch, onMounted, nextTick} from 'vue'
import {Headphones,Settings,Radio,PanelTop,MicVocal,Fullscreen,SlidersVertical,AudioLines, House, Heart, History, FolderOpen, Cloud, Music2, ListMusic, Search,
  Moon, Sun, ChevronLeft, ChevronRight, ChevronDown, Play, Pause, SkipBack, SkipForward,
  X, Minus, Square, Repeat, Repeat1, ListOrdered, CircleStop, HeartPulse, Shuffle, Volume2, VolumeX, Maximize2, Minimize2, ListEnd,
  Plus, Check, Trash2, LoaderCircle, ArrowLeft, LockKeyhole, Import, Settings2, RefreshCw, ImagePlus} from 'lucide-vue-next'
import type {Account, Details, Song, CloudAPI} from './cloud'
import {type Track, demos, tones, art, clock, restore, addFile, erase} from './library'

type Online={id:string,image:string,title?:string,description?:string}
type CacheSettings={days:number, since:number, last:number, bytes:number}
type Playlist={name:string, ids:string[], cloudId?:string}
declare global {
  interface Window {
    desktop?: {
      control:(action:string)=>void
      cache:(action?:number|'clear')=>Promise<CacheSettings>
      cover:(text:string)=>Promise<Online|{error:string}>
      tool:(action:string,value?:unknown)=>Promise<any>
      state:(data:unknown)=>void
      onSystem:(fn:(action:string,value:any)=>void)=>void
      cloud: CloudAPI
    }
  }
}

const preferences=new Map<string,(v:unknown)=>void>()
const shell = window.desktop
const api=shell?.cloud
const cloud=ref<'closed'|'loading'|'ready'>('closed')
const user=ref<Account|null>(null)
const accountBusy=ref(false)
const accountError=ref('')
const accountSections=computed(()=>[
  {title:'我创建的',items:user.value?.lists.filter(p=>p.owned)??[]},
  {title:'我收藏的',items:user.value?.lists.filter(p=>!p.owned)??[]}
])
let lastSync=0
async function refreshLibrary(){
  if(accountBusy.value) return
  const target=page.value
  const updateRows=remotePage.value && !favoritePage.value && !listBusy.value
  await Promise.all([reloadAccount(true),updateRows ? showDetails(true) : undefined])
  if(page.value!==target)return
  message(accountError.value || (updateRows && listError.value) || (user.value?'已同步 '+user.value.lists.length+' 个网易云歌单':'请重新登录网易云'))
}
window.addEventListener('focus',()=>{
  if(user.value && !saving.value && !accountBusy.value && cloud.value==='closed' && Date.now()-lastSync>300000) reloadAccount()
})
const likedIds=computed(()=>new Set(user.value?.favorites?.ids))
const saving=ref('')
const listening=ref<Song>()
const onlineQueue=ref<Song[]>([])
let revision=0
let loginAttempt=0
function human(err:unknown) {return err instanceof Error?err.message:'连接失败，请重试'}
async function reloadAccount(force=false) {
  if(!api) return
  const seq=++revision
  accountBusy.value=true
  accountError.value=''
  try {
    const result=await api.account(force)
    if(seq===revision){
      const owner=localStorage.getItem('history-owner')
      if(owner && owner!==result?.id)cloudHistory.value=[]
      if(result?.id)localStorage.setItem('history-owner',result.id)
      user.value=result; lastSync=Date.now()
    }
  } catch(e) {
    if(seq===revision) {
      accountError.value=human(e)
      if(accountError.value.includes('请登录')) user.value=null
    }
  } finally {if(seq===revision) accountBusy.value=false}
}
async function logIn(){
  if(!api || cloud.value!=='closed' || accountBusy.value) return
  const seq=++loginAttempt
  audio.pause()
  stopOnline()
  cloud.value='loading'
  try {await api.login(); if(seq===loginAttempt) cloud.value='ready'}
  catch(e){ if(seq===loginAttempt){cloud.value='closed'; message(human(e))} }
}
function finishLogin(){
  loginAttempt++
  cloud.value='closed'
  api?.stop()
  reloadAccount()
}
api?.onClose(()=>{
  if(cloud.value!=='closed') finishLogin()
  else if(listening.value) playerFailed('官网播放器已关闭，请重试')
})
async function signOut(){
  ++revision
  stopOnline()
  await api?.logout()
  cloudHistory.value=[]
  localStorage.removeItem('resume')
  localStorage.removeItem('history-owner')
  found.value=[];cards.value=[]
  user.value=null
  accountBusy.value=false
  accountError.value=''
  modal.value=''
  go('home')
  visits.value=['home']
  cursor.value=0
}
async function changeLike(song:Song){
  if(!api || saving.value || accountBusy.value) return
  const account=user.value
  if(!account) return logIn()
  if(!account.favorites) { message('暂时无法读取网易云喜欢列表，请刷新账号');return }
  const want=!likedIds.value.has(song.id)
  saving.value=song.id
  try {
    const updated=await api.like(account.id,song.id,want)
    if(user.value?.id===updated.id){
      ++revision
      accountBusy.value=false
      user.value=updated
      message(want?'已加入网易云「我喜欢的音乐」':'已从网易云「我喜欢的音乐」移除')
    }
  }catch(e){message(human(e));reloadAccount()}
  finally{saving.value=''}
}
let transportToken=0
let nextFavorite=false
const remoteTime=ref(0)
const remoteDuration=ref(0)
const remoteStatus=ref<'loading'|'playing'|'paused'|'stopped'|'error'>('stopped')
const remoteError=ref('')
const modes=[
  {id:'ordered',label:'顺序播放',icon:ListOrdered},
  {id:'random',label:'随机播放',icon:Shuffle},
  {id:'heart',label:'心动模式',icon:HeartPulse},
  {id:'once',label:'单曲播放',icon:CircleStop},
  {id:'one',label:'单曲循环',icon:Repeat1},
  {id:'loop',label:'列表循环',icon:Repeat}
]
const mode=saved('playback-mode','ordered')
const activeMode=computed(()=>modes.find(m=>m.id===mode.value)??modes[0])
const modeMenu=ref(false)
const remoteIds=ref<string[]>([])
const songHistory:Song[]=[]
function chooseMode(id:string){
  mode.value=id
  modeMenu.value=false
  nextFavorite=false
  message(id==='heart' ? (listening.value?'交替播放相似歌曲与云端喜欢的歌曲':'优先随机播放本地收藏') : activeMode.value.label)
}
function stopOnline(){
  ++transportToken
  if(listening.value) api?.stop()
  listening.value=undefined
  onlineQueue.value=[]
  remoteIds.value=[]
  songHistory.length=0
  remoteStatus.value='stopped'
  remoteError.value=''
}
function playerFailed(reason:string){
  remoteStatus.value='error'
  remoteError.value=reason
  message(reason)
}
async function listen(song:Song,list?:Song[],back=false){
  if(!api) return
  if(list || song.id!==listening.value?.id)pendingSeek=0
  const seq=++transportToken
  audio.pause()
  drawer.value=modeMenu.value=false
  if(list){
    onlineQueue.value=[...list]
    remoteIds.value=!listQuery.value.trim() && details.value ? [...details.value.ids] : list.map(s=>s.id)
    songHistory.length=0
    nextFavorite=false
  } else if(!back && listening.value && listening.value.id!==song.id){
    songHistory.push(listening.value)
    if(songHistory.length>100)songHistory.shift()
  }
  effectBlocked.value=false
  listening.value=song
  remoteStatus.value='loading'
  remoteTime.value=0
  remoteDuration.value=song.duration
  remoteError.value=''
  if(song.unavailable){api.stop();playerFailed('网易云标记此版本暂不可用，请尝试其他版本');return}
  try {await api.listen(song.id,adjusted.value,seq,sound.value)}
  catch(e){if(seq===transportToken) playerFailed(human(e))}
}
function randomOther<T>(list:T[],exclude:T){
  const options=list.filter(item=>item!==exclude)
  return options.length?options[Math.floor(Math.random()*options.length)]:list[0]
}
async function skipCloud(delta:number,ended=false){
  const selected=listening.value
  if(!selected||!api)return
  const seq=transportToken
  const ids=remoteIds.value
  const i=ids.indexOf(selected.id)
  const kind=mode.value
  if(ended) {
    remoteStatus.value='stopped'
    remoteTime.value=0
    if(kind==='ordered' && page.value==='fm' && !searching.value && i===ids.length-1 && found.value.some(t=>t.id===selected.id)){
      await discover('fm')
      if(seq===transportToken && found.value.length)await listen(found.value[0],found.value)
      return
    }
    if(kind==='once'||(kind==='ordered' && i===ids.length-1))return
    if(kind==='one')return listen(selected)
  }
  if(delta<0 && songHistory.length && (kind==='heart'||kind==='random'))return listen(songHistory.pop()!,undefined,true)
  try{
    let id=ids[(Math.max(0,i)+delta+ids.length)%ids.length]
    let song:Song|undefined
    if(kind==='heart'){
      const favorites=user.value?.favorites?.ids || []
      if(!nextFavorite || !favorites.length){
        const similar=await api.similar(selected.id).catch(()=>[])
        if(seq!==transportToken)return
        song=randomOther(similar.filter(t=>t.id!==selected.id && !t.unavailable),selected)
        nextFavorite=true
      } else nextFavorite=false
      if(!song) id=randomOther(favorites.length ? favorites:ids,selected.id)
    }
    if(kind==='random')id=randomOther(ids,selected.id)
    if(!song) song=onlineQueue.value.find(t=>t.id===id)??(await api.songs([id]))[0]
    if(seq!==transportToken)return
    if(!song){message('未能读取下一首曲目信息');return}
    if(!onlineQueue.value.some(t=>t.id===song.id)) onlineQueue.value.push(song)
    return listen(song)
  }catch(e){if(seq===transportToken)message(human(e))}
}
api?.onPlayback(state=>{
  if(state.token!==transportToken||!listening.value)return
  if(state.effectBlocked && !effectBlocked.value)message('当前官网音频不支持音效，已用原声播放')
  effectBlocked.value=!!state.effectBlocked
  if(state.error){playerFailed(state.error);return}
  if(pendingSeek && state.playing && state.duration>0){
    const at=pendingSeek;pendingSeek=0
    remoteControl('seek',Math.min(at/state.duration,.995))
  }
  if(state.ended){skipCloud(1,true);return}
  remoteTime.value=state.time
  if(state.duration>0)remoteDuration.value=state.duration
  remoteStatus.value=state.playing?'playing':'paused'
})
function remoteControl(action:'play'|'pause'|'seek'|'volume',value?:number){
  if(!listening.value)return
  const seq=transportToken
  api?.player(seq,action,value).catch(e=>{if(seq===transportToken)message(human(e))})
}

function applyBackup(data:Record<string,unknown>){
  for(const [k,v] of Object.entries(data))preferences.get(k)?.(v)
  adjustEQ()
  panel.value=''
  message('配置已恢复')
}
function saved<T>(key:string, initial:T) {
  const state = ref<T>(JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial)
  preferences.set(key,v=>{state.value=v as typeof state.value})
  watch(state, v=>localStorage.setItem(key,JSON.stringify(v)), {deep:true})
  return state
}
const dark = saved('dark',false)
const liked = saved<string[]>('liked',[])
const history = saved<string[]>('recent',[])
const playlists = saved<Playlist[]>('lists',[])
const volume = saved('volume',0.65)
const local = ref<Track[]>([])
const library = computed(()=>[...local.value,...demos])
const audio = new Audio()
const playing = ref(false)
const current = ref(demos[0])
const queue = ref([...demos])
const time = ref(0)
const duration = ref(current.value.length)
const muted = ref(false)
const full = ref(false)
const effect=saved<Preset>('sound-preset','dry')
const effectMenu=ref(false)
const effectBlocked=ref(false)
const applyEffect=soundStage(audio)
function chooseEffect(value:Preset){
  effect.value=value
  effectMenu.value=false
  adjustEQ()
}
const screen=ref(false)
const controls=ref(true)
let hideTimer:number
function wake(){
  if(!screen.value)return
  controls.value=true
  clearTimeout(hideTimer)
  hideTimer=window.setTimeout(()=>{controls.value=false},2600)
}
async function present(){
  try{
    if(shell){await shell.tool('fullscreen',!screen.value);return}
    if(document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{message('无法切换全屏，请重试')}
}
function setScreen(value:boolean){
  screen.value=value
  effectMenu.value=modeMenu.value=drawer.value=false
  clearTimeout(hideTimer)
  if(screen.value){full.value=true;wake()}
}
document.addEventListener('fullscreenchange',()=>setScreen(!!document.fullscreenElement))
window.addEventListener('pointermove',wake)
window.addEventListener('pointerdown',wake)
const visible=ref(!document.hidden)
document.addEventListener('visibilitychange',()=>{visible.value=!document.hidden})
watch(full,value=>{if(!value && screen.value) void present()})
const motion=saved('motion', !matchMedia('(prefers-reduced-motion: reduce)').matches)
const drawer = ref(false)
const modal = ref<'new'|'add'|'delete'|'cache'|'cover'|'online'|'account'|''>('')
const selected = ref<Track>()
const newName = ref('')
const search = ref('')
const searchBox = ref<HTMLInputElement>()
const input = ref<HTMLInputElement>()
const scroll = ref<HTMLElement>()
const notice = ref('')
let timeout: number
function message(s:string) {
  notice.value = s
  clearTimeout(timeout)
  timeout = window.setTimeout(()=>notice.value='',2800)
}
const nav = [
  {id:'home', icon:House, title:'现在就听'},
  {id:'favorites',icon:Heart,title:'我喜欢的'},
  {id:'likes', icon:Heart, title:'本地收藏'},
  {id:'recent', icon:History, title:'最近播放'},
  {id:'local', icon:FolderOpen, title:'本地音乐'}
]
const visits = ref(['home'])
const cursor = ref(0)
const page = computed(()=>visits.value[cursor.value])
const playlist = computed(()=>playlists.value.find(p=>'list:'+p.name===page.value))
const online = computed(()=>!search.value.trim() && page.value==='online')
const favoritePage=computed(()=>page.value==='favorites' && !search.value.trim())
const remotePage=computed(()=>favoritePage.value || (page.value.startsWith('cloud:') && !search.value.trim()))
const details=ref<Details>()
const songRows=ref<Song[]>([])
const listBusy=ref(false)
const listError=ref('')
const listQuery=ref('')
const songResults=computed(()=>songRows.value.filter(t=>(t.title+' '+t.artist+' '+t.album).toLowerCase().includes(listQuery.value.trim().toLowerCase())))
const loaded=ref(0)
let loadSeq=0
async function moreSongs(seq=loadSeq) {
  if(!details.value || !api || seq!==loadSeq) return
  listBusy.value=true
  listError.value=''
  try {
    const ids=details.value.ids.slice(loaded.value,loaded.value+50)
    if(!ids.length) return
    // Reuse full metadata delivered with the playlist, including cover art.
    const known=new Map(details.value.first?.map(song=>[song.id,song]))
    const missing=ids.filter(id=>!known.has(id))
    if(missing.length) for(const song of await api.songs(missing)) known.set(song.id,song)
    const rows=ids.map(id=>known.get(id)).filter((t):t is Song=>!!t)
    if(seq!==loadSeq) return
    songRows.value.push(...rows)
    loaded.value+=ids.length
    if(!rows.length) listError.value='这一批曲目暂不可用'
  } catch(e) {if(seq===loadSeq) listError.value=human(e)}
  finally {if(seq===loadSeq)listBusy.value=false}
}
async function showDetails(force=false){
  const seq=++loadSeq
  details.value=undefined
  songRows.value=[]
  listError.value=listQuery.value=''
  listBusy.value=false
  loaded.value=0
  if(!remotePage.value || !api) return
  listBusy.value=true
  try {
    const info=favoritePage.value ? user.value?.favorites : await api.detail(page.value.slice(6),force)
    if(seq!==loadSeq || !info) return
    details.value=info
    await moreSongs(seq)
  } catch(e){if(seq===loadSeq) listError.value=human(e)}
  finally{if(seq===loadSeq) listBusy.value=false}
}
watch([page,remotePage,()=>favoritePage.value?user.value?.favorites:null],()=>showDetails())
watch(favoritePage, active=>{if(active && !accountBusy.value && Date.now()-lastSync>30000) reloadAccount()})
const heading = computed(()=> search.value.trim() ? '搜索结果' : online.value?'网易云音乐':
  page.value==='daily'?'每日推荐':page.value==='fm'?'私人漫游':page.value==='cloudhistory'?'云端歌曲 · 最近播放':favoritePage.value?'我喜欢的音乐':remotePage.value?(details.value?.title||'歌单详情'):
  nav.find(x=>x.id===page.value)?.title ?? playlist.value?.name ?? '精选试听')
const showingHome = computed(()=>!search.value.trim() && page.value==='home')
const tracks = computed(()=>{
  const q = search.value.trim().toLowerCase()
  if(q) return library.value.filter(t=>(t.title+' '+t.artist).toLowerCase().includes(q))
  if(online.value || remotePage.value || discoverPage.value) return []
  if(page.value==='local') return local.value
  const ids = page.value==='likes' ? liked.value : page.value==='recent' ? history.value : playlist.value?.ids
  return ids ? ids.map(id=>library.value.find(t=>t.id===id)).filter((t):t is Track=>!!t) : demos
})

const cacheInfo=ref<CacheSettings>()
const pending=ref(false)
const status=ref('')
const link=ref('')
const covers=ref<Record<string,string>>({})
const publicLists=ref<Record<string,Online>>({})
const pins=saved<{id:string,title:string}[]>('cloud-lists',[])
const charts=[
  {id:'19723756',title:'飙升榜'}, {id:'3779629',title:'新歌榜'},
  {id:'3778678',title:'热歌榜'}, {id:'2884035',title:'原创榜'},
  {id:'991319590',title:'网易云中文说唱榜'}, {id:'60198',title:'美国Billboard榜'}
]
const visibleLists=computed(()=>{
  const all=[...pins.value,...charts.filter(c=>!pins.value.some(p=>p.id===c.id))]
  return online.value?all:all.slice(0,6)
})
// Persist only public chart metadata. Personal playlists always use the active account.
const chartKey='chart-previews-v1'
const refreshed=new Map<string,number>()
function restoreCharts(){
  try{
    const entries=JSON.parse(localStorage.getItem(chartKey) || '[]')
    for(const {item,at} of entries){
      if(!charts.some(c=>c.id===item.id) || !Number.isFinite(at) || Date.now()-at>=3600000)continue
      remember(item,at)
    }
  }catch{}
}
function storeCharts(){
  const entries=charts.filter(c=>publicLists.value[c.id]?.image.startsWith('https://'))
    .map(c=>({item:publicLists.value[c.id],at:refreshed.get(c.id)}))
  try{localStorage.setItem(chartKey,JSON.stringify(entries))}catch{}
}
const loadingLists=ref(false)
const failedLists=ref(0)
function remember(item:Online,at=Date.now()) {
  publicLists.value[item.id]=item
  covers.value[item.id]=item.image
  refreshed.set(item.id,at)
}
async function refreshLists(force=false){
  if(!shell || loadingLists.value) return
  loadingLists.value=true
  failedLists.value=0
  const inGallery=online.value
  const todo=visibleLists.value.filter(c=>force || Date.now()-(refreshed.get(c.id)??0)>(charts.some(chart=>chart.id===c.id)?3600000:86400000))
  async function worker(){
    while(todo.length){
      const c=todo.shift()!
      const result=await shell!.cover(c.id).catch(()=>null)
      if(result && !('error' in result)) remember(result)
      else failedLists.value++
    }
  }
  try { await Promise.all(Array.from({length:online.value?5:4},worker)) }
  finally {
    loadingLists.value=false
    storeCharts()
    if(!inGallery && online.value && visibleLists.value.length>6)void refreshLists()
  }
}
watch(online,()=>refreshLists())
async function pin() {
  if(!shell || pending.value) return
  pending.value=true
  status.value=''
  try {
    const result=await shell.cover(link.value)
    if('error' in result){status.value=result.error;return}
    remember(result)
    pins.value=[{id:result.id,title:result.title||'网易云歌单'},...pins.value.filter(p=>p.id!==result.id)]
    modal.value=''
    message('已添加到网易云音乐')
  } catch {status.value='添加失败，请检查网络'}
  finally {pending.value=false}
}
function unpin(id:string) {
  pins.value=pins.value.filter(p=>p.id!==id)
  if(!charts.some(c=>c.id===id) && !playlists.value.some(p=>p.cloudId===id)) {
    delete publicLists.value[id]
    delete covers.value[id]
    refreshed.delete(id)
  }
}

const today=(ms:number)=>new Date(ms).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})
async function manage(action?:number|'clear') {
  if(!shell || pending.value) return
  modal.value='cache'
  pending.value=true
  status.value=''
  try {
    cacheInfo.value=await shell.cache(action)
    if(action==='clear'){
      localStorage.removeItem(chartKey)
      refreshed.clear()
      status.value='已清理网易云网页缓存'
    }
  } catch {status.value=listening.value?'请先停止在线播放，再手动清理':'缓存操作失败，请稍后重试'}
  finally {pending.value=false}
}
function bindCover() {
  status.value=''
  link.value=playlist.value?.cloudId ?? ''
  modal.value='cover'
}
async function sync(p:Playlist, text:string, manual=false) {
  if(!shell || !text || pending.value) return
  const original=p.cloudId
  if(manual){ pending.value=true; status.value='' }
  try {
    const result=await shell.cover(text)
    if(!manual && original!==p.cloudId) return
    if('error' in result) {
      if(manual) status.value=result.error
      return
    }
    p.cloudId=result.id
    remember(result)
    if(manual && modal.value==='cover') {modal.value='';message('已同步歌单封面')}
  } catch {if(manual) status.value='同步失败，请稍后重试'}
  finally {if(manual) pending.value=false}
}
watch(playlist,p=>{
  if(p?.cloudId && Date.now()-(refreshed.get(p.cloudId)??0)>86400000) sync(p,p.cloudId)
})
function submitDialog(){
  if(modal.value==='online') pin()
  else if(modal.value==='cover' && playlist.value) sync(playlist.value,link.value,true)
  else if(modal.value==='new' || modal.value==='add') createList()
}
function go(id:string) {
  if(page.value!==id) {
    visits.value.splice(++cursor.value,Infinity,id)
  }
  resetView()
}
function resetView() {
  search.value=''
  full.value=drawer.value=false
  scroll.value?.scrollTo(0,0)
}
function like(t:Track) {
  if(liked.value.includes(t.id)) liked.value=liked.value.filter(id=>id!==t.id)
  else liked.value.unshift(t.id)
}
let localURL: string|undefined
function setTrack(t:Track) {
  audio.pause()
  playing.value=false
  time.value=0
  duration.value=t.length
  current.value=t
  if(localURL) URL.revokeObjectURL(localURL)
  localURL=t.file ? URL.createObjectURL(t.file) : undefined
  audio.src=localURL ?? t.src
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({title:t.title, artist:t.artist, album:'Resonance'})
}
async function play(t?:Track, list?:Track[]) {
  stopOnline()
  if(list?.length) queue.value=[...list]
  if(t) setTrack(t)
  if(!applyEffect(sound.value)){effect.value='dry';message('音效暂不可用，已恢复原声')}
  try { await audio.play() }
  catch(e) {
    if((e as Error).name!=='AbortError') message('播放失败，请检查音频文件')
  }
}
const nowTrack=computed(()=>listening.value??current.value)
const activePlaying=computed(()=>listening.value?remoteStatus.value==='playing':playing.value)
const activeTime=computed(()=>listening.value?remoteTime.value:time.value)
const activeDuration=computed(()=>listening.value?remoteDuration.value:duration.value)
const activeQueue=computed<(Song|Track)[]>(()=>listening.value?onlineQueue.value:queue.value)
const panel=ref('')
const mini=ref(false),lyrics=ref(false)
const opacity=saved('opacity',.95)
const themeStyle=saved('style','art')
const styles:Record<string,string>={art:'经典',clock:'时钟',vinyl:'黑胶',pure:'纯封面'}
const auto=saved('autoUpdate',false)
const autoDownload=saved('autoDownload',false)
const preload=saved('preload',true)
const deadline=ref(0),fade=ref(1)
const update=ref('')
const adjusted=computed(()=>muted.value?0:volume.value*fade.value)
const mix=saved('mix',initialMix())
const sound=computed<SoundChoice>(()=>mix.value.normalize || mix.value.balance || mix.value.bands.some(n=>n!==0)
  ?{preset:effect.value,bands:[...mix.value.bands],normalize:mix.value.normalize,balance:mix.value.balance}:effect.value)
let eqTimer=0
function adjustEQ(){
  clearTimeout(eqTimer)
  if(listening.value)api?.effect(transportToken,sound.value)
  else if(!applyEffect(sound.value)){mix.value=initialMix();effect.value='dry';message('音效暂不可用，已恢复原声')}
}
watch(mix,()=>{clearTimeout(eqTimer);eqTimer=window.setTimeout(adjustEQ,80)},{deep:true})
function sleep(n:number){
  fade.value=1
  deadline.value=n?Date.now()+n*60000:0
  shell?.tool('sleep',n)
}
async function checkVersion(download=false){
  if(!shell || update.value.includes('正在'))return
  update.value=download?'正在下载安装包…':'正在检查…'
  const info=await shell.tool(download?'download':'check')
  update.value=info.error || (info.downloaded?'校验通过，已在下载目录显示安装包':info.available?'发现新版本 '+info.tag:'已是最新版本')
  if(info.available && autoDownload.value && !download)return void checkVersion(true)
  if(info.downloaded)message('新版已下载并通过校验，请在系统安装器中确认')
  else if(info.available && !panel.value)message(update.value+'，请前往设置下载')
}
const found=ref<Song[]>([]),cards=ref<{id:string,title:string,artist:string,cover:string}[]>([])
const resultHint=ref('')
const resultTitle=ref(''), kind=ref('song'), busy=ref(false),errorText=ref('')
const categories=[['song','歌曲'],['artist','歌手'],['album','专辑']]
const searching=computed(()=>!!search.value.trim())
const discoverPage=computed(()=>searching.value || ['daily','fm','cloudhistory'].includes(page.value))
const cloudHistory=saved<Song[]>('cloud-history',[])
const cloudRows=computed(()=>page.value==='cloudhistory'&&!searching.value?cloudHistory.value:found.value)
let requestId=0
async function discover(type:string,key='',title=''){
  if(!api)return
  const id=++requestId
  found.value=[];cards.value=[];errorText.value='';busy.value=true
  resultHint.value='';resultTitle.value=title
  if(categories.some(([k])=>k===type))kind.value=type
  try{
    if(['fm','daily'].includes(type) && !user.value)throw Error('请先登录网易云音乐')
    const data=await api.discover(type,key)
    if(id!==requestId)return
    found.value=data.songs??[]
    cards.value=data.cards??[]
    if(!found.value.length&&!cards.value.length)errorText.value='没有匹配的在线内容'
  }catch(e){
    if(id!==requestId)return
    const favorites=user.value?.favorites?.first||[]
    if((type==='fm'||type==='daily') && favorites.length){
      const seed=favorites[Math.floor(Math.random()*favorites.length)]
      const similar=await api.similar(seed.id).catch(()=>[])
      if(id!==requestId)return
      found.value=similar.length?similar:[...favorites].sort(()=>Math.random()-.5).slice(0,12)
      resultHint.value='官网暂未返回推荐，当前显示'+(similar.length?'与《'+seed.title+'》相似的歌曲':'本机从喜欢列表随机选出的歌曲')
    }else errorText.value=human(e)
  }
  finally{if(id===requestId)busy.value=false}
}
watch([page,search],()=>{
  ++requestId
  resultHint.value=''
  busy.value=false;found.value=[];cards.value=[];errorText.value=resultTitle.value=''
  if(!searching.value && ['daily','fm'].includes(page.value))discover(page.value)
})
function searchCloud(type:string){
  if(search.value.trim())discover(type,search.value.trim())
}
const keyNow=computed(()=>(listening.value?'cloud:':'local:')+nowTrack.value.id)
function checkpoint(){
  if(!restored)return
  const data={id:nowTrack.value.id,cloud:!!listening.value,at:Math.floor(activeTime.value),account:user.value?.id}
  localStorage.setItem('resume',JSON.stringify(data))
  flushStats()
}
let restored=false,pendingSeek=0
async function resume(){
  try{
    const last=JSON.parse(localStorage.getItem('resume')||'null')
    if(!last || transportToken || audio.currentTime || activePlaying.value || !Number.isFinite(last.at))return
    if(last.cloud){
      if(last.account !== user.value?.id)return
      const song=cloudHistory.value.find(t=>t.id===last.id)
      if(!song)return
      listening.value=song;remoteTime.value=last.at;remoteDuration.value=song.duration
      remoteIds.value=cloudHistory.value.map(t=>t.id);onlineQueue.value=[...cloudHistory.value]
      pendingSeek=last.at
    }else{
      const track=library.value.find(t=>t.id===last.id)
      if(!track)return
      setTrack(track)
      queue.value=track.local?[...local.value]:[...demos]
      if(last.at>0)audio.currentTime=last.at
    }
  }catch{localStorage.removeItem('resume')}finally{restored=true}
}
let previous=0,tracked='',lastSaved=0
watch([keyNow,activeTime,activePlaying],([id,t,on])=>{
  if(id!==tracked){
    tracked=id
    previous=t
    lastSaved=0
  }
  if(on && t>previous && t-previous<=3.5){
    addTime(nowTrack.value.artist,t-previous,lastSaved===0)
    if(!lastSaved || Date.now()-lastSaved>=10000){
      checkpoint()
      lastSaved=Date.now()
    }
  }
  previous=t
})
watch(activePlaying,on=>{
  if(!on)checkpoint()
  else if(listening.value){
    const song=listening.value
    cloudHistory.value=[song,...cloudHistory.value.filter(t=>t.id!==song.id)].slice(0,100)
  }
})
window.addEventListener('pagehide',checkpoint)
const line=ref('')
let clockId=0,overlaySeq=0
let lyricData:Line[]=[]
function refreshLine(){
  const i=lineAt(lyricData,activeTime.value)
  line.value=lyricData[i]?.text||''
}
async function loadOverlay(){
  const seq=++overlaySeq
  lyricData=[];line.value=''
  if(!lyrics.value)return
  try{
    if(listening.value && api){
      const data=await api.lyrics(listening.value.id)
      if(seq!==overlaySeq)return
      lyricData=timedLyrics(data.original,data.translation,data.words)
    }else lyricData=parseLyrics(localStorage.getItem('lrc-local:'+current.value.id)||'')
    refreshLine()
  }catch{}
}
watch([lyrics,keyNow],loadOverlay)
watch(activeTime,()=>{if(lyrics.value)refreshLine()})
function broadcast(){
  const t=nowTrack.value
  shell?.state({key:clockId,title:t.title,artist:t.artist,cover:t.cover,playing:activePlaying.value,time:activeTime.value,
    duration:activeDuration.value||0,volume:adjusted.value,opacity:opacity.value,line:line.value})
}
watch(keyNow,()=>{clockId++})
watch([keyNow,activePlaying,()=>Math.floor(activeTime.value),activeDuration,adjusted,line,opacity],broadcast,{immediate:true,flush:'post'})
shell?.onSystem((a,v)=>{
  if(a==='fullscreen')setScreen(!!v)
  if(a==='mini')mini.value=!!v
  if(a==='lyrics')lyrics.value=!!v
  if(a==='fade')fade.value=Number(v)
  if(a==='sleepEnd'){
    if(listening.value && remoteStatus.value==='loading')toggle()
    else if(activePlaying.value)toggle()
    deadline.value=0;fade.value=1;message('睡眠定时已暂停播放')
  }
  if(cloud.value!=='closed')return
  if(a==='play'&&!activePlaying.value || a==='pause'&&activePlaying.value || a==='toggle')toggle()
  if(a==='stop'){if(activePlaying.value)toggle();seekTo(0)}
  if(a==='previous'||a==='next')step(a==='next'?1:-1)
  if(a==='seek')seekTo(Number(v))
  if(a==='volume'){muted.value=false;volume.value=Number(v)}
})
let ahead=0
watch([keyNow,activePlaying,visible,preload,mode],()=>{
  clearTimeout(ahead)
  if(!preload.value||!visible.value||!listening.value||!activePlaying.value||!['ordered','loop'].includes(mode.value))return
  const ids=remoteIds.value
  const index=ids.indexOf(listening.value.id)
  const id=ids[index+1]??(mode.value==='loop'?ids[0]:null)
  if(!id || index<0)return
  ahead=window.setTimeout(async()=>{
    try{
      const item=onlineQueue.value.find(t=>t.id===id)??(await api?.songs([id]))?.[0]
      if(item?.cover){const image=new Image();image.referrerPolicy='no-referrer';image.src=item.cover}
      if(full.value||lyrics.value)await api?.lyrics(id)
    }catch{}
  },3500)
})

function toggle(){
  if(listening.value){
    if(['stopped','error'].includes(remoteStatus.value)) listen(listening.value)
    else if(remoteStatus.value==='loading'){api?.stop();++transportToken;remoteStatus.value='stopped'}
    else remoteControl(activePlaying.value?'pause':'play')
  }else if(audio.paused) play()
  else audio.pause()
}
function step(delta:number,ended=false) {
  if(listening.value)return skipCloud(delta,ended)
  const list=queue.value
  const index=list.findIndex(t=>t.id===current.value.id)
  if(ended && mode.value==='one')return play(current.value)
  if(ended && (mode.value==='once'||(mode.value==='ordered' && index===list.length-1))) {
    audio.pause()
    audio.currentTime=0
    playing.value=false
    return
  }
  if(mode.value==='random' || mode.value==='heart'){
    const favorites=list.filter(t=>liked.value.includes(t.id))
    const pool=mode.value==='heart'&&favorites.length?favorites:list
    return play(randomOther(pool,current.value))
  }
  play(list[(index+delta+list.length)%list.length])
}
function seek(e:Event) {
  seekTo(Number((e.target as HTMLInputElement).value))
}
function seekTo(seconds:number) {
  const position=Math.min(activeDuration.value,Math.max(seconds,0))
  if(listening.value){
    if(remoteDuration.value>0){
      remoteTime.value=position
      remoteControl('seek',position/remoteDuration.value)
    }
  }else if(Number.isFinite(audio.duration)) audio.currentTime=position
}
watch(adjusted,()=>{
  audio.volume=adjusted.value
  remoteControl('volume',audio.volume)
},{immediate:true})
audio.onplay=()=>playing.value=true
audio.onplaying=()=>history.value=[current.value.id,...history.value.filter(id=>id!==current.value.id)].slice(0,100)
audio.onpause=()=>playing.value=false
audio.ontimeupdate=()=>time.value=audio.currentTime
audio.onloadedmetadata=()=>duration.value=audio.duration
audio.onended=()=>{if(!listening.value)step(1,true)}
setTrack(current.value)
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('nexttrack',()=>step(1))
  navigator.mediaSession.setActionHandler('previoustrack',()=>step(-1))
  navigator.mediaSession.setActionHandler('play',()=>{if(!activePlaying.value)toggle()})
  navigator.mediaSession.setActionHandler('pause',()=>{if(activePlaying.value)toggle()})
}
const importing=ref(false)
async function importFiles() {
  const files=Array.from(input.value?.files ?? [])
  if(!files.length) return
  importing.value=true
  let added=0, failed=0
  go('local')
  for(const file of files) {
    try {
      const t=await addFile(file)
      if(!local.value.some(old=>old.id===t.id)) { local.value.push(t); added++ }
    } catch { failed++ }
  }
  importing.value=false
  input.value!.value=''
  message('已新增 '+added+' 首'+(failed?'，'+failed+' 个文件未能导入':''))
}
async function remove(t:Track) {
  try { await erase(t.id) } catch { message('移除失败'); return }
  localStorage.removeItem('lrc-local:'+t.id)
  const drop = (id:string)=>id!==t.id
  local.value=local.value.filter(x=>drop(x.id))
  queue.value=queue.value.filter(x=>drop(x.id))
  if(!queue.value.length) queue.value=[...demos]
  if(current.value.id===t.id) setTrack(queue.value[0])
  history.value=history.value.filter(drop)
  liked.value=liked.value.filter(drop)
  playlists.value.forEach(p=>p.ids=p.ids.filter(drop))
  modal.value=''
}
function createList() {
  const name = newName.value.trim()
  if(!name || playlists.value.some(p=>p.name===name)) return
  playlists.value.push({name,ids:selected.value?[selected.value.id]:[]})
  if(!selected.value) go('list:'+name)
  else message('已加入「'+name+'」')
  modal.value=''
  newName.value=''
}
function editList(p:{name:string,ids:string[]}) {
  const id=selected.value!.id
  if(p.ids.includes(id)) p.ids=p.ids.filter(x=>x!==id)
  else p.ids.push(id)
}
onMounted(async()=>{
  const account=reloadAccount()
  if(auto.value && Date.now()-Number(localStorage.getItem('last-check')||0)>86400000){
    localStorage.setItem('last-check',String(Date.now()))
    void checkVersion()
  }
  restoreCharts()
  refreshLists()
  try {local.value=await restore()} catch {message('无法读取本地音乐库')}
  if(localStorage.getItem('resume')?.includes('"cloud":true')) await account
  await resume()
})
window.addEventListener('keydown', e=>{
  if(cloud.value!=='closed'){if(e.key==='Escape')finishLogin();return}
  if(panel.value){if(e.key==='Escape')panel.value='';return}
  if(screen.value)wake()
  if(e.key==='Escape') {
    if(effectMenu.value) effectMenu.value=false
    else if(screen.value){e.preventDefault();void present()}
    else if(modeMenu.value) modeMenu.value=false
    else if(modal.value) modal.value=''
    else if(drawer.value) drawer.value=false
    else if(full.value) full.value=false
    else search.value=''
    return
  }
  if(modal.value) return
  if(e.key==='F11' && !e.repeat){
    e.preventDefault()
    if(full.value) void present()
    else full.value=true
    return
  }
  if(e.ctrlKey && e.key==='f') {
    e.preventDefault()
    full.value=drawer.value=false
    nextTick(()=>searchBox.value?.focus())
  }
  if(e.target instanceof HTMLInputElement && e.target.type !== 'range') return
  if(e.code==='Space') {e.preventDefault(); if(!e.repeat) toggle()}
  if(e.ctrlKey && e.key==='ArrowRight') {e.preventDefault();step(1)}
  if(e.ctrlKey && e.key==='ArrowLeft') {e.preventDefault();step(-1)}
})
</script>

<template>
<div class="app" :class="{dark,full,showcase:screen,quiet:screen&&!controls&&!effectMenu}" :style="{'--tone':tones[current.cover]}">
  <aside :inert="full || cloud!=='closed' || !!modal">
    <div class="brand" :title="'共鸣 '+version"><img src="/icon.svg" width="34" alt="">Resonance</div>
    <button class="nav" :class="{active:showingHome}" @click="go('home')"><House/>现在就听</button>
    <button class="nav" :class="{active:online}" @click="go('online')"><Cloud/>网易云音乐</button>
    <h4>资料库</h4>
    <button class="nav" v-for="item in nav.slice(1)" :key="item.id" :class="{active:!search && page===item.id}" @click="go(item.id)">
      <component :is="item.icon"/>{{item.title}}
    </button>
    <div class="lists">
      <div v-if="user" class="account-groups">
        <h4>网易云歌单<button title="同步网易云歌单" :disabled="accountBusy" @click="refreshLibrary"><RefreshCw :size="15" :class="{spinner:accountBusy}"/></button></h4>
        <details open v-for="section in accountSections" :key="section.title">
          <summary>{{section.title}} <span>{{section.items.length}}</span></summary>
          <button class="nav" v-for="item in section.items" :key="item.id" :title="item.title+' · '+item.count+' 首'" :class="{active:!search && page==='cloud:'+item.id}" @click="go('cloud:'+item.id)">
            <img v-if="item.cover" class="thumb" :src="item.cover" loading="lazy" referrerpolicy="no-referrer" alt=""><ListMusic v-else/>
            <span>{{item.title}}</span>
          </button>
          <small v-if="!section.items.length">暂无歌单</small>
        </details>
      </div>
      <h4>本地歌单<button title="新建歌单" @click="selected=undefined;modal='new'"><Plus :size="17"/></button></h4>
      <button class="nav" v-for="p in playlists" :key="p.name" :class="{active:!search && playlist===p}" @click="go('list:'+p.name)">
        <img v-if="p.cloudId && covers[p.cloudId]" class="thumb" :src="covers[p.cloudId]" alt=""><ListMusic v-else/><span>{{p.name}}</span>
      </button>
      <button v-if="!playlists.length" class="nav emptylist" @click="selected=undefined;modal='new'"><ListMusic/>新建歌单</button>
    </div>
    <button v-if="shell" class="nav theme" @click="panel='桌面'"><Settings/>设置</button>
    <button v-if="shell" class="nav theme" @click="manage()"><Settings2/>缓存管理</button>
    <button class="nav theme"  @click="dark=!dark"><Sun v-if="dark"/><Moon v-else/>{{dark?'浅色':'深色'}}模式<span class="switch" :class="{on:dark}"></span></button>
  </aside>
  <header v-show="!screen" :inert="!!modal">
    <template v-if="cloud!=='closed'">
      <button class="return" @click="finishLogin"><ArrowLeft/>返回共鸣</button>
      <span class="url" title="https://music.163.com"><LockKeyhole :size="14"/>网易云音乐官方登录</span>
      <button class="browser" @click="finishLogin">已登录，同步账号</button>
    </template>
    <template v-else-if="full">
      <button @click="full=false"><ChevronDown/>收起</button>
      <button title="桌面歌词" class="plain lyrics-btn" :class="{red:lyrics}" @click="shell?.tool('lyrics')"><MicVocal :size="17"/></button>
      <button class="stage-show" title="展示模式 · F11" @click="present"><Fullscreen :size="17"/>展示模式</button>
      <button class="stage-motion" @click="motion=!motion" :aria-pressed="motion" title="切换播放动效"><AudioLines :size="17"/>动效{{motion?'开':'关'}}</button>
    </template>
    <template v-else>
      <button class="plain" title="后退" :disabled="cursor===0 && !search" @click="if(!search) cursor--;resetView()"><ChevronLeft/></button>
      <button class="plain" title="前进" :disabled="cursor===visits.length-1" @click="cursor++;resetView()"><ChevronRight/></button>
      <label class="search"><Search :size="17"/><input ref="searchBox" v-model="search" placeholder="本地搜索 · 回车搜网易云" @keydown.enter="searchCloud('song')" @input="scroll?.scrollTo(0,0)">
        <button v-if="search" @click="search=''"><X :size="15"/></button>
      </label>
      <button title="迷你播放器" class="plain" :class="{red:mini}" @click="shell?.tool('mini')"><PanelTop :size="17"/></button>
      <button class="login" @click="user ? modal='account':logIn()" :disabled="accountBusy">
        <img v-if="user?.avatar" :src="user.avatar" class="avatar" referrerpolicy="no-referrer" alt=""><Cloud v-else :size="19"/>
        <span>{{user?.name || (accountBusy?'正在连接':'登录网易云')}}</span>
        <b v-if="user?.vip?.label.includes('VIP') || user?.vip?.label==='音乐包'" class="vip">{{user.vip.label}}</b>
      </button>
    </template>
    <div class="windows" v-if="shell">
      <button title="最小化" @click="shell.control('min')"><Minus :size="16"/></button>
      <button title="最大化或还原" @click="shell.control('max')"><Square :size="13"/></button>
      <button title="退出" @click="shell.control('close')"><X :size="17"/></button>
    </div>
  </header>
  <div class="web" :data-state="cloud" v-if="cloud!=='closed'">
    <template v-if="cloud==='loading'"><LoaderCircle class="spinner"/>正在加载官方登录…</template>
  </div>
  <main ref="scroll" :inert="full || cloud!=='closed' || !!modal">
    <div class="content">
      <div class="heading">
        <img v-if="!search && playlist?.cloudId && covers[playlist.cloudId]" class="cover" alt="歌单封面" :src="covers[playlist.cloudId]">
        <img v-if="remotePage && details?.cover" class="cover" :src="details.cover" referrerpolicy="no-referrer" alt="">
        <h1>{{heading}}</h1>
        <button v-if="remotePage" class="secondary refresh-account" :disabled="listBusy || accountBusy" @click="favoritePage ? reloadAccount(true) : showDetails(true)"><RefreshCw :size="15"/>刷新</button>
        <button class="secondary" v-if="online" @click="status='';link='';modal='online'"><Plus :size="16"/>添加歌单</button>
        <button class="primary" v-if="online" @click="go('favorites')"><Heart :size="16"/>我喜欢的</button>
        <button v-if="!search && playlist?.cloudId" class="secondary" @click="go('cloud:'+playlist.cloudId)"><Cloud :size="16"/>原歌单</button>
        <button v-if="!search && playlist && shell" class="secondary" @click="bindCover"><ImagePlus :size="17"/>同步封面</button>
        <button v-if="!showingHome && tracks.length" class="primary" @click="play(tracks[0],tracks)"><Play :size="15" fill="currentColor"/>播放全部</button>
        <button class="secondary" v-if="!search && page==='local'" @click="input?.click()" :disabled="importing"><Import :size="16"/>{{ importing?'正在导入':'导入音乐' }}</button>
      </div>
      <div class="discovery-tabs" v-if="online">
        <button @click="go('daily')"><Headphones :size="18"/>每日推荐</button>
        <button @click="go('fm')"><Radio :size="18"/>私人漫游</button>
        <button @click="go('cloudhistory')"><History :size="18"/>最近播放</button>
      </div>
      <div class="discovery-tabs" v-if="!searching && page==='recent'">
        <button @click="go('cloudhistory')">查看在线播放历史</button>
        <button @click="panel='听歌统计'">听歌统计</button>
      </div>
      <section class="cloud-rows discovery" v-if="discoverPage">
        <div class="discovery-tabs" v-if="searching">
          <small>网易云音乐</small>
          <button v-for="[type,label] in categories" :key="type" :class="{red:type===kind}" @click="searchCloud(type)">搜{{label}}</button>
        </div>
        <button v-else-if="page!=='cloudhistory'" class="subtle" :disabled="busy" @click="discover(page)"><RefreshCw :size="15"/>换一批</button>
        <p v-if="resultHint" class="center">{{resultHint}}</p>
        <h3 v-if="resultTitle">{{resultTitle}}</h3>
        <p v-if="busy || errorText" class="center">{{busy?'正在加载…':errorText}}</p>
        <div v-if="cards.length" class="grid gallery">
          <button class="card" v-for="c in cards" :key="c.id" @click="discover(kind+'Tracks',c.id,c.title)">
            <img v-if="c.cover" class="art" :src="c.cover" loading="lazy" alt=""><b>{{c.title}}</b><small>{{c.artist}}</small>
          </button>
        </div>
        <div class="row" v-for="t in cloudRows" :key="t.id">
          <button class="info" @click="listen(t,cloudRows)"><img v-if="t.cover" class="song-cover" :src="t.cover" loading="lazy" alt=""><span>{{t.title}}<small>{{t.artist}}</small></span></button>
          <span class="album">{{t.album}}</span><span>{{clock(t.duration)}}</span>
          <button class="plain" @click="changeLike(t)" title="网易云喜欢"><Heart :size="18" :class="{loved:likedIds.has(t.id)}"/></button>
        </div>
        <p v-if="!searching&&page==='cloudhistory'&&!cloudRows.length" class="center">暂无本机在线播放记录</p>
        <h3 v-if="searching&&tracks.length">本地音乐</h3>
      </section>
      <template v-if="showingHome">
        <section class="hero">
          <div class="overline"><AudioLines :size="19"/> RESONANCE MIX</div>
          <h2>落日漫游</h2>
          <p>从海岸到城市，收听六段原创器乐小品。</p>
          <button @click="play(demos[0],demos)"><Play fill="currentColor" :size="16"/>播放精选</button>
        </section>
      </template>
      <section v-if="remotePage" class="cloud-rows">
        <div v-if="favoritePage && !user" class="empty">
          <Heart :size="48" class="red"/>
          <h2>{{accountBusy?'正在同步网易云账号…':'我喜欢的音乐'}}</h2>
          <p>{{accountError || '登录后，手机和电脑上喜欢的网易云歌曲会出现在这里。'}}</p>
          <button class="primary" @click="logIn" :disabled="accountBusy">登录网易云</button>
          <button class="subtle" @click="go('likes')">查看本地收藏</button>
        </div>
        <template v-else>
          <p v-if="favoritePage && accountError">{{accountError}}</p>
          <p v-if="favoritePage && !accountBusy && !user?.favorites">尚未读取到当前账号的「我喜欢的音乐」，请刷新后重试。</p>
          <div class="list-tools" v-if="details">
            <span>{{details.count}} 首 · 已读取 {{songRows.length}} 首</span>
            <label class="search"><Search :size="16"/><input v-model="listQuery" placeholder="筛选已加载曲目"></label>
          </div>
          <VirtualRows :items="songResults" v-slot="{rows}">
          <div v-for="song in rows" :key="song.id" v-memo="[song,songResults,listening?.id===song.id,likedIds.has(song.id),saving,accountBusy]" class="row">
            <button class="info" @click="listen(song,songResults)" :title="'用网易云官方组件播放 '+song.title">
              <img v-if="song.cover" class="song-cover" :src="song.cover" alt="" loading="lazy" referrerpolicy="no-referrer">
              <Music2 v-else/>
              <span :class="{red:listening?.id===song.id}">{{song.title}} <i class="fee" v-if="song.fee===1">VIP</i><small>{{song.artist}}</small></span>
            </button>
            <span class="album">{{song.album}}</span>
            <span class="duration">{{clock(song.duration)}}</span>
            <button class="plain cloud-heart" :title="likedIds.has(song.id)?'取消网易云喜欢':'加入网易云喜欢'" :disabled="!!saving || accountBusy" @click="changeLike(song)">
              <LoaderCircle class="spinner" v-if="saving===song.id" :size="18"/><Heart v-else :size="18" :class="{loved:likedIds.has(song.id)}"/>
            </button>
          </div>
          </VirtualRows>
          <p v-if="listError" class="center">{{listError}}</p>
          <div class="center" v-if="listBusy || (favoritePage && accountBusy)"><LoaderCircle class="spinner" :size="19"/>正在同步…</div>
          <button v-else-if="details && loaded<details.ids.length" class="secondary more" @click="moreSongs()">加载更多</button>
          <div v-else-if="details && !details.ids.length" class="center">这份歌单中还没有歌曲</div>
        </template>
      </section>
      <template v-if="online && user">
        <section class="cloud-section" v-for="section in accountSections" :key="section.title">
          <div class="sectionTitle">
            <h3>{{section.title}} · {{section.items.length}}</h3>
            <button v-if="section.title==='我创建的'" class="subtle" @click="refreshLibrary" :disabled="accountBusy"><RefreshCw :size="15" :class="{spinner:accountBusy}"/>同步歌单</button>
          </div>
          <div class="grid">
            <button class="card account-card" v-for="item in section.items" :key="item.id" @click="go('cloud:'+item.id)">
              <img v-if="item.cover" class="art" :src="item.cover" loading="lazy" referrerpolicy="no-referrer" alt="">
              <span v-else class="art missing"><Cloud/></span>
              <b>{{item.title}}</b><small>{{item.count}} 首</small>
            </button>
          </div>
          <small v-if="!section.items.length">{{accountError || '暂无歌单'}}</small>
        </section>
      </template>
      <section v-if="shell && (online || showingHome)" class="cloud-section">
        <div class="sectionTitle">
          <button v-if="showingHome" @click="go('online')">网易云音乐<ChevronRight :size="20"/></button>
          <h3 v-else>在线歌单</h3>
          <button class="subtle" :disabled="loadingLists" @click="refreshLists(true)"><RefreshCw :class="{spinner:loadingLists}" :size="15"/>{{loadingLists?'正在同步':failedLists?'部分封面未加载，重试':'刷新'}}</button>
        </div>
        <div class="grid" :class="{gallery:online}">
          <div v-for="item in visibleLists" :key="item.id" class="online-card">
            <button class="card" :title="publicLists[item.id]?.description || item.title" @click="go('cloud:'+item.id)">
              <img v-if="covers[item.id]" loading="lazy" class="art" :src="covers[item.id]" alt="">
              <span class="art missing" v-else><Cloud :size="38"/></span>
              <b>{{publicLists[item.id]?.title || item.title}}</b>
              <small v-if="online">{{publicLists[item.id]?.description || '网易云音乐'}}</small>
            </button>
            <button v-if="online && pins.some(x=>x.id===item.id)" class="unpin" title="移除在线歌单快捷方式" @click="unpin(item.id)"><X :size="15"/></button>
          </div>
        </div>
      </section>
      <template v-if="showingHome">
        <div class="sectionTitle"><button @click="go('mix')">精选试听<ChevronRight :size="20"/></button>
          <button class="subtle" @click="go('mix')"><ListMusic :size="17"/>列表视图</button>
        </div>
        <div class="grid">
          <button class="card" v-for="t in demos" :key="t.id" @click="!listening && current.id===t.id && playing?toggle():play(t,demos)">
            <span class="art" :style="art(t.cover)">
              <span class="badge" :class="{visible:current.id===t.id && playing}">
                <Pause v-if="current.id===t.id && playing" fill="currentColor" :size="16"/><Play v-else fill="currentColor" :size="16"/>
              </span>
            </span>
            <b>{{t.title}}</b><small>{{t.artist}}</small>
          </button>
        </div>
        <div class="sectionTitle"><button @click="go('local')">本地音乐<ChevronRight :size="20"/></button>
          <button class="subtle" @click="input?.click()" :disabled="importing"><Plus :size="16"/>导入音乐</button>
        </div>
      </template>
      <div class="rows">
        <VirtualRows :items="showingHome?local.slice(0,5):tracks" v-slot="{rows}">
        <div class="row" v-for="t in rows" :key="t.id">
          <button class="info" @click="play(t,showingHome?local:tracks)">
            <span class="art" :style="art(t.cover)"></span>
            <span :class="{red:t.id===current.id}">{{t.title}}<small>{{t.artist}}</small></span>
          </button>
          <span class="duration">{{clock(t.length)}}</span>
          <button class="plain" title="喜欢" @click="like(t)"><Heart :size="18" :class="{loved:liked.includes(t.id)}"/></button>
          <button class="plain" title="加入歌单" @click="selected=t;modal='add'"><ListEnd :size="18"/></button>
          <button v-if="t.local" class="plain" title="从资料库移除" @click="selected=t;modal='delete'"><Trash2 :size="16"/></button>
        </div>
        </VirtualRows>
      </div>
      <button class="import" v-if="(showingHome || (page==='local' && !search)) && !local.length" @click="input?.click()" :disabled="importing">
        <FolderOpen/>{{importing?'正在导入…':'选择电脑中的音乐文件'}}
      </button>
      <div class="empty" v-else-if="!showingHome && !online && !remotePage && !discoverPage && !tracks.length">
        <Music2 :size="40"/>
        {{search?'没有找到匹配的歌曲':page==='likes'?'点击爱心，把喜欢的音乐留在这里':page==='recent'?'播放过的音乐会出现在这里':'在歌曲列表中点击加入歌单，即可添加音乐'}}
        <button class="primary" @click="go('mix')">浏览精选试听</button>
      </div>
    </div>
  </main>
  <input hidden ref="input" type="file" accept="audio/*,.flac,.ogg,.m4a" multiple @change="importFiles">
  <Controls v-if="panel" :initial="panel" v-model:mix="mix" v-model:preload="preload" v-model:auto="auto" v-model:download="autoDownload" v-model:opacity="opacity" :update="update" :mini="mini" :lyrics="lyrics" :deadline="deadline" :blocked="!!listening && effectBlocked" @restore="applyBackup" @check="checkVersion" @sleep="sleep" @cache="panel='';manage()" @close="panel=''" />
  <NowPlaying v-if="full" :theme="themeStyle" @lyric="loadOverlay" :key="(listening?'cloud':'local')+nowTrack.id" :track="nowTrack" :time="activeTime"
    :playing="activePlaying && visible" :screen="screen" :motion="motion" :can-seek="!listening || ['playing','paused'].includes(remoteStatus)"
    @seek="seekTo" @notice="message" />
  <template v-if="screen">
    <div class="screen-tools">
      <button title="退出展示模式" @click="present"><Minimize2 :size="18"/>退出展示</button>
      <div class="style-buttons"><button v-for="(name,id) in styles" :key="id" :class="{current:themeStyle===id}" @click="themeStyle=id">{{name}}</button></div>
      <button title="音效" @click="effectMenu=!effectMenu"><SlidersVertical :size="17"/>{{effectBlocked && listening?'原声':presets[effect]}}</button>
    </div>
    <div class="screen-player">
      <button title="上一首" @click="step(-1)"><SkipBack fill="currentColor" :size="19"/></button>
      <button :title="activePlaying?'暂停':'播放'" @click="toggle"><Pause v-if="activePlaying" fill="currentColor"/><Play v-else fill="currentColor"/></button>
      <button title="下一首" @click="step(1)"><SkipForward fill="currentColor" :size="19"/></button>
    </div>
    <button v-if="listening && remoteError" class="screen-retry" @click="toggle">{{remoteError}} · 重试</button>
  </template>
  <footer v-show="!screen" :inert="cloud!=='closed' || !!modal">
    <div class="now">
      <button class="info" title="切换沉浸模式" @click="full=!full;drawer=false">
        <img v-if="listening?.cover" class="art photo" :src="listening.cover" referrerpolicy="no-referrer" alt="">
        <span v-else-if="listening" class="art missing"><Cloud/></span>
        <span v-else class="art" :style="art(current.cover)"></span>
        <span :title="nowTrack.title">{{nowTrack.title}}<small>{{nowTrack.artist}}</small></span>
      </button>
      <button v-if="listening" class="plain" title="网易云喜欢" :disabled="!!saving || accountBusy" @click="changeLike(listening)"><Heart :size="20" :class="{loved:likedIds.has(listening.id)}"/></button>
      <button v-else class="plain" title="喜欢当前歌曲" @click="like(current)"><Heart :size="20" :class="{loved:liked.includes(current.id)}"/></button>
    </div>
    <div class="player">
      <div class="buttons">
        <button class="mode-button" :class="{red:mode!=='ordered'}" :title="'播放模式 · '+activeMode.label" :aria-expanded="modeMenu" @click="modeMenu=!modeMenu;drawer=false">
          <component :is="activeMode.icon" :size="19"/>
        </button>
        <button title="上一首" @click="step(-1)"><SkipBack fill="currentColor"/></button>
        <button class="toggle" :title="listening && remoteStatus==='loading'?'取消加载':activePlaying?'暂停':'播放'" @click="toggle">
          <LoaderCircle v-if="listening && remoteStatus==='loading'" class="spinner" :size="22"/>
          <Pause v-else-if="activePlaying" fill="currentColor"/><Play v-else fill="currentColor"/>
        </button>
        <button title="下一首" @click="step(1)"><SkipForward fill="currentColor"/></button>
        <button title="播放队列" :class="{red:drawer}" @click="drawer=!drawer"><ListMusic :size="19"/></button>
      </div>
      <button v-if="listening && remoteStatus==='error'" class="play-error" :title="remoteError" @click="toggle">{{remoteError}} · 重试</button>
      <div v-else class="progress">{{clock(activeTime)}}<input type="range" aria-label="播放进度" min="0" :max="activeDuration||1" step="0.01" :value="activeTime" :disabled="!!listening && !['playing','paused'].includes(remoteStatus)" :style="{'--p':100*activeTime/(activeDuration||1)+'%'}" @input="seek">{{clock(activeDuration)}}</div>
    </div>
    <div class="extras">
      <button title="音效" :class="{red:effect!=='dry'&&!(listening&&effectBlocked)}" :aria-expanded="effectMenu" @click="effectMenu=!effectMenu;drawer=modeMenu=false"><SlidersVertical :size="18"/></button>
      <button title="静音" @click="muted=!muted"><VolumeX v-if="muted || !volume"/><Volume2 v-else/></button>
      <input type="range" aria-label="音量" min="0" max="1" step="0.01" v-model.number="volume" :style="{'--p':(muted?0:volume)*100+'%'}" @input="muted=false">
      <button title="切换沉浸模式" @click="full=!full;drawer=false"><Minimize2 v-if="full" :size="18"/><Maximize2 v-else :size="18"/></button>
      <button v-if="listening" title="停止在线播放" @click="stopOnline();drawer=false"><CircleStop :size="18"/></button>
    </div>
  </footer>
  <div v-if="effectMenu" class="veil mode-veil" @click.self="effectMenu=false">
    <div class="mode-menu effects-menu" role="group" aria-label="音效">
      <h3>音效</h3>
      <button v-for="(label,key) in presets" :key="key" :aria-pressed="key===effect" @click="chooseEffect(key)">
        <AudioLines :size="17"/>{{label}}<Check v-if="key===effect" :size="16"/>
      </button>
      <button @click="effectMenu=false;panel='音效'"><SlidersVertical :size="16"/>均衡器与定时</button>
      <small v-if="listening && effectBlocked">当前官网音频不支持音效，已用原声播放。</small>
    </div>
  </div>
  <div v-if="modeMenu" class="veil mode-veil" @click.self="modeMenu=false">
    <div class="mode-menu" role="group" aria-label="选择播放模式">
      <h3>播放模式</h3>
      <button v-for="entry in modes" :key="entry.id" :aria-pressed="mode===entry.id" @click="chooseMode(entry.id)">
        <component :is="entry.icon" :size="19"/>{{entry.label}}<Check v-if="mode===entry.id" :size="17"/>
      </button>
    </div>
  </div>
  <div v-if="drawer" class="veil" @click.self="drawer=false">
    <div class="drawer">
      <h3>播放队列 · {{activeQueue.length}}<button @click="drawer=false"><X/></button></h3>
      <VirtualRows :items="activeQueue" v-slot="{rows}">
      <button class="info" v-for="t in rows" :key="t.id" @click="'duration' in t?listen(t):play(t)">
        <span v-if="typeof t.cover==='number'" class="art" :style="art(t.cover)"></span>
        <img v-else-if="t.cover" :src="t.cover" class="art photo" alt="" loading="lazy" referrerpolicy="no-referrer">
        <span v-else class="art missing"><Cloud/></span>
        <span :class="{red:t.id===nowTrack.id}">{{t.title}}<small>{{t.artist}}</small></span>
        <AudioLines v-if="t.id===nowTrack.id" class="red"/>
      </button>
      </VirtualRows>
    </div>
  </div>
  <div class="veil dialog" v-if="modal" @click.self="modal=''">
    <form @submit.prevent="submitDialog">
      <h3>{{modal==='account'?'网易云账号':modal==='online'?'添加在线歌单':modal==='cache'?'缓存管理':modal==='cover'?'同步歌单封面':modal==='delete'?'移除音乐':modal==='add'?'加入歌单':'新建歌单'}}<button type="button" @click="modal=''"><X/></button></h3>
      <template v-if="modal==='account'">
        <div class="settings">
          <strong>{{user?.name}}</strong>
          <div class="meter"><span>{{user?.vip?.label || '会员信息暂不可用'}}</span><small v-if="user?.vip?.until">{{new Date(user.vip.until).toLocaleDateString('zh-CN')}} 到期</small></div>
          <p>{{accountError || (user?.favorites ? '云端喜欢 '+user.favorites.count+' 首 · 其他歌单 '+user.lists.length+' 个' : '喜欢列表暂不可用')}}</p>
          <button class="secondary" type="button" @click="reloadAccount(true)" :disabled="accountBusy">重新同步</button>
          <button type="button" @click="signOut">退出本机网易云账号</button>
        </div>
      </template>
      <template v-else-if="modal==='online'">
        <div class="settings">
          <p>粘贴网易云公开歌单的完整链接或数字 ID。这里会显示官网的封面、标题和简介，点击歌单查看曲目。</p>
          <input v-model="link" placeholder="歌单链接或数字 ID" required :disabled="pending">
          <p role="status">{{status}}</p>
          <button class="primary" :disabled="pending || !link.trim()">{{pending?'正在同步…':'添加到首页'}}</button>
        </div>
      </template>
      <template v-else-if="modal==='cache'">
        <div class="settings">
          <small>共鸣 · {{version}}</small>
          <div class="meter">网易云网页缓存<strong>{{cacheInfo ? (cacheInfo.bytes/1048576).toFixed(1)+' MB':'…'}}</strong></div>
          <p>清理网页和封面缓存，保留登录状态、歌单和本地音乐。启用自动清理时，缓存达到 256 MB 也会在空闲时清理。</p>
          <label>自动清理
            <select :disabled="pending" :value="cacheInfo?.days" @change="manage(Number(($event.target as HTMLSelectElement).value))">
              <option value="4">每 4 天</option><option value="5">每 5 天</option><option value="0">仅手动</option>
            </select>
          </label>
          <small v-if="cacheInfo?.last">上次清理 {{today(cacheInfo.last)}}</small>
          <small v-if="cacheInfo?.days">下次清理 {{today(cacheInfo.since+cacheInfo.days*86400000)}} 起，在关闭网易云页面后执行。</small>
          <p role="status">{{status}}</p>
          <button class="primary" type="button" :disabled="pending" @click="manage('clear')"><Trash2 :size="16"/>{{pending?'处理中…':'立即清理'}}</button>
        </div>
      </template>
      <template v-else-if="modal==='cover' && playlist">
        <div class="settings">
          <p>输入网易云公开歌单的完整链接或数字 ID，仅同步封面。每次启动后首次打开该歌单会更新，之后每天最多自动更新一次。</p>
          <input v-model="link" placeholder="歌单链接或数字 ID" required :disabled="pending">
          <p role="status">{{status}}</p>
          <div class="actions">
            <button type="button" v-if="playlist.cloudId" :disabled="pending" @click="playlist.cloudId=undefined;modal=''">取消绑定</button>
            <button class="primary" :disabled="pending || !link.trim()"><RefreshCw :class="{spinner:pending}" :size="16"/>{{pending?'同步中…':'立即同步'}}</button>
          </div>
        </div>
      </template>
      <template v-else-if="modal==='delete' && selected">
        <p>从本地资料库移除「{{selected.title}}」？电脑上的原文件会保留。</p>
        <button type="button" class="primary" @click="remove(selected)">确认移除</button>
      </template>
      <template v-else>
        <div v-if="modal==='add'" class="picker">
          <button type="button" v-for="p in playlists" :key="p.name" @click="editList(p)"><ListMusic/>{{p.name}}<Check class="red" v-if="p.ids.includes(selected!.id)"/></button>
        </div>
        <input v-model="newName" placeholder="输入新歌单名称" maxlength="30" required>
        <button class="primary" :disabled="!newName.trim() || playlists.some(p=>p.name===newName.trim())">{{selected?'创建并加入':'创建歌单'}}</button>
      </template>
    </form>
  </div>
  <div class="notice" v-if="notice">{{notice}}</div>
</div>
</template>
