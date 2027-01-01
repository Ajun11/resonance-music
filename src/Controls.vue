<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref} from 'vue'
import {X,Headphones,Download,Monitor,SlidersVertical,ChartNoAxesColumn,Archive,RefreshCw} from 'lucide-vue-next'
import {version} from '../package.json'
import {curves,frequencies,type Mix} from './effects'
import {backup,validate,months,monthKey} from './session'
const props=defineProps<{initial:string; mini:boolean;lyrics:boolean;deadline:number;blocked:boolean;update:string}>()
const mix=defineModel<Mix>('mix',{required:true})
const opacity=defineModel<number>('opacity',{required:true})
const auto=defineModel<boolean>('auto',{required:true})
const preload=defineModel<boolean>('preload',{required:true})
const emit=defineEmits<{restore:[data:Record<string,unknown>];close:[];sleep:[n:number];check:[v:boolean];cache:[]}>()
const desktop=window.desktop!
const tabs=[['音效',SlidersVertical],['桌面',Monitor],['听歌统计',Headphones],['性能',ChartNoAxesColumn],['备份与更新',Archive]] as const
const tab=ref(props.initial)
const prefs=ref({tray:false,startup:false,lock:false})
const metrics=ref({startupMs:0,ram:0,cpu:0,requests:0,hits:0,latency:0,ready:false})
const status=ref('')
const file=ref<HTMLInputElement>()
const restore=ref<Record<string,unknown>>()
const download=defineModel<boolean>('download',{required:true})
const month=ref(monthKey())
const summary=computed(()=>months.value[month.value]||{seconds:0,plays:0,days:{},artists:{}})
const artists=computed(()=>Object.entries(summary.value.artists).sort((a,b)=>b[1]-a[1]).slice(0,5))
const minutes=(sec:number)=>Math.floor(sec/60)+' 分 '+Math.floor(sec%60)+' 秒'
const days=computed(()=>Array.from({length:new Date(+month.value.slice(0,4),+month.value.slice(5),0).getDate()},(_,i)=>summary.value.days[i+1]||0))
let timer:number
async function measure(){if(tab.value==='性能')metrics.value=await desktop.tool('metrics')}
onMounted(async()=>{
  prefs.value=await desktop.tool('prefs')
  measure()
  timer=window.setInterval(measure,2000)
})
onBeforeUnmount(()=>clearInterval(timer))
async function pref(key:'lock'|'tray'|'startup'){
  try{
    const value=!prefs.value[key]
    const result=await desktop.tool(key,value)
    prefs.value[key]=key==='startup'?!!result:value
  }catch{status.value='设置未生效，请检查桌面权限'}
}
async function save(){
  try{status.value=await desktop.tool('export',backup())?'配置已导出':''}catch{status.value='保存失败'}
}
async function load(){
  const f=file.value?.files?.[0]
  if(!f)return
  file.value!.value=''
  restore.value=undefined
  try{
    if(f.size>100000)throw Error()
    restore.value=validate(await f.text())
    status.value=''
  }catch{status.value='无法读取，请使用共鸣导出的配置文件'}
}
function commit(){
  if(!restore.value)return
  emit('restore',restore.value)
}
</script>
<template>
<div class="veil dialog preferences" @click.self="emit('close')">
<section class="panel">
  <nav><h2>共鸣</h2><small>版本 {{version}}</small>
    <button v-for="[title,icon] in tabs" :key="title" :class="{chosen:title===tab}" @click="tab=title;status='';measure()"><component :is="icon" :size="17"/>{{title}}</button>
  </nav>
  <article>
    <h2>{{tab}}<button title="关闭设置" @click="emit('close')"><X :size="20"/></button></h2>
    <template v-if="tab==='音效'">
      <h4>十段均衡器</h4>
      <div class="choices"><button v-for="(curve,name) in curves" :key="name" :class="{chosen:curve.every((v,i)=>mix.bands[i]===v)}" @click="mix.bands=[...curve]">{{name}}</button></div>
      <div class="bands">
        <label v-for="(f,i) in frequencies" :key="f">{{mix.bands[i]>0?'+':''}}{{mix.bands[i]}}<input type="range" min="-12" max="12" step="1" v-model.number="mix.bands[i]" :aria-label="f+' Hz'" @dblclick="mix.bands[i]=0">{{f>=1000?f/1000+'k':f}}</label>
      </div>
      <label class="setting">声道平衡 <button @click="mix.balance=0">居中</button> 左<input aria-label="声道平衡" type="range" min="-1" max="1" step=".01" v-model.number="mix.balance">右</label>
      <label class="setting">动态音量均衡<input type="checkbox" v-model="mix.normalize"></label>
      <small v-if="blocked">这首歌的官网播放器不支持音效，当前保留原声。</small>
      <h4>睡眠定时 · 最后 15 秒淡出</h4>
      <div class="choices"><button v-for="n in [15,30,60,90]" :key="n" @click="emit('sleep',n)">{{n}} 分钟</button><button v-if="deadline" @click="emit('sleep',0)">取消</button></div>
      <small v-if="deadline">将在 {{new Date(deadline).toLocaleTimeString()}} 暂停</small>
    </template>
    <template v-else-if="tab==='桌面'">
      <div class="setting">迷你播放器<button class="secondary" @click="desktop.tool('mini')">{{mini?'关闭':'打开'}}</button></div>
      <div class="setting">桌面歌词<button class="secondary" @click="desktop.tool('lyrics')">{{lyrics?'关闭':'打开'}}</button></div>
      <label class="setting">歌词不透明度<input aria-label="歌词不透明度" type="range" min=".25" max="1" step=".05" v-model.number="opacity">{{Math.round(opacity*100)}}%</label>
      <label class="setting">歌词鼠标穿透<input type="checkbox" :checked="prefs.lock" @change="pref('lock')"></label>
      <label class="setting">关闭主窗口时隐藏到托盘<input type="checkbox" :checked="prefs.tray" @change="pref('tray')"></label>
      <label class="setting">登录 Ubuntu 时启动<input type="checkbox" :checked="prefs.startup" @change="pref('startup')"></label>
      <p>可拖动迷你播放器和未锁定的歌词。点击迷你封面返回主窗口。</p>
    </template>
    <template v-else-if="tab==='听歌统计'">
      <select v-model="month"><option v-for="m in Array.from(new Set([monthKey(),...Object.keys(months)])).sort().reverse()" :key="m">{{m}}</option></select>
      <div class="figures"><b>{{minutes(summary.seconds)}}<small>本月聆听</small></b><b>{{summary.plays}} 次<small>播放次数</small></b></div>
      <div class="bars"><i v-for="(n,i) in days" :key="i" :title="(i+1)+' 日 · '+minutes(n)" :style="{height:Math.max(3,n/Math.max(...days,1)*100)+'%'}"></i></div>
      <h4>常听歌手</h4>
      <div class="setting" v-for="[artist,sec] in artists" :key="artist">{{artist.slice(1)}}<small>{{minutes(sec)}}</small></div>
      <p v-if="!artists.length">播放音乐后，这里会显示本机统计。</p>
      <small>统计保存在此设备，保留最近 12 个有记录的月份。</small>
    </template>
    <template v-else-if="tab==='性能'">
      <div class="figures"><b>{{metrics.cpu}}%<small>应用 CPU</small></b><b>{{metrics.ram}} MB<small>进程工作集总和</small></b></div>
      <div class="setting">窗口就绪耗时<span>{{metrics.startupMs}} ms</span></div>
      <div class="setting">Ubuntu 媒体控制<span>{{metrics.ready?'已连接':'未连接'}}</span></div>
      <div class="setting">本次元数据请求<span>{{metrics.requests}} 次</span></div>
      <div class="setting">复用数据与合并请求<span>{{metrics.hits}} 次</span></div>
      <div class="setting">最近请求耗时<span>{{metrics.latency}} ms</span></div>
      <label class="setting">提前加载下一首封面与歌词<input type="checkbox" v-model="preload"></label>
      <button class="secondary" @click="emit('cache')">缓存管理</button>
    </template>
    <template v-else>
      <h4>版本更新</h4>
      <label class="setting">启动时自动检查更新（每天一次）<input type="checkbox" v-model="auto"></label>
      <label v-if="auto" class="setting">自动下载并校验，安装前由我确认<input type="checkbox" v-model="download"></label>
      <div class="choices">
        <button @click="emit('check',false)"><RefreshCw :size="15"/>检查更新</button>
        <button v-if="update.startsWith('发现')" @click="emit('check',true)"><Download :size="15"/>下载并校验</button>
      </div>
      <p>{{update||'从你的 GitHub 私有仓库检查，需本机 GitHub CLI 已登录。'}}</p>
      <h4>本地配置</h4>
      <p>备份界面、音量、播放模式、均衡器和预加载偏好。账号凭据、听歌记录和音乐文件不在备份中。</p>
      <div class="choices"><button @click="save">导出配置</button><button @click="file?.click()">导入配置</button></div>
      <input hidden ref="file" type="file" accept=".json" @change="load">
      <div v-if="restore"><p>将应用备份中的界面和声音设置，当前曲目会继续播放。</p><button class="primary" @click="commit">确认恢复</button></div>
    </template>
    <p role="status">{{status}}</p>
  </article>
</section>
</div>
</template>
<style scoped>
.panel{display:grid;grid-template-columns:172px 1fr;width:min(780px,92vw);height:min(610px,90vh);background:var(--base);border:1px solid var(--line);border-radius:20px;overflow:hidden;box-shadow:0 32px 100px #0003}
.panel nav{background:var(--soft);padding:30px 14px}
.panel nav h2,.panel nav small{padding-left:12px}
.panel nav small{margin-bottom:24px}
.panel nav button{justify-content:start;gap:10px;width:100%;padding:12px;border-radius:10px;margin:5px 0}
.panel article{padding:28px 34px;min-width:0;overflow:auto}
.panel article h2,.setting,.figures{display:flex;align-items:center;justify-content:space-between;gap:14px}
.panel h2{margin:0 0 6px}
.panel h4{margin:23px 0 12px;font-size:14px}
.panel p{line-height:1.7;color:var(--muted);margin:15px 0}
.setting{min-height:54px;border-bottom:1px solid var(--line)}
.setting+button{margin-top:18px}
input,select{accent-color:var(--red)}
input[type=checkbox]{width:18px;height:18px}
input[type=range]{appearance:auto;max-width:180px}
.choices{display:flex;gap:8px;flex-wrap:wrap;margin:9px 0}
.choices button,select{padding:7px 14px;border:0;border-radius:20px;color:var(--fg);background:var(--soft)}
.panel button:hover{background-color:var(--line)}
.panel button.chosen{background:color-mix(in srgb,var(--red) 10%,transparent);color:var(--red)}
.bands{display:flex;justify-content:space-between;margin:18px 0;gap:6px}
.bands label{display:grid;text-align:center;place-items:center;gap:6px;font-size:12px;color:var(--muted)}
.bands input{writing-mode:vertical-lr;direction:rtl;height:112px;width:18px}
.figures{justify-content:start;margin:22px 0;gap:38px;font-size:24px}
.bars{display:flex;align-items:end;height:88px;gap:4px}
.bars i{background:var(--red);border-radius:6px;flex:1;opacity:.85}
</style>
