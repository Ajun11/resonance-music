import {_electron as electron} from 'playwright-core'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
delete process.env.ELECTRON_RUN_AS_NODE
const dir=await mkdtemp(join(tmpdir(),'resonance-stage-'))
const app=await electron.launch({args:['--user-data-dir='+dir,'--mute-audio','.'],chromiumSandbox:true,timeout:15000})
try{
  const page=await app.firstWindow()
  page.setDefaultTimeout(15000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.waitForSelector('.hero')
  const id=process.env.STAGE_SONG || '2041026502'
  const song=process.env.CHECK_WEB?(await page.evaluate(id=>window.desktop.cloud.songs([id]),id))[0]:{title:'测试',artist:'本地',duration:60,id:'2041026502',cover:''}
  // Replace playback, profile and private lists with a test account and inert transport.
  await app.evaluate(({ipcMain,BrowserWindow},{song,live})=>{
    const lists=[{id:'321',cover:song.cover,title:'山间散步',owned:true,count:1},{id:'654',cover:song.cover,title:'雨夜电台',owned:false,count:1}]
    const account={id:'9',name:'测试账号',avatar:'',lists,favorites:null}
    for(const [name,run] of Object.entries({
      account:()=>account,
      detail:id=>({...lists.find(t=>t.id===id),ids:[song.id],first:[song]}),
      songs:()=>{throw Error('Unexpected repeated request')},
      listen:(_id,_volume,token)=>BrowserWindow.getAllWindows()[0].webContents.send('player-state',{token,playing:true,time:52,duration:song.duration}), player:()=>{},
      ...(!live?{lyrics:()=>({original:'[00:01]测试文本',translation:'',instrumental:false})}:{})
    })){
      ipcMain.removeHandler('cloud-'+name)
      ipcMain.handle('cloud-'+name,(_e,...args)=>({value:run(...args)}))
    }
  },{song,live:!!process.env.CHECK_WEB})
  await page.reload()
  await page.waitForSelector('.account-groups')
  assert.equal(await page.locator('.account-groups details').count(),2)
  for(const title of ['山间散步','雨夜电台']){
    await page.locator('.account-groups').getByText(title,{exact:true}).click()
    await page.waitForSelector('.cloud-rows .row')
    assert.equal(await page.innerText('.heading h1'),title)
  }
  await page.click('[title=同步网易云歌单]')
  await page.waitForSelector('.cloud-rows .row')
  await page.click('.cloud-rows .info')
  await page.click('.now .info')
  await page.waitForSelector('.words button',{timeout:22000})
  if(process.env.CHECK_WEB){
    await page.waitForFunction(()=>document.querySelector('.hd')?.naturalWidth>=1000,null,{timeout:35000})
    console.log('Cover width, line count',await page.evaluate(()=>[document.querySelector('.hd').naturalWidth,document.querySelectorAll('.words button').length]))
  }
  await page.waitForSelector('.immersive.running .words button.highlight')
  const bounds=()=>page.evaluate(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect()
    const center=s=>rect(s).left+rect(s).width/2
    return {
      width:innerWidth,
      right:innerWidth-rect('.windows').right,
      volumeEnd:innerWidth-rect('.extras button:last-child').right,
      playOffset:center('.toggle')-innerWidth/2,
      gap:rect('.words').left-rect('.sleeve').right
    }
  })
  const checkLayout=async()=>{
    const b=await bounds()
    assert.ok(b.right>=10 && b.right<=25 && Math.abs(b.volumeEnd-b.right)<1 && Math.abs(b.playOffset)<1 && b.gap>32,JSON.stringify(b))
    console.log('Stage geometry',b)
  }
  await checkLayout()
  const position=()=>page.locator('.sleeve').evaluate(e=>getComputedStyle(e).translate)
  const before=await position()
  await page.waitForTimeout(640)
  assert.notEqual(before,await position())
  if(process.env.CHECK_WEB && id==='2718855085'){
    const count=await page.locator('.words button small').count()
    assert.ok(count>0)
    console.log('Translated lines',count)
    const cdp=await page.context().newCDPSession(page)
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1300,height:870,deviceScaleFactor:2,mobile:false})
    await page.waitForTimeout(800)
    await checkLayout()
    assert.ok(await page.evaluate(()=>document.querySelector('.hd').naturalWidth>=document.querySelector('.sleeve').clientWidth*devicePixelRatio))
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await cdp.detach()
  }
  await page.keyboard.press('Escape')
  await page.click('[title=停止在线播放]')
  await page.click('aside .nav')
  await page.waitForSelector('.notice',{state:'detached'})
  await page.click('.hero button')
  await page.click('.now .info')
  const text=['码头的灯一盏盏醒来','有风从远处吹来','我在窗边等潮水','听见海鸥越过屋顶','一封信寄往明天','半城灯火倒映成海','最远的那颗星','在清晨之前落下来']
  await page.setInputFiles('.lyric-tools input',{name:'demo.lrc',mimeType:'text/plain',buffer:Buffer.from(text.map((s,i)=>'[00:'+String(i*2).padStart(2,'0')+'.00]'+s).join('\n'))})
  await page.waitForSelector('.words button.highlight')
  await page.locator('[aria-label=播放进度]').evaluate(e=>{e.value=8.15;e.dispatchEvent(new Event('input',{bubbles:true}))})
  await page.waitForFunction(()=>document.querySelector('.words button.highlight')?.textContent.includes('一封信'))
  await page.mouse.move(0,2)
  await page.waitForTimeout(670)
  assert.ok(await page.evaluate(()=>Math.abs(document.querySelector('footer').getBoundingClientRect().width-innerWidth)<1))
  await page.screenshot({path:'previews/lyrics.png'})
  await page.click('.toggle')
  await page.waitForSelector('.immersive:not(.running)')
  await page.locator('.words button').nth(3).click()
  await page.waitForFunction(()=>document.querySelector('.progress input').valueAsNumber===6)
  await page.click('.stage-motion')
  assert.equal(await page.locator('.still').count(),1)
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(930,650))
  await page.waitForTimeout(400)
  await checkLayout()
  assert.ok(await page.evaluate(()=>document.querySelector('.sleeve').getBoundingClientRect().right<document.querySelector('.words').getBoundingClientRect().left))
  assert.deepEqual(errors,[])
  console.log('Account list groups, first-page reuse, LRC, seek, pause and compact stage OK')
}finally{await app.close();await rm(dir,{recursive:true,force:true})}
