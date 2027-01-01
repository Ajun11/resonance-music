<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import {Cloud,FileMusic,RefreshCw,LoaderCircle,Languages,LocateFixed} from 'lucide-vue-next'
import {art,type Track} from './library'
import type {Song} from './cloud'
import {parseLyrics,timedLyrics,lineAt,type TimedLine} from './lyrics'
const props=defineProps<{theme:string;track:Song|Track; time:number;playing:boolean;screen:boolean;motion:boolean;canSeek:boolean}>()
const emit=defineEmits<{lyric:[];seek:[seconds:number];notice:[message:string]}>()
const online='duration' in props.track
const file=ref<HTMLInputElement>()
const scroll=ref<HTMLDivElement>()
const artwork=ref('')
const hiRes=ref(false)
const low=typeof props.track.cover==='string'?props.track.cover:''
const cover='artwork' in props.track?props.track.artwork:''
// The artwork URL is a size-specific CDN variant. Try the original if resizing fails.
const originalCover=cover?.split('?')[0]
function fallbackCover(){
  artwork.value=artwork.value===low ? '' : (originalCover && artwork.value!==originalCover ? originalCover : low)
}
const background=computed(()=>low?{backgroundImage:'url("'+low+'")'}:{})
const lines=ref<TimedLine[]>([])
const error=ref('')
const loading=ref(false)
const translated=ref(true)
const browsing=ref(false)
const current=computed(()=>lineAt(lines.value,props.time))
const tint=ref('')
const stamp=ref('')
let ticker:number
watch(()=>props.screen&&props.theme==='clock',active=>{
  clearInterval(ticker)
  if(!active)return
  const update=()=>{stamp.value=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})}
  update()
  ticker=window.setInterval(update,10000)
},{immediate:true})
function color(){
  if(!low)return
  const img=new Image()
  img.crossOrigin='anonymous'
  img.referrerPolicy='no-referrer'
  img.onload=()=>{
    if(disposed)return
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=8
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(img,0,0,8,8)
    const pixels=ctx.getImageData(0,0,8,8).data
    let best=0
    for(let i=0;i<pixels.length;i+=4){
      const [r,g,b]=pixels.slice(i,i+3)
      const value=(Math.max(r,g,b)-Math.min(r,g,b))*(1-Math.abs((r+g+b)/765-.5))
      if(value>best){best=value;tint.value='rgb('+r+','+g+','+b+')'}
    }
  }
  img.src=low
}
const key='lrc-local:'+props.track.id
let observer:ResizeObserver|undefined
let timer=0
let disposed=false
function align(smooth=true){
  const host=scroll.value
  const row=host?.children[Math.max(0,current.value)] as HTMLElement|undefined
  if(!host || !row || browsing.value)return
  host.scrollTo({top:row.offsetTop+row.clientHeight/2-host.clientHeight*0.45,behavior:smooth&&props.motion?'smooth':'instant'})
}
function resume(){
  clearTimeout(timer)
  browsing.value=false
  align()
}
function browse(){
  browsing.value=true
  clearTimeout(timer)
  timer=window.setTimeout(resume,3800)
}
function jump(at:number){
  if(!props.canSeek){emit('notice','请先开始播放');return}
  emit('seek',at)
  nextTick(resume)
}
async function load(){
  if(!window.desktop || !online)return
  loading.value=true
  error.value=''
  try{
    const data=await window.desktop.cloud.lyrics(props.track.id)
    if(disposed)return
    lines.value=timedLyrics(data.original,data.translation,data.words)
    if(!lines.value.length)error.value=data.instrumental?'纯音乐':'暂无同步歌词'
  }catch{error.value='歌词加载失败'}
  finally{loading.value=false}
}
async function importLrc(){
  const item=file.value?.files?.[0]
  if(!item)return
  file.value!.value=''
  try{
    if(item.size>512000)throw Error()
    const text=await item.text()
    const rows=parseLyrics(text)
    if(!rows.length)throw Error()
    if(disposed)return
    lines.value=rows
    try {localStorage.setItem(key,text)}catch{emit('notice','本次可用，歌词未保存')}
    emit('lyric')
  }catch{emit('notice','请选择含时间戳的 LRC 文件（最大 500 KB）')}
}
watch(()=>props.screen,on=>{
  if(on)return
  if(online && !lines.value.length && !loading.value && !error.value) load()
  nextTick(()=>align(false))
})
watch(current,()=>{if(!props.screen)align()},{flush:'post'})
watch([lines,translated],()=>align(false),{flush:'post'})
onMounted(()=>{
  color()
  if(online){if(!props.screen)load()}
  else lines.value=parseLyrics(localStorage.getItem(key)||'')
  artwork.value=cover||low
  observer=new ResizeObserver(()=>align(false))
  if(scroll.value)observer.observe(scroll.value)
  nextTick(()=>align(false))
})
onBeforeUnmount(()=>{disposed=true;clearInterval(ticker);observer?.disconnect();clearTimeout(timer)})
</script>

<template>
<section class="immersive" :data-look="screen?theme:'lyrics'" :style="tint?{'--tone':tint}:{}" :class="{running:playing&&motion,still:!motion,exhibit:screen}">
  <div class="tint" aria-hidden="true"><div :style="background"></div><div :style="background"></div></div>
  <div class="stage-body">
    <time v-if="screen && theme==='clock'">{{stamp}}</time>
    <article class="record">
      <div class="sleeve">
        <span v-if="!online && typeof track.cover==='number'" class="art" :style="art(track.cover)"></span>
        <template v-else-if="artwork">
          <img v-if="low && !hiRes" class="low" :src="low" alt="" referrerpolicy="no-referrer">
          <img class="hd" :class="{loaded:hiRes}" :src="artwork" :alt="track.title+' 封面'" referrerpolicy="no-referrer" fetchpriority="high"
             @load="hiRes=true" @error="fallbackCover">
        </template>
        <Cloud v-else :size="78"/>
      </div>
      <div class="track-meta">
        <div><h1 :title="track.title">{{track.title}}</h1><p>{{track.artist}}</p></div>
        <div class="pulse" aria-hidden="true"><i v-for="n in 7" :key="n" :style="{'--n':n}"></i></div>
      </div>
    </article>
    <section v-if="!screen" class="lyrics-pane">
      <div class="words" ref="scroll" @wheel.passive="browse" @touchstart.passive="browse">
        <button v-for="(line,index) in lines" :key="line.at" :class="{highlight:index===current,near:Math.abs(index-current)<=1}"
          :aria-current="index===current?'true':undefined" @click="jump(line.at)">
          <span v-if="line.parts && index===current" class="word-line"><i v-for="(part,i) in line.parts" :key="i" :class="{lit:time>=part.at}">{{part.text}}</i></span>
          <span v-else>{{line.text}}</span>
          <small v-if="translated && line.translation">{{line.translation}}</small>
        </button>
      </div>
      <div v-if="!lines.length" class="no-lines">
        <LoaderCircle v-if="loading" class="spinner" :size="30"/>
        <div v-else class="waves" aria-hidden="true"><i v-for="n in 39" :key="n" :style="{'--n':n,'--wave':Math.abs(Math.sin(n*1.17)*Math.cos(n/6))}"></i></div>
        <b>{{loading?'正在同步歌词':online?error:('local' in track?'暂无本地歌词':'纯音乐')}}</b>
        <button v-if="online && !loading && error!=='纯音乐'" @click="load"><RefreshCw :size="15"/>重新加载</button>
      </div>
      <div class="lyric-tools">
        <button v-if="browsing" @click="resume"><LocateFixed :size="16"/>回到当前行</button>
        <button v-if="lines.some(l=>l.translation)" @click="translated=!translated"><Languages :size="16"/>{{translated?'隐藏翻译':'显示翻译'}}</button>
        <button v-if="!online" @click="file?.click()"><FileMusic :size="16"/>{{lines.length?'更换歌词':'导入 LRC 歌词'}}</button>
        <input type="file" hidden accept=".lrc" ref="file" @change="importLrc">
      </div>
    </section>
  </div>
</section>
</template>

<style scoped>
.immersive{position:absolute;inset:0 0 var(--bottom);z-index:3;overflow:hidden;isolation:isolate;background:var(--base);--size:min(34vw,51vh,570px)}
.tint{position:absolute;inset:0;pointer-events:none;z-index:-1;overflow:hidden;background:radial-gradient(ellipse at 15% 40%,color-mix(in srgb,var(--tone) 25%,var(--base)),var(--base) 80%)}
.tint div{position:absolute;inset:-12%;background:radial-gradient(ellipse at 65% 30%,var(--tone) 0,transparent 66%);background-size:cover;background-position:center;filter:blur(78px) saturate(1.55);opacity:.38;animation:drift 22s ease-in-out infinite alternate paused}
.tint div+div{animation-duration:31s;animation-direction:alternate-reverse;inset:-5% -8% 0 43%;opacity:.28}
.tint:after{content:"";position:absolute;inset:0;background:linear-gradient(120deg,transparent 10%,color-mix(in srgb,var(--base) 37%,transparent) 66%)}
.stage-body{max-width:1660px;width:86%;height:100%;padding-top:54px;margin:auto;display:grid;grid-template-columns:var(--size) minmax(0,1fr);align-items:center;gap:clamp(50px,8vw,150px)}
.record{min-width:0;animation:arrive .55s cubic-bezier(.2,.8,.2,1)}
.sleeve{position:relative;display:grid;place-items:center;aspect-ratio:1;border-radius:5.5%;isolation:isolate;background:var(--soft);box-shadow:0 25px 50px -12px #10122552,0 2px 10px #00000012;transform:scale(.947);transition:transform .75s cubic-bezier(.23,.7,.2,1),box-shadow .6s;animation:float-cover 4.5s ease-in-out infinite alternate paused}
.sleeve img,.sleeve .art{position:absolute;inset:0;border-radius:inherit;object-fit:cover;width:100%;height:100%}
.hd{opacity:0;transition:opacity .45s}
.hd.loaded{opacity:1}
.running .sleeve{animation-play-state:running;transform:scale(1);box-shadow:0 34px 70px -15px #10122570,0 3px 12px #0002}
.track-meta{display:flex;align-items:center;justify-content:space-between;gap:18px;margin:26px 4px 0}
.track-meta>div:first-child{min-width:0}
.track-meta h1,.track-meta p{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.track-meta h1{font-size:clamp(22px,2vw,34px);line-height:1.4;letter-spacing:-.5px}
.track-meta p{opacity:.64;font-size:clamp(15px,1.36vw,22px);margin-top:4px}
.pulse,.waves{display:flex;align-items:center;gap:3px;height:36px;opacity:.78}
.pulse i,.waves i{display:block;height:70%;width:3px;border-radius:6px;background:currentColor;animation:bounce .75s ease-in-out infinite alternate paused;animation-delay:calc(-.32s * var(--n));animation-duration:calc(.48s + .07s * var(--n))}
.pulse i:nth-child(odd){height:45%}
.pulse i:nth-child(4){height:100%}
.waves{height:105px;gap:4px}
.waves i{height:calc(10% + 90% * var(--wave));animation-duration:calc(.42s + .7s * var(--wave))}
.running .tint div,.running .pulse i,.running .waves i{animation-play-state:running}
.lyrics-pane{position:relative;height:86%;min-height:0}
.words{position:absolute;inset:0 0 42px;overflow-y:auto;scrollbar-width:none;mask-image:linear-gradient(transparent,#000 17%,#000 80%,transparent);overscroll-behavior:contain}
.words:before,.words:after{content:"";display:block;height:50%}
.words:after{height:60%}
.words button{width:100%;display:block;font-size:clamp(23px,2.28vw,42px);line-height:1.45;font-weight:700;letter-spacing:-.4px;text-align:left;white-space:pre-line;overflow-wrap:anywhere;opacity:.33;transform:scale(.87);transform-origin:left center;padding:clamp(8px,1.55vh,22px) 0;transition:opacity .48s,transform .52s cubic-bezier(.17,.7,.2,1)}
.words button.near{opacity:.52}
.words button.highlight,.words button:hover{opacity:1;transform:scale(1)}
.words small{font-size:.63em;line-height:1.5;display:block;white-space:normal;opacity:.78;color:inherit;margin-top:5px}
.lyric-tools,.no-lines{position:absolute;inset:auto 0 0;display:flex;justify-content:center;align-items:center;gap:12px}
.no-lines{inset:0 0 42px;flex-direction:column;gap:18px;opacity:.78;font-size:19px}
.lyric-tools button,.no-lines button{font-size:13px;padding:7px 14px;background:var(--soft);border-radius:20px}
.lyric-tools button:hover,.no-lines button:hover{background:var(--glass)}
@keyframes float-cover{from{translate:0 0}to{translate:0 -2.3%}}
@keyframes drift{0%{transform:translate(-4%,2%) scale(1.07) rotate(-8deg)}100%{transform:translate(8%,-6%) scale(1.32) rotate(26deg)}}
@keyframes bounce{from{transform:scaleY(.24)}to{transform:scaleY(1)}}
@keyframes arrive{from{transform:translateY(20px);opacity:0}to{transform:translateY(0);opacity:1}}
.still *{animation:none!important;transition:none!important}
@media(max-height:730px){.stage-body{padding-top:42px}.track-meta{margin-top:17px}.lyrics-pane{height:94%}}
.exhibit{inset:0;--size:min(62vh,66vw,850px);--base:#101013;--tone:#304764;color:#fff}
.exhibit .tint div{opacity:.58}
.exhibit .tint div+div{opacity:.37}
.exhibit .tint:after{background:linear-gradient(160deg,#04051026,#06061230 48%,#050510ad)}
.exhibit .stage-body{width:100%;padding:0;display:grid;place-items:center;grid-template-columns:1fr}
.exhibit .record{width:var(--size);position:relative}
.exhibit .sleeve{animation-name:showcase-float;box-shadow:0 4vh 10vh -2vh #0008,0 0 0 1px #ffffff1c}
.exhibit .track-meta{position:absolute;top:100%;margin:1.8vh 0 0;left:50%;transform:translateX(-50%);width:86vw;text-align:center;justify-content:center}
.exhibit .track-meta h1{font-size:clamp(18px,min(3.6vh,3.3vw),56px);line-height:1.25;letter-spacing:-.03em}
.exhibit .track-meta p{font-size:clamp(12px,2vh,30px);opacity:.78;margin-top:.4vh}
.exhibit .pulse{display:none}
@keyframes showcase-float{from{translate:0 .7%}to{translate:0 -.7%}}
[data-look=pure] .track-meta{display:none}
[data-look=clock] time{position:absolute;top:6vh;left:50%;transform:translateX(-50%);font:300 6.2vh/1.1 Arial;letter-spacing:-.05em}
[data-look=vinyl] .sleeve{border-radius:50%;background:repeating-radial-gradient(#171719 0 2px,#29282b 2px 3px,#18181a 3px 4px)}
[data-look=vinyl] .sleeve:after{content:"";position:absolute;width:4%;aspect-ratio:1;border:5px solid #fff3;background:#101014;border-radius:50%}
[data-look=vinyl] .sleeve img,[data-look=vinyl] .sleeve .art{inset:21%;width:58%;height:58%;animation:vinyl 23s linear infinite paused}
.running[data-look=vinyl] .sleeve img,.running[data-look=vinyl] .sleeve .art{animation-play-state:running}
@keyframes vinyl{to{rotate:1turn}}
.word-line i{font-style:normal;opacity:.42;transition:opacity .14s}
.word-line i.lit{opacity:1}
</style>
