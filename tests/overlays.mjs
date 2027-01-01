import {_electron as electron} from 'playwright-core'
import {mkdtemp,rm,readFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

delete process.env.ELECTRON_RUN_AS_NODE
const dir=await mkdtemp(join(tmpdir(),'resonance-overlay-'))
const exe=process.env.RESONANCE_TEST_EXE
const app=await electron.launch({executablePath:exe,args:['--user-data-dir='+dir,'--mute-audio',...(exe?[]:['.'])],chromiumSandbox:true,timeout:15000})
try{
 const page=await app.firstWindow()
 page.setDefaultTimeout(6000)
 const errors=[]
 const watch=w=>w.on('pageerror',e=>errors.push(e.message)).on('crash',()=>errors.push('renderer crash'))
 watch(page)
 app.on('window',watch)
 await page.waitForSelector('.hero')
 const tool=(name,value)=>page.evaluate(([n,v])=>window.desktop.tool(n,v),[name,value])
 const open=async kind=>{
   const pending=app.waitForEvent('window',{timeout:6000})
   await tool(kind)
   const w=await pending
   w.setDefaultTimeout(5000)
   await w.waitForSelector(kind==='mini'?'#title':'#line')
   return w
 }
 await page.click('.hero button')
 await page.waitForSelector('.toggle[title=暂停]')
 const mini=await open('mini')
 const lyrics=await open('lyrics')
 const position=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('#lyrics')).getPosition())
 const before=await position()
 const menu=lyrics.locator('#menu')
 const right=()=>lyrics.mouse.click(405,25,{button:'right'})
 assert.equal(await lyrics.evaluate(()=>getComputedStyle(document.querySelector('#line')).webkitAppRegion),'no-drag')
 await mkdir('previews',{recursive:true})
 for(let i=0;i<40;i++){
   await right()
   await menu.waitFor({state:'visible'})
   if(!i)await lyrics.screenshot({path:'previews/lyrics-menu.png'})
   await lyrics.keyboard.press('Escape')
   await menu.waitFor({state:'hidden'})
 }
 assert.deepEqual(await position(),before)
 assert.ok(await mini.locator('#toggle .pause').isVisible())
 await right()
 await tool('lock',true)
 await menu.waitFor({state:'hidden'})
 assert.equal((await tool('prefs')).lock,true)
 await tool('lock',false)
 await lyrics.mouse.move(405,25)
 await lyrics.mouse.down()
 await lyrics.mouse.move(430,10)
 await lyrics.mouse.up()
 await page.waitForTimeout(200)
 assert.notDeepEqual(await position(),before)
 await right()
 await menu.locator('[data-action=raise]').click()
 await menu.waitFor({state:'hidden'})
 await right()
 const closed=lyrics.waitForEvent('close')
 await menu.locator('[data-action=close]').click().catch(e=>{if(!lyrics.isClosed())throw e})
 await closed
 assert.ok(await mini.locator('#toggle .pause').isVisible())
 console.log('40 right clicks, Escape, lock/unlock, left drag, raise and close OK')
 await page.evaluate(()=>Promise.all(Array.from({length:100},()=>window.desktop.tool('lyrics'))))
 await page.waitForTimeout(250)
 assert.equal(app.windows().length,2)
 for(let i=0;i<4;i++){
   const w=await open('lyrics')
   const closed=w.waitForEvent('close')
   await tool('lyrics')
   await closed
 }
 const victim=await open('lyrics')
 const gone=victim.waitForEvent('close')
 await app.evaluate(({BrowserWindow})=>{
   const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('#lyrics'))
   w.emit('unresponsive')
 })
 await gone
 assert.match(await readFile(join(dir,'window-events.log'),'utf8'),/lyrics unresponsive/)
 const restored=await open('lyrics')
 assert.ok(await restored.isVisible('#line'))
 assert.equal(app.windows().length,3)
 assert.ok((await tool('metrics')).ram>0)
 assert.deepEqual(errors,[])
 console.log('100 toggles, reopen, simulated unresponsive lyrics recovery OK',await app.evaluate(({app})=>app.getVersion()))
}finally{await app.close();await rm(dir,{recursive:true,force:true})}
