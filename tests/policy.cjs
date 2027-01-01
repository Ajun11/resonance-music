const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {tmpdir} = require('node:os')
const path = require('node:path')
const makeCache = require('../electron/cache.cjs')
const {playlistId} = require('../electron/cover.cjs')

test('defer during online use, survive restarts, combine simultaneous requests and support manual mode',async t=>{
  const dir = fs.mkdtempSync(path.join(tmpdir(),'resonance-policy-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  let count=0, now=1, active=true
  const day=86400000
  const session={clearCache:async()=>{count++}, getCacheSize:async()=>0}
  const open=()=>makeCache(session,path.join(dir,'config.json'),()=>active,()=>now)
  let cache=open()
  assert.equal((await cache.settings()).days,5)
  now+=4*day
  assert.equal(await cache.clean(),false)
  now+=day
  assert.equal(await cache.clean(),false)
  active=false
  cache=open()
  await Promise.all([cache.clean(),cache.clean(),cache.clean()])
  assert.equal(count,1)
  await cache.settings(4)
  now+=4*day
  assert.equal(await open().clean(),true)
  cache=open()
  await cache.settings(0)
  now+=99*day
  assert.equal(await open().clean(),false)
  await cache.settings('clear')
  assert.equal(count,3)
})
test('accept only public playlist links and IDs',()=>{
  for(const input of ['3778678','https://music.163.com/#/playlist?id=3778678&uid=123','https://music.163.com/playlist?id=3778678']) assert.equal(playlistId(input),'3778678')
  for(const input of ['https://example.com/playlist?id=1','https://music.163.com/song?id=2','file:///tmp/1','https://music.163.com.other.com/playlist?id=1']) assert.equal(playlistId(input),undefined)
})

const {createClient}=require('../electron/cloud.cjs')
test('cloud favorites use own type 5 playlist, preserve track order, verify changes and reject stale accounts',async()=>{
  let signedIn=false, acceptChange=true, writes=0
  let ids=[7,3]
  const client=createClient({async fetch(url,init){
    assert.equal(init.credentials,'include')
    const path=new URL(url).pathname
    const data={code:200}
    if(path==='/api/nuser/account/get') data.profile=signedIn?{userId:9,nickname:'test'}:null
    else if(path==='/api/user/playlist') data.playlist=[
      {id:30,userId:1,specialType:5},{id:31,userId:9,specialType:0},{id:32,userId:9,specialType:5}]
    else if(path==='/api/v6/playlist/detail'){
      assert.equal(new URL(url).searchParams.get('id'),'32')
      data.playlist={id:32,trackIds:ids.map(id=>({id}))}
    } else if(path==='/api/v3/song/detail') data.songs=[{id:3},{id:7}]
    else if(path==='/api/radio/like'){
      writes++
      assert.equal(init.method,'POST')
      const query=new URLSearchParams(init.body)
      const id=Number(query.get('trackId'))
      if(acceptChange) ids=query.get('like')==='true'?[id,...ids]:ids.filter(x=>x!==id)
    } else assert.fail(path)
    return {ok:true,json:async()=>data}
  }})
  assert.equal(await client.account(),null)
  signedIn=true
  const account=await client.account()
  assert.equal(account.favorites.id,'32')
  assert.deepEqual(account.favorites.ids,['7','3'])
  assert.deepEqual((await client.songs(['7','3'])).map(x=>x.id),['7','3'])
  await assert.rejects(client.like('8','3',false))
  assert.equal(writes,0)
  assert.deepEqual((await client.like('9','3',false)).favorites.ids,['7'])
  assert.deepEqual((await client.like('9','3',true)).favorites.ids,['3','7'])
  acceptChange=false
  await assert.rejects(client.like('9','3',false),/尚未确认/)
  await assert.rejects(client.detail('9&uid=777'))
})

test('membership labels follow the account, not the song restriction',()=>{
  const {membership}=require('../electron/cloud.cjs')
  assert.equal(membership({vipType:11},{}).label,'黑胶 VIP')
  assert.equal(membership({}, {vipType:110}).label,'黑胶 VIP')
  assert.equal(membership({vipType:0},{}, {associator:{expireTime:50}},100).label,'普通用户')
  assert.equal(membership({}, {}, {redPlus:{expireTime:200}},100).label,'黑胶 SVIP')
  assert.equal(membership({},{}).label,'会员信息暂不可用')
})

test('sync overlaps membership and list reads, handles pages and merges repeated queries',async()=>{
  let release
  const ready=new Promise(resolve=>release=resolve)
  let details=0
  const client=createClient({async fetch(url){
    const {pathname,searchParams}=new URL(url)
    const data={code:200}
    if(pathname.endsWith('/account/get')) data.profile={userId:8}
    else if(pathname.endsWith('/vip/info')) await ready
    else if(pathname.endsWith('/user/playlist')){
      const first=searchParams.get('offset')==='0'
      data.playlist=first?[{id:4,userId:8},{id:5,creator:{userId:9}}]:[{id:5,creator:{userId:9}},{id:6,userId:8}]
      data.more=first
      release()
    }else if(pathname.endsWith('/playlist/detail')){
      ++details
      data.playlist={id:4,trackIds:[{id:2}],tracks:[{id:2,name:'Test'}]}
    }else assert.fail(pathname)
    return {ok:true,json:async()=>data}
  }})
  const account=await client.account()
  assert.deepEqual(account.lists.map(t=>[t.id,t.owned]),[['4',true],['5',false],['6',true]])
  const [result]=await Promise.all([client.detail(4),client.detail('4')])
  assert.equal(details,1)
  assert.equal(result.first[0].id,'2')
})

test('favorites start before the next playlist page, a missing favorite does not hide other lists',async()=>{
  let requested=false
  const client=createClient({async fetch(url){
    const {pathname,searchParams}=new URL(url)
    let data={code:200}
    if(pathname.endsWith('/account/get')) data.profile={userId:10}
    if(pathname.endsWith('/playlist/detail')){
      requested=true
      data.code=404
    }
    if(pathname.endsWith('/user/playlist')){
      data.more=searchParams.get('offset')==='0'
      if(!data.more) assert.ok(requested)
      data.playlist=data.more?[{id:1,specialType:5,userId:10}]:[{id:2,userId:10}]
    }
    return {ok:true,json:async()=>data}
  }})
  const user=await client.account()
  assert.equal(user.favorites,null)
  assert.deepEqual(user.lists.map(p=>p.id),['2'])
})

test('HTTP size checks are throttled and honor active playback and manual mode',async t=>{
  const dir=fs.mkdtempSync(path.join(tmpdir(),'resonance-size-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  let now=0, active=true, sizes=0, cleans=0
  const cache=makeCache({
    async getCacheSize(){sizes++;return 256*1024*1024},
    async clearCache(){cleans++}
  },path.join(dir,'config.json'),()=>active,()=>now)
  assert.equal(await cache.maintain(),false)
  assert.equal(sizes,0)
  active=false
  await cache.maintain()
  await cache.maintain()
  assert.deepEqual([sizes,cleans],[1,1])
  await cache.settings(0)
  now+=10*86400000
  await cache.maintain()
  assert.equal(cleans,1)
})

test('reuse song metadata in order, only fetch misses, invalidate on reset',async()=>{
  const requests=[]
  const client=createClient({async fetch(url){
    const songs=JSON.parse(new URL(url).searchParams.get('c'))
    requests.push(songs.map(t=>t.id))
    return {ok:true,json:async()=>({code:200,songs})}
  }})
  await client.songs([3,5])
  const result=await client.songs([5,7,3,7])
  assert.deepEqual(result.map(s=>s.id),['5','7','3','7'])
  await client.songs([7])
  client.reset()
  await client.songs([3])
  assert.deepEqual(requests,[[3,5],[7],[3]])
})

test('unchanged private playlists reuse track details, but a new revision or refresh reads again',async()=>{
  let changes=100, reads=0
  const client=createClient({async fetch(url){
    const route=new URL(url).pathname
    const data={code:200}
    if(route.endsWith('/account/get'))data.profile={userId:1}
    if(route.endsWith('/user/playlist'))data.playlist=[{id:10,userId:1,specialType:5,trackUpdateTime:changes}]
    if(route.endsWith('playlist/detail')){reads++;data.playlist={id:10,trackIds:[{id:changes}]}}
    return {ok:true,json:async()=>data}
  }})
  await client.account()
  await client.account()
  assert.equal(reads,1)
  changes=101
  assert.deepEqual((await client.account()).favorites.ids,['101'])
  await client.account(true)
  assert.equal(reads,3)
  client.reset()
  await client.account()
  assert.equal(reads,4)
})

test('transient metadata errors retry once, failed writes never retry',async()=>{
  let reads=0,writes=0
  const client=createClient({async fetch(url,opts){
    if(opts.method==='POST'){writes++;throw Error('interrupted')}
    if(++reads===1)return {ok:false,status:503}
    return {ok:true,json:async()=>({code:200,profile:{userId:1}})}
  }})
  assert.equal((await client.profile()).id,'1')
  assert.equal(reads,2)
  await assert.rejects(client.like(1,2,true))
  assert.equal(writes,1)
})
test('word timing and fallback use only supplied text',()=>{
  const {timedLyrics}=require('../src/lyrics.ts')
  const data=timedLyrics('[00:02]春天','[00:02]Spring','[2000,1000](2000,500,0)春(2500,500,0)天')
  assert.equal(data[0].parts[1].at,2.5)
  assert.equal(data[0].translation,'Spring')
  assert.equal(timedLyrics('[00:02]春天','','')[0].text,'春天')
})
