// Sandboxed preload. Operate only the transport controls on the official song
// page. Never read stream URLs, cookies, or the site's internal application state.
const {ipcRenderer}=require('electron')
let id, started=false, requested=false, paused=false, finished=false
const {soundStage}=require('../src/effects.ts')
let mediaActive=false, timer, effect='dry', effectBlocked=false, effectAudio, applyEffect
function updateEffect(){
  effectBlocked=false
  const sound=media()
  // A cross-origin element without CORS becomes silent if attached to Web Audio.
  // Keep the site's original output intact when processing isn't available.
  if(!sound || !sound.crossOrigin){
    effectBlocked=effect!=='dry'
    return
  }
  if(effectAudio!==sound){
    if(effect==='dry')return
    effectAudio=sound
    applyEffect=soundStage(sound)
  }
  effectBlocked=!applyEffect(effect)
}
function refresh(){
  clearTimeout(timer)
  tick()
  if(!finished && (!started || !paused)) timer=setTimeout(refresh,started?320:130)
}
let level=1, lastTime=0, lastDuration=0, deadline=0, clickedAt=0
const find=selector=>document.querySelector(selector)
const button=()=>find('.btns .ply')
const media=()=>find('audio')
function seconds(text){
  return (text||'').trim().split(':').reduce((n,x)=>n*60+(Number(x)||0),0)
}
function post(extra={}){
  ipcRenderer.send('transport-state',{time:lastTime,duration:lastDuration,effectBlocked,playing:started&&!paused&&!finished,...extra})
}
function fail(error){
  if(finished) return
  finished=true
  post({error})
}
function drag(node,ratio,vertical=false){
  if(!node) return false
  const r=node.getBoundingClientRect()
  if(!r.width||!r.height) return false
  const options={bubbles:true,cancelable:true,view:window,
    clientX:r.x+r.width*(vertical?0.5:ratio),clientY:r.y+r.height*(vertical?1-ratio:0.5)}
  for(const type of ['mousedown','mousemove','mouseup','click']){
    node.dispatchEvent(new MouseEvent(type,options))
  }
  return true
}
function volume(){
  if(media()) media().volume=level
  else drag(find('.m-vol .vbg'),level,true)
}
function playState(){
  const sound=media()
  return sound ? !sound.paused : mediaActive || button()?.classList.contains('pas') || button()?.dataset.action==='pause'
}
function transport(play){
  const sound=media()
  if(playState()===play) return
  if(button()) button().click()
  else if(sound && !play) sound.pause()
}
function tick(){
  if(!id||finished) return
  let frame
  try {frame=find('#g_iframe')?.contentDocument} catch {}
  const now=Date.now()
  if(!requested){
    const play=frame?.querySelector('[data-res-action="play"][data-res-type="18"][data-res-id="'+id+'"]')
    if(play && button() && frame.readyState!=='loading'){
      requested=true
      clickedAt=now
      deadline=now+18000
      volume()
      play.click()
    } else if(now>deadline) fail('未能加载官网播放控件，请检查网络后重试')
    return
  }
  if(!started || now>deadline-15500){
    const dialog=[document,frame].flatMap(d=>d?[...d.querySelectorAll('.m-layer,.m-layer-w2,.m-toast,.m-tip,.m-msg,.m-notice')]:[])
      .filter(el=>el.getClientRects().length).map(el=>el.innerText).join(' ')
    if(/暂无版权|无版权|版权方要求|暂无音源|已下架/.test(dialog)) return fail('官网提示此版本暂不可播放，请尝试其他版本')
    if(/开通会员|开通VIP|购买专辑|付费播放|购买单曲/.test(dialog)) return fail('官网要求额外播放权限，请核对账号和歌曲版本')
    if(/请先登录|重新登录/.test(dialog)) return fail('官网要求重新登录，请在账号菜单中刷新登录状态')
    if(/仅限客户端|客户端内播放|客户端专享/.test(dialog)) return fail('官网提示此歌曲仅限客户端播放')
  }
  const sound=media()
  const times=(find('.m-pbar .time')?.textContent||'').split('/')
  const position=sound?.currentTime??seconds(times[0])
  const duration=Number.isFinite(sound?.duration)?sound.duration:seconds(times[1])
  const current=find('.words a[href*="song?id="]')?.getAttribute('href')?.match(/[?&]id=(\d+)/)?.[1]
  const playing=playState() || (!paused && position>lastTime)
  if(started && !paused && (sound?.ended || (current && current!==id) ||
    (lastDuration>0 && lastTime>=lastDuration-1.3 && (position<lastTime-1 || (!playing&&!paused))))){
    finished=true
    if(playing) transport(false)
    post({ended:true})
    return
  }
  if(current && current!==id) {
    if(now>deadline) fail('官网未能切换到选中的歌曲')
    return
  }
  if(!started && (playing || position>0) && now>clickedAt+150){
    started=true
    updateEffect()
    volume()
    if(paused) transport(false)
  }
  if(!paused && position>lastTime) deadline=now+18000
  if(!sound && !paused && started && position>lastTime) mediaActive=true
  if(!paused && now>deadline) return fail('官网播放未响应，请检查网络、会员状态或版本权限')
  if(sound?.error) return fail('官网音频加载失败，请重试')
  lastTime=position
  lastDuration=duration
  if(started) post({playing:!!playing && !paused})
}
ipcRenderer.on('transport',(_event,action,value)=>{
  if(action==='init'){
    id=value.id
    level=value.level
    deadline=Date.now()+20000
    effect=value.effect || 'dry'
    refresh()
  }
  if(action==='effect'){
    effect=value
    if(started){updateEffect();post()}
  }
  if(action==='media'){
    mediaActive=value
    if(id && requested && !paused && !finished) refresh()
  }
  if(action==='volume'){level=value;volume()}
  if(action==='seek' && lastDuration>0){
    lastTime=value*lastDuration
    if(media()) media().currentTime=lastTime
    else drag(find('.m-pbar .barbg'),value)
    deadline=Date.now()+18000
    post()
    if(!paused) refresh()
  }
  if(action==='pause'||action==='play'){
    paused=action==='pause'
    deadline=Date.now()+18000
    if(started) transport(!paused)
    post({playing:!!playState()&&!paused})
    if(paused && started) clearTimeout(timer)
    else refresh()
  }
})
