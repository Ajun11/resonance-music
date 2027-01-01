import {_electron as electron} from 'playwright-core'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
delete process.env.ELECTRON_RUN_AS_NODE
const dir=await mkdtemp(join(tmpdir(),'resonance-native-'))
await mkdir('previews',{recursive:true})
const app=await electron.launch({args:['--user-data-dir='+dir,'--mute-audio','.'],chromiumSandbox:true,timeout:15000})
try{
 const page=await app.firstWindow()
 async function closeOverlay(win,selector){
   const closed=win.waitForEvent('close',{timeout:5000})
   await win.click(selector,{force:true}).catch(e=>{if(!win.isClosed())throw e})
   await closed
 }
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(9000)
 const text=(v)=>page.getByText(v,{exact:true}).first()
 await page.waitForSelector('.hero')
 await text('设置').click()
 await text('音效').click()
 await text('摇滚').click()
 assert.equal(await page.locator('.bands input').count(),10)
 await page.screenshot({path:'previews/equalizer.png'})
 await text('30 分钟').click()
 await page.waitForSelector('.panel :text("将在")')
 await page.locator('.panel').getByText('取消',{exact:true}).click()
 await text('性能').click()
 await page.waitForSelector('.figures')
 await page.click('[title=关闭设置]')
 await page.click('.hero button')
 await page.waitForSelector('.toggle[title=暂停]')
 if(process.env.RESONANCE_TEST_MPRIS){
  const bus=(method,...args)=>execFileSync('gdbus',['call','--session','--dest','org.mpris.MediaPlayer2.Resonance','--object-path','/org/mpris/MediaPlayer2','--method',method,...args]).toString()
  await page.waitForFunction(async()=> (await window.desktop.tool('metrics')).ready)
  bus('org.mpris.MediaPlayer2.Player.Pause')
  await page.waitForSelector('.toggle[title=播放]')
  bus('org.mpris.MediaPlayer2.Player.Play')
  await page.waitForSelector('.toggle[title=暂停]')
  assert.match(bus('org.freedesktop.DBus.Properties.Get','org.mpris.MediaPlayer2.Player','Metadata'),/月海航线/)
  console.log('MPRIS metadata and actions OK')
 }
 await page.click('[title=迷你播放器]')
 const overlay=async kind=>{
   for(let i=0;i<40;i++){
     const w=app.windows().find(w=>w.url().endsWith('#'+kind))
     if(w)return w
     await page.waitForTimeout(100)
   }
   throw Error('Missing '+kind)
 }
 const mini=await overlay('mini')
 await mini.waitForSelector('#title:text("月海航线")')
 mini.setDefaultTimeout(5000)
 const palette=()=>mini.evaluate(()=>['--left','--right'].map(key=>document.querySelector('#box').style.getPropertyValue(key)))
 await mini.waitForFunction(()=>document.querySelector('#box').style.getPropertyValue('--left'))
 const cool=await palette()
 const button=await mini.locator('#toggle').boundingBox()
 const bars=await mini.locator('#toggle .pause').boundingBox()
 for(const [axis,size] of [['x','width'],['y','height']])
   assert.ok(Math.abs(button[axis]+button[size]/2-bars[axis]-bars[size]/2)<.5)
 await mini.waitForTimeout(600)
 await mini.screenshot({path:'previews/mini.png'})
 await mini.click('#toggle',{button:'right'})
 assert.equal(await mini.getAttribute('#toggle','title'),'暂停')
 await mini.click('#toggle')
 await mini.waitForSelector('#toggle .play:visible')
 await mini.click('#toggle')
 await mini.waitForSelector('#toggle .pause:visible')
 await mini.click('[data-action=next]')
 await page.waitForSelector('.now :text("灼热回声")')
 await mini.waitForFunction(old=>{
   const color=document.querySelector('#box').style.getPropertyValue('--left')
   return color && color!==old
 },cool[0])
 console.log('Cover palettes',cool,await palette())
 await mini.waitForTimeout(600)
 await mini.screenshot({path:'previews/mini-warm.png'})
 await closeOverlay(mini,'[data-action=close]')
 await page.click('.now .info')
 await page.click('[title=桌面歌词]')
 const lyrics=await overlay('lyrics')
 await lyrics.waitForSelector('#line:text("灼热回声")')
 await closeOverlay(lyrics,'#exit')
 await page.keyboard.press('Escape')
 await page.waitForFunction(()=>+document.querySelector('.progress input').value>=1.3)
 await page.click('.toggle')
 await page.waitForTimeout(250)
 await page.reload()
 await page.waitForSelector('.now :text("灼热回声")')
 await page.waitForFunction(()=>+document.querySelector('.progress input').value>=1)
 await text('设置').click()
 await text('听歌统计').click()
 await page.waitForSelector('.panel :text("Afterglow")')
 await text('备份与更新').click()
 const cfg=JSON.stringify({app:'resonance',format:1,values:{dark:true,volume:.43}})
 await page.setInputFiles('.panel input[type=file]',{name:'settings.json',mimeType:'application/json',buffer:Buffer.from(cfg)})
 await text('确认恢复').click()
 await page.waitForSelector('.app.dark .hero')
 await page.waitForSelector('.preferences',{state:'detached'})
 assert.equal(+await page.inputValue('[aria-label=音量]'),.43)
 if(process.env.CHECK_WEB){
   const result=await page.evaluate(()=>window.desktop.cloud.discover('song','Peggy Gou'))
   assert.ok(result.songs.length>0)
   console.log('public search',result.songs.length)
 }
 await app.evaluate(({ipcMain})=>{
   const s=id=>({id:String(id),title:'行 '+id,artist:'测试',album:'示例',duration:60,cover:''})
   const data={id:'2',name:'测试',lists:[],favorites:{id:'1',ids:Array.from({length:1000},(_,i)=>String(i+1)),count:1000,title:'我喜欢的音乐'}}
   for(const [name,fn] of Object.entries({account:()=>data,songs:ids=>ids.map(s),discover:()=>({songs:[s(5)]})})){
     ipcMain.removeHandler('cloud-'+name)
     ipcMain.handle('cloud-'+name,(_,arg)=>({value:fn(arg)}))
   }
 })
 await page.reload()
 await text('我喜欢的').click()
 for(let i=1;i<20;i++)await page.click('.more')
 await page.waitForSelector('.list-tools :text("已读取 1000")')
 await page.evaluate(()=>document.querySelector('main').scrollTo(0,100000))
 await page.waitForSelector('.cloud-rows :text("行 1000")')
 assert.ok(await page.locator('.cloud-rows .row').count()<60)
 await page.fill('.search input','曲目')
 await page.keyboard.press('Enter')
 await page.waitForSelector('.discovery .row')
 await page.fill('.search input','')
 await text('网易云音乐').click()
 await text('每日推荐').click()
 await page.waitForSelector('.discovery .row')
 assert.deepEqual(errors,[])
 console.log('EQ, sleep, overlay, resume, stats, discovery and 1000-row list OK')
}finally{await app.close();await rm(dir,{recursive:true,force:true})}
