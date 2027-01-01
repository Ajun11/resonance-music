const fs = require('node:fs')
const DAY = 86400000
// Only the isolated NetEase HTTP cache is touched. Never clear cookies, local
// storage, IndexedDB or user files. Defer while the online view is open.
module.exports = function makeCache(session, file, active, clock = Date.now) {
  let config = {days: 5, since:clock(), last:0}
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if ([0,4,5].includes(parsed.days) && Number.isFinite(parsed.since) && Number.isFinite(parsed.last)) config=parsed
  } catch {}
  function save(next) {
    fs.writeFileSync(file+'.tmp', JSON.stringify(next), {mode:0o600})
    fs.renameSync(file+'.tmp',file)
    config=next
  }
  save(config)
  let running
  let lastSizeCheck=-Infinity
  async function maintain(){
    if(!config.days || active())return false
    if(clock()-config.since>=config.days*DAY)return clean()
    if(clock()-lastSizeCheck<1800000)return false
    lastSizeCheck=clock()
    const bytes=await session.getCacheSize()
    return config.days && bytes>=256*1024*1024 ? clean(true) : false
  }
  async function clean(force=false) {
    if(running) return running
    if(active() || (!force && (!config.days || clock()-config.since < config.days*DAY))) return false
    running=session.clearCache().then(()=>{
      const now=clock()
      save({...config,last:now,since:now})
      return true
    }).finally(()=>{running=undefined})
    return running
  }
  return {
    clean,maintain,
    wait:()=>running,
    async settings(action) {
      if([0,4,5].includes(action)) save({...config,days:action})
      if(action==='clear' && !(await clean(true))) throw Error('online view active')
      if(action!=='clear') await clean()
      return {...config,bytes:await session.getCacheSize()}
    }
  }
}
