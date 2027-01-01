import {_electron as electron} from 'playwright-core'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
delete process.env.ELECTRON_RUN_AS_NODE
const dir=await mkdtemp(join(tmpdir(),'resonance-showcase-'))
const app=await electron.launch({args:['--user-data-dir='+dir,'--mute-audio','.'],chromiumSandbox:true,timeout:15000})
try{
  const page=await app.firstWindow()
  page.setDefaultTimeout(6500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.waitForSelector('.hero')
  await page.addInitScript(()=>{
    const contexts=[]
    window.testAudio=contexts
    window.AudioContext=class extends AudioContext{
      constructor(...args){super(...args);contexts.push(this);this.delays=0}
      createDelay(...args){this.delays++;return super.createDelay(...args)}
    }
  })
  await page.reload()
  await page.bringToFront()
  await page.click('.hero button')
  await page.waitForSelector('.toggle[title=暂停]')
  assert.equal(await page.evaluate(()=>window.testAudio.length),0)
  for(const name of ['3D 环绕','室内','现场','原声']){
    await page.click('.extras [title=音效]')
    await page.locator('.effects-menu').getByText(name,{exact:true}).click()
    await page.waitForFunction(()=>window.testAudio[0]?.state==='running')
  }
  assert.deepEqual(await page.evaluate(()=>window.testAudio.map(c=>c.delays)),[6])
  await page.click('.toggle')
  await page.waitForFunction(()=>window.testAudio[0].state==='suspended')
  await page.click('.toggle')
  await page.click('.now .info')
  await page.click('.stage-show')
  await page.waitForSelector('.showcase .exhibit')
  // Isolate the idle interval from physical pointer motion on the test desktop.
  await page.evaluate(()=>{
    const stop=e=>e.stopImmediatePropagation()
    window.addEventListener('pointermove',stop,true)
    window.unlockMouse=()=>window.removeEventListener('pointermove',stop,true)
  })
  await page.waitForFunction(()=>document.querySelector('.showcase.quiet'),null,{timeout:9500,polling:200}).catch(async e=>{
    console.log(await page.evaluate(()=>[document.visibilityState,document.hasFocus(),document.querySelector('.app').className,!!document.querySelector('.showcase'),window.innerWidth,window.innerHeight]))
    console.log(errors)
    throw e
  })
  await page.waitForTimeout(550)
  const size=await page.evaluate(()=>{
    const r=document.querySelector('.sleeve').getBoundingClientRect()
    return [innerWidth,innerHeight,r.x+r.width/2-innerWidth/2,r.y+r.height/2-innerHeight/2,!!document.querySelector('.showcase'),getComputedStyle(document.querySelector('.screen-player')).opacity]
  })
  console.log('Fullscreen geometry and overlay',size)
  assert.ok(size[4] && Math.abs(size[2])<1 && Math.abs(size[3])<size[1]*.02 && size[5]==='0')
  assert.ok(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isFullScreen()))
  await mkdir('previews',{recursive:true})
  await page.screenshot({path:'previews/showcase.png'})
  await page.evaluate(()=>window.unlockMouse())
  await page.bringToFront()
  if(!await page.evaluate(()=>!!document.querySelector('.showcase'))){
    console.log('Desktop left fullscreen, re-entering for controls')
    await page.click('.stage-show')
  }
  await page.mouse.move(60,40)
  for(const name of ['时钟','黑胶','纯封面','经典']){
    await page.locator('.style-buttons').getByText(name,{exact:true}).click()
    if(name==='时钟')await page.waitForSelector('.exhibit time')
    if(name==='黑胶')await page.screenshot({path:'previews/vinyl.png'})
    if(name==='黑胶')assert.equal(await page.locator('.exhibit').getAttribute('data-look'),'vinyl')
    if(name==='纯封面')assert.ok(await page.locator('.track-meta').isHidden())
  }
  await page.click('.screen-player [title=下一首]')
  await page.waitForSelector('.exhibit.running')
  assert.match(await page.innerText('.track-meta'),/灼热/)
  await page.click('.screen-tools [title=音效]')
  await page.locator('.effects-menu').getByText('现场',{exact:true}).click()
  await page.keyboard.press('Escape')
  await page.waitForSelector('.lyrics-pane')
  assert.equal(await page.locator('.showcase').count(),0)
  await page.keyboard.press('F11')
  await page.waitForSelector('.exhibit')
  await page.click('[title=退出展示模式]')
  await page.waitForSelector('.lyrics-pane')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.hero')
  assert.equal(await page.locator('.immersive').count(),0)
  assert.deepEqual(errors,[])
  console.log('Showcase, presets, suspend/resume, next track and return OK')
}finally{await app.close();await rm(dir,{recursive:true,force:true})}
