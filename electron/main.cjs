const {app, BrowserWindow, WebContentsView, ipcMain, Menu, Tray, nativeImage} = require('electron')
const path = require('node:path')
const makeCache = require('./cache.cjs')
const {createClient,number} = require('./cloud.cjs')
const {getCover,playlistId} = require('./cover.cjs')
const {session} = require('electron')
const desktop=require('./desktop.cjs')
app.commandLine.appendSwitch('disable-features','HardwareMediaKeyHandling,MediaSessionService')
const partition = 'persist:music163'
let cache, onlineSession, client
function maintain() {
  cache.maintain().catch(() => console.warn('Cache maintenance deferred'))
}
ipcMain.handle('cache-settings',(event,action)=>local(event) ? cache.settings(action) : null)
ipcMain.handle('sync-cover',async(event,text)=>{
  if(!local(event))return null
  const id=playlistId(text)
  if(!id)return {error:'请输入网易云歌单的完整链接或数字 ID'}
  try {return await client.preview(id)}
  catch {return getCover(onlineSession,text)}
})
const icon = path.join(__dirname, '../dist/icon.png')
let win, music, tray, mode, token, silent=false
const local = event => event.sender === win?.webContents && event.senderFrame === win.webContents.mainFrame

function fit() {
  if (!music) return
  const [width,height]=win.getContentSize()
  if(mode==='login') {
    const w=Math.min(width-56,1020), h=Math.min(650,height-116)
    music.setBounds({x:Math.floor((width-w)/2),y:Math.floor((height-h)/2)+16,width:w,height:h})
  }
}
function closeMusic() {
  if (!music) return
  const view=music
  music=undefined
  if(mode==='login') win.contentView.removeChildView(view)
  if (!view.webContents.isDestroyed()) view.webContents.close({waitForBeforeUnload:false})
  maintain()
}
async function mount(kind,id,level=1,seq=0,effect='dry') {
  const url=kind==='login'
    ? 'https://music.163.com/#/login?targetUrl=https%3A%2F%2Fmusic.163.com%2Fst%2Fwebplayer'
    : 'https://music.163.com/#/song?id='+number(id)
  closeMusic()
  const view=new WebContentsView({webPreferences:{partition,sandbox:true,contextIsolation:true,nodeIntegration:false,
    ...(kind==='listen'?{preload:path.join(__dirname,'player.bundle.cjs'),backgroundThrottling:false}:{})}})
  token=seq
  music=view
  mode=kind
  const page=view.webContents
  if(kind==='listen'){
    view.setBounds({x:0,y:0,width:1100,height:750})
    silent=level===0
    page.setAudioMuted(true)
    for (const [name,active] of [['media-started-playing',true],['media-paused',false]]) {
      page.on(name,()=>{if(view===music) page.send('transport','media',active)})
    }
  }
  page.setWindowOpenHandler(()=>({action:'deny'}))
  function guard(event) {
    if(event.isMainFrame!==false && new URL(event.url).origin!=='https://music.163.com') event.preventDefault()
  }
  page.on('will-navigate',guard)
  page.on('will-redirect',guard)
  page.on('render-process-gone',()=>{
    if(music===view) {
      closeMusic()
      win.webContents.send('cloud-closed')
    }
  })
  try {
    await cache.wait()?.catch(()=>{})
    if(music!==view) return
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('页面加载超时')),25000)
      page.once('destroyed',()=>{clearTimeout(timer);resolve()})
      page.once('dom-ready',()=>{
        clearTimeout(timer)
        if (new URL(page.getURL()).origin==='https://music.163.com') resolve()
        else reject(Error('加载失败'))
      })
      page.loadURL(url).catch(error=>{
        if(error.code!=='ERR_ABORTED') {clearTimeout(timer);reject(Error('加载失败'))}
      })
    })
    if(music!==view) return
    if(kind==='login'){
      // Keep the official login frame visible, without the site's navigation
      // and second playback bar. Leave all sign-in controls inside the frame.
      await page.insertCSS('body:has(#g_iframe) #g_iframe{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;z-index:10000!important;background:white} body:has(#g_iframe) .g-btmbar{display:none!important}').catch(()=>{})
      if(music!==view) return
    }
    if(kind==='listen') {
      page.send('transport','init',{id:number(id),level:unit(level),effect})
      return
    }
    win.contentView.addChildView(view)
    fit()
    if(kind==='login') {
      let checking=false
      const check=setInterval(async()=>{
        if(checking || music!==view) return
        checking=true
        try {
          const user=await client.profile()
          if(user && music===view) {
            closeMusic()
            win.webContents.send('cloud-closed')
          }
        } catch {} finally {checking=false}
      },3000)
      page.once('destroyed',()=>clearInterval(check))
    }
  } catch (error) {
    if(music===view) {closeMusic();throw error}
  }
}
function unit(value){return Number.isFinite(value)?Math.max(0,Math.min(1,value)):0}
ipcMain.on('transport-state',(event,state)=>{
  if(mode!=='listen'||event.sender!==music?.webContents||event.senderFrame!==event.sender.mainFrame) return
  if(!Number.isFinite(state?.duration)||!Number.isFinite(state?.time))return
  const error=typeof state.error==='string'?state.error.slice(0,100):''
  const ended=!!state.ended
  if(state.playing && !error && !ended) event.sender.setAudioMuted(silent)
  win.webContents.send('player-state',{token,playing:!!state.playing,time:state.time,duration:state.duration,error,ended,effectBlocked:!!state.effectBlocked})
  if(error||ended) closeMusic()
})
const handlers={
  account:force=>client.account(force),
  detail:(id,force)=>client.detail(id,force),
  discover:(type,key)=>client.discover(type,key),
  songs:ids=>client.songs(ids),
  like:(uid,id,wanted)=>client.like(uid,id,wanted),
  login:()=>mount('login'),
  listen:(id,level,seq,effect)=>mount('listen',id,level,seq,effect),
  similar:id=>client.similar(id),
  lyrics:id=>client.lyrics(id),
  effect:(seq,value)=>{
    if(music && mode==='listen' && seq===token)
      music.webContents.send('transport','effect',value)
  },
  player:(seq,action,value)=>{
    if(!music || mode!=='listen'||seq!==token||!['play','pause','seek','volume'].includes(action)) return
    if(action==='volume'){
      silent=unit(value)===0
      if(silent) music.webContents.setAudioMuted(true)
    }
    music.webContents.send('transport',action,unit(value))
  },
  logout:async()=>{
    closeMusic()
    client.reset()
    await onlineSession.clearStorageData({storages:['cookies','localstorage','indexdb','serviceworkers','cachestorage']})
  },
  stop:()=>closeMusic()
}
for(const [name,run] of Object.entries(handlers)) {
  ipcMain.handle('cloud-'+name,async(event,...args)=>{
    if (!local(event)) throw Error('不允许的请求')
    try {return {value:await run(...args)}}
    catch(error) {
      return {error:/^[\u4e00-\u9fff]/.test(error.message)?error.message:'无法连接网易云音乐，请重试'}
    }
  })
}
ipcMain.on('window-control', (e, action) => {
  if (!local(e)) return
  switch (action) {
    case 'min': win.minimize(); break
    case 'max': win.isMaximized() ? win.unmaximize() : win.maximize(); break
    case 'close': win.close(); break
    case 'tray': win.hide(); break
  }
})

function show() {
  if (win?.isMinimized()) win.restore()
  win?.show()
  win?.focus()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', show)
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    onlineSession = session.fromPartition(partition)
    client=createClient(onlineSession)
    onlineSession.preconnect({url:'https://music.163.com',numSockets:3})
    onlineSession.setPermissionRequestHandler((_web,_permission,decide)=>decide(false))
    onlineSession.setPermissionCheckHandler(()=>false)
    onlineSession.on('will-download', event=>event.preventDefault())
    // Album images are requested by the desktop UI, not the website partition.
    const partitions=[onlineSession,session.defaultSession]
    const httpCache={
      async getCacheSize(){
        const sizes=await Promise.all(partitions.map(s=>s.getCacheSize()))
        return sizes.reduce((sum,n)=>sum+n,0)
      },
      async clearCache(){
        await Promise.all(partitions.map(s=>s.clearCache()))
        client.reset()
      }
    }
    cache=makeCache(httpCache,path.join(app.getPath('userData'),'cache-policy.json'),()=>!!music)
    maintain()
    setInterval(maintain, 30*60*1000).unref()
    win = new BrowserWindow({
      title: 'Resonance · 共鸣', icon, frame: false, width: 1300, height: 870, ...desktop.bounds(),
      minWidth: 930, minHeight: 650, backgroundColor: '#fafafa',
      webPreferences: {preload: path.join(__dirname,'preload.cjs'), contextIsolation:true, sandbox:true, nodeIntegration:false}
    })
    win.webContents.on('did-start-loading',closeMusic)
    win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
    win.webContents.on('will-navigate', e => e.preventDefault())
    win.webContents.on('before-input-event', (e,k) => {
      if (k.control && ['+','-','=','0'].includes(k.key)) e.preventDefault()
    })
    win.on('resize', fit)
    const sys=desktop.attach(win,local,show,client)
    win.on('close',e=>{if(!e.defaultPrevented)closeMusic()})
    win.on('closed', () => app.quit())
    tray = new Tray(nativeImage.createFromPath(icon).resize({width:24,height:24}))
    tray.setToolTip('Resonance · 共鸣')
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'显示播放器',click:show}, {label:'隐藏到托盘',click:()=>win.hide()},
      {label:'播放 / 暂停',click:()=>sys.command('toggle')},{label:'下一首',click:()=>sys.command('next')},
      {label:'迷你播放器',click:()=>sys.overlay('mini')},{label:'桌面歌词',click:()=>sys.overlay('lyrics')},
      {type:'separator'}, {label:'退出共鸣',click:()=>{sys.note('tray quit');app.quit()}}
    ]))
    tray.on('click',show)
    win.loadFile(path.join(__dirname,'../dist/index.html'))
  })
}
