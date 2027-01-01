import { _electron as electron } from 'playwright-core'
import { mkdir, mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
await mkdir('previews',{recursive:true})
const profile=await mkdtemp(join(tmpdir(),'resonance-transport-'))
delete process.env.ELECTRON_RUN_AS_NODE
const app=await electron.launch({args:['--user-data-dir='+profile,'--mute-audio','.'],chromiumSandbox:true,timeout:15000})
try{
 const page=await app.firstWindow()
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(10000)
 const file=(await readFile('public/music/0.mp3')).toString('base64')
 await app.evaluate(({session,ipcMain},data)=>{
   const cloud = session.fromPartition('persist:music163')
   // All addresses in the isolated test partition resolve to this local fixture.
   cloud.protocol.handle('https',()=>new Response(`<!doctype html><body>
     <div class="btns"><button class="ply" onclick="sound.paused?sound.play():sound.pause()">Toggle</button></div>
     <iframe id="g_iframe" srcdoc='<a data-res-action="play" data-res-id="41" data-res-type="18" onclick="parent.document.querySelector(&amp;quot;audio&amp;quot;).play()">Play</a>
       <a data-res-action="play" data-res-id="42" data-res-type="18" onclick="parent.document.querySelector(&amp;quot;audio&amp;quot;).play()">Play</a>
       <a data-res-action="play" data-res-id="43" data-res-type="18" onclick="parent.document.querySelector(&amp;quot;.m-layer&amp;quot;).hidden=false">Unavailable</a>'></iframe>
     <div hidden class="m-layer">版权方要求</div>
     <audio id="sound" src="data:audio/mpeg;base64,${data}"></audio>
   </body>`,{headers:{'Content-Type':'text/html; charset=utf-8'}}))
   const songs=['月海航线','灼热回声','这是一首用于验证很长的曲名是否能保持居中的测试音频'].map((title,i)=>({id:String(i+41),title,artist:'Resonance',album:'试听',duration:16,cover:'',fee:1}))
   const account={name:'测试账号',vip:{label:'黑胶 VIP',until:0},id:'8',avatar:'',lists:[],favorites:{ids:songs.map(s=>s.id),title:'我喜欢的音乐',count:3}}
   for(const [name,fn] of Object.entries({account:()=>account,songs:()=>songs,similar:()=>[songs[1]]})){
     ipcMain.removeHandler('cloud-'+name)
     ipcMain.handle('cloud-'+name,()=>({value:fn()}))
   }
 },file)
 await page.reload()
 await page.getByText('我喜欢的',{exact:true}).first().click()
 await page.waitForSelector('.vip')
 assert.equal(await page.innerText('.vip'),'黑胶 VIP')
 await page.click('.cloud-rows .row .info')
 await page.waitForSelector('.toggle[title=暂停]')
 await page.waitForFunction(()=>+document.querySelector('.progress input').value>0.2)
 assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].contentView.children.length),0)
 await page.click('.toggle')
 await page.waitForSelector('.toggle[title=播放]')
 await page.click('.extras [title=音效]')
 await page.locator('.effects-menu').getByText('现场',{exact:true}).click()
 await page.waitForSelector('.notice:text("当前官网音频不支持音效")')
 await page.click('.extras [title=音效]')
 await page.locator('.effects-menu').getByText('原声',{exact:true}).click()
 // Give the local fixture an explicit opt-in for the Web Audio branch.
 await app.evaluate(async({webContents})=>{
   const fixture=webContents.getAllWebContents().find(w=>w.getType()==='webview' || w.getURL().startsWith('https://music.163.com/'))
   await fixture.executeJavaScript("document.querySelector('audio').crossOrigin='anonymous'")
 })
 await page.click('.extras [title=音效]')
 await page.locator('.effects-menu').getByText('室内',{exact:true}).click()
 await page.waitForSelector('.extras [title=音效].red')
 await page.click('.extras [title=音效]')
 await page.locator('.effects-menu').getByText('原声',{exact:true}).click()
 await page.click('.mode-button')
 assert.equal(await page.locator('.mode-menu button').count(),6)
 await page.screenshot({path:'previews/modes.png'})
 await page.getByText('心动模式',{exact:true}).click()
 await page.click('[title=下一首]')
 await page.waitForSelector('.toggle[title=暂停]')
 assert.match(await page.innerText('.now'),/灼热/)
 await page.click('.mode-button')
 await page.getByText('单曲循环',{exact:true}).click()
 await page.locator('[aria-label=播放进度]').press('End')
 await page.waitForTimeout(1200)
 await page.waitForSelector('.toggle[title=暂停]')
 assert.match(await page.innerText('.now'),/灼热/)
 await page.click('.mode-button')
 await page.getByText('单曲播放',{exact:true}).click()
 await page.locator('[aria-label=播放进度]').press('End')
 await page.waitForSelector('.toggle[title=播放]')
 await page.click('.toggle')
 await page.waitForSelector('.toggle[title=暂停]')
 await page.click('[title=播放队列]')
 await page.locator('.drawer .info').last().click()
 await page.waitForSelector('.play-error')
 for(const [w,h] of [[1300,870],[930,650]]){
   await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setSize(w,h),[w,h])
   await page.waitForTimeout(300)
   const offset=await page.evaluate(()=>{ const rect=document.querySelector('.toggle').getBoundingClientRect();return Math.abs(rect.x+rect.width/2-window.innerWidth/2)})
   assert.ok(offset<1,'Play button must be centered: '+offset)
 }
 await page.click('[title=停止在线播放]')
 await page.click('[title=播放]')
 await page.waitForSelector('.toggle[title=暂停]')
 await page.click('.mode-button')
 await page.getByText('顺序播放',{exact:true}).click()
 await page.locator('[aria-label=播放进度]').press('End')
 await page.waitForFunction(()=>document.querySelector('.now').textContent.includes('灼热'))
 await page.click('.mode-button')
 await page.getByText('随机播放',{exact:true}).click()
 await page.click('[title=下一首]')
 assert.doesNotMatch(await page.innerText('.now'),/灼热/)
 await page.click('.mode-button')
 await page.getByText('列表循环',{exact:true}).click()
 await page.click('[title=播放队列]')
 await page.locator('.drawer .info').last().click()
 await page.keyboard.press('Escape')
 await page.waitForFunction(()=>document.querySelector('.now').textContent.includes('潮汐'))
 await page.waitForFunction(()=>+document.querySelector('.progress input').value>0.15)
 assert.match(await page.locator('.mode-button').getAttribute('title'),/列表循环/)
 await page.locator('[aria-label=播放进度]').press('End')
 await page.waitForTimeout(500)
 console.log('Loop status',await page.innerText('footer'), await page.locator('.toggle').getAttribute('title'))
 await page.waitForFunction(()=>document.querySelector('.now').textContent.includes('月海'))
 assert.deepEqual(errors,[])
 console.log('Unified toolbar, cloud fixture, transport, membership, loop, stop, error and centering OK')
}finally{await app.close();await rm(profile,{recursive:true,force:true})}
