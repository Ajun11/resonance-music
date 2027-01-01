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
    clean,
    wait:()=>running,
    async settings(action) {
      if([0,4,5].includes(action)) save({...config,days:action})
      if(action==='clear' && !(await clean(true))) throw Error('online view active')
      if(action!=='clear') await clean()
      return {...config,bytes:await session.getCacheSize()}
    }
  }
}
