const {app,ipcMain,BrowserWindow,screen,dialog,shell}=require('electron')
const fs=require('node:fs'), path=require('node:path')
const {spawn,execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)
const {createHash}=require('node:crypto')
const repo='Ajun11/resonance-music'
const cfg=()=>path.join(app.getPath('userData'),'desktop.json')
function read(){
  try{return JSON.parse(fs.readFileSync(cfg(),'utf8'))}catch{return {}}
}
function bounds(){
  const {rect}=read()
  if(rect && screen.getAllDisplays().some(({workArea:r})=>rect.x>=r.x-10 && rect.y>=r.y-10 && rect.x<r.x+r.width-100 && rect.y<r.y+r.height-80))return rect
  return {}
}
function newer(tag,current){
  if(!/^v\d+\.\d+\.\d+$/.test(tag))return false
  const old=current.split('.').map(Number)
  const diff=tag.slice(1).split('.').map((n,i)=>Number(n)-old[i])
  return (diff.find(n=>n!==0)??0)>0
}
async function gh(args,timeout=30000){
  return (await run('/usr/bin/gh',args,{timeout,env:{...process.env,GH_PROMPT_DISABLED:'1',GH_HOST:'github.com'}})).stdout
}
async function update(download){
  const info=JSON.parse(await gh(['api','repos/'+repo+'/releases/latest']))
  const tag=info.tag_name
  if(info.draft || info.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag))throw Error()
  if(!newer(tag,app.getVersion()))return {tag}
  if(!download)return {tag,available:true}
  const name='resonance-music_'+tag.slice(1)+'_amd64.deb'
  const asset=info.assets.find(a=>a.name===name && a.state==='uploaded')
  if(!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest))throw Error()
  const dir=fs.mkdtempSync(path.join(app.getPath('downloads'),'Resonance-'))
  const file=path.join(dir,name)
  try{
    await gh(['release','download',tag,'-R',repo,'-p',name,'-D',dir],600000)
    const hash=createHash('sha256')
    for await(const chunk of fs.createReadStream(file))hash.update(chunk)
    if('sha256:'+hash.digest('hex')!==asset.digest)throw Error()
    shell.showItemInFolder(file)
    return {tag,downloaded:true}
  }catch(e){fs.rmSync(file,{force:true});throw e}
}
function attach(win,local,show,client){
  const prefs=read()
  const testing=process.argv.includes('--mute-audio')
  const startup=path.join(app.getPath('appData'),'autostart','resonance-music.desktop')
  let startupMs=0,ready=false,quitting=false,bridge,last,timeout,started,checking
  const overlays={}
  function save(){
    if(!win.isFullScreen()&&!win.isMinimized())prefs.rect=win.getNormalBounds()
    fs.writeFileSync(cfg(),JSON.stringify(prefs),{mode:0o600})
  }
  function command(action,v){
    if(action==='raise')return show()
    if(action==='quit')return app.quit()
    if(action==='ready'){ready=true;return}
    if(!win.isDestroyed())win.webContents.send('system-control',action,v)
  }
  if(!testing || process.env.RESONANCE_TEST_MPRIS==='1'){
    bridge=spawn('/usr/bin/python3',['-I',path.join(__dirname,'mpris.py')],{stdio:['pipe','pipe','ignore']})
    bridge.on('error',()=>{ready=false})
    bridge.stdin.on('error',()=>{ready=false})
    bridge.on('exit',()=>{ready=false;bridge=null})
    require('node:readline').createInterface({input:bridge.stdout}).on('line',line=>{
      try{const [action,value]=JSON.parse(line);command(action,value)}catch{}
    })
  }
  win.on('enter-full-screen',()=>command('fullscreen',true))
  win.on('leave-full-screen',()=>command('fullscreen',false))
  function overlay(kind){
    const old=overlays[kind]
    if(old){old.close();return}
    const mini=kind==='mini'
    const r=screen.getDisplayMatching(win.getBounds()).workArea
    const width=Math.min(mini?390:820,r.width-40),height=mini?100:112
    const options=mini?{x:r.x+r.width-width-16,y:r.y+22}:{x:r.x+Math.round((r.width-width)/2),y:r.y+r.height-height-40}
    const w=new BrowserWindow({...options,width,height,show:false,frame:false,transparent:true,
      alwaysOnTop:true,resizable:false,skipTaskbar:true,hasShadow:false,
      webPreferences:{preload:path.join(__dirname,'overlay-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
    overlays[kind]=w
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    w.webContents.on('will-navigate',e=>e.preventDefault())
    w.on('closed',()=>{delete overlays[kind];command(kind, false)})
    w.once('ready-to-show',()=>{
      if(w.isDestroyed())return
      if(last) w.webContents.send('track',last)
      w.showInactive()
      command(kind,true)
      if(!mini && prefs.lock)w.setIgnoreMouseEvents(true)
    })
    w.loadFile(path.join(__dirname,'../dist/overlay.html'),{hash:kind})
  }
  ipcMain.on('overlay-action',(e,a)=>{
    const kind=Object.keys(overlays).find(k=>overlays[k].webContents===e.sender)
    if(!kind)return
    if(a==='close')overlays[kind].close()
    else if(['next','previous','toggle','raise'].includes(a))command(a)
  })
  ipcMain.on('now',(e,s)=>{
    if(!local(e))return
    last=s
    for(const w of Object.values(overlays))w.webContents.send('track',s)
    if(bridge?.stdin.writable && !bridge.stdin.writableNeedDrain)
      bridge.stdin.write(JSON.stringify({...s,line:undefined})+'\n')
  })
  ipcMain.handle('desktop-tool',async(e,action,value)=>{
    if(!local(e))return
    switch(action){
      case 'fullscreen':win.setFullScreen(value===true);break
      case 'metrics':{
        const all=app.getAppMetrics()
        return {startupMs,ram:Math.round(all.reduce((n,p)=>n+p.memory.workingSetSize,0)/1024),
          cpu:+all.reduce((n,p)=>n+p.cpu.percentCPUUsage,0).toFixed(1),ready, ...client.metrics()}
      }
      case 'prefs':return {tray:!!prefs.tray,startup:fs.existsSync(startup),lock:!!prefs.lock}
      case 'tray':prefs.tray=!!value;save();break
      case 'lock':prefs.lock=!!value;save();overlays.lyrics?.setIgnoreMouseEvents(!!value);break
      case 'startup':{
        if(testing)return false
        if(value){
          const quote=s=>'"'+s.replace(/["\\$]/g,'\\$&')+'"'
          const exe=quote(process.execPath)+(app.isPackaged?'':' '+quote(app.getAppPath()))
          fs.mkdirSync(path.dirname(startup),{recursive:true})
          fs.writeFileSync(startup,'[Desktop Entry]\nType=Application\nName=Resonance\nExec='+exe+'\nX-GNOME-Autostart-enabled=true\n')
        }else fs.rmSync(startup,{force:true})
        return fs.existsSync(startup)
      }
      case 'mini':case 'lyrics':overlay(action);break
      case 'sleep':{
        clearInterval(timeout)
        if(Number.isFinite(value)&&value>0&&value<=180){
          started=Date.now()+value*60000
          timeout=setInterval(()=>{
            const remain=started-Date.now()
            if(remain<=0){clearInterval(timeout);command('sleepEnd')}
            else if(remain<=15000)command('fade',remain/15000)
          },500)
        }
        break
      }
      case 'export':{
        if(typeof value!=='string'||value.length>4000000)return false
        const choice=await dialog.showSaveDialog(win,{defaultPath:'Resonance-settings.json',filters:[{name:'JSON',extensions:['json']}]})
        if(!choice.filePath)return false
        await fs.promises.writeFile(choice.filePath,value,{mode:0o600})
        return true
      }
      case 'check':case 'download':
        if(!checking)checking=update(action==='download').catch(()=>({error:'无法检查或下载更新，请确认 GitHub CLI 已登录并有仓库访问权限'})).finally(()=>{checking=null})
        return checking
    }
  })
  win.once('ready-to-show',()=>{startupMs=Math.round(process.uptime()*1000)})
  app.on('before-quit',()=>{quitting=true})
  win.on('close',e=>{
    if(startupMs)save()
    if(!quitting&&prefs.tray&&!testing){e.preventDefault();win.hide()}
  })
  win.on('closed',()=>{
    clearInterval(timeout)
    bridge?.kill()
    for(const w of Object.values(overlays))w.destroy()
  })
  return {command,overlay}
}
module.exports={attach,bounds,newer}
