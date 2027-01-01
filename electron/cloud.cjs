// Only predefined metadata requests use the official session. Account data is
// returned as small UI models. Session credentials never leave Electron.
const origin='https://music.163.com'
function number(value) {
  const id=String(value)
  if(!/^\d{1,20}$/.test(id)) throw Error('无效的网易云编号')
  return id
}
function picture(src,size=120) {
  if(!/^https?:\/\/p\d+\.music\.126\.net\/[\w\-=/+.]+\.(?:jpg|jpeg|png|webp)(?:\?.*)?$/i.test(src||'')) return ''
  return src.split('?')[0].replace(/^http:/,'https:')+'?param='+size+'y'+size
}
function summary(p,uid) {
  return {id:number(p.id),title:p.name,cover:picture(p.coverImgUrl,360),count:p.trackCount||0,
    owned:uid!=null && (p.userId!=null || p.creator?.userId!=null ? String(p.userId??p.creator.userId)===uid : p.subscribed===false)}
}
function membership(account,profile,info,now=Date.now()){
  const active=card=>card && (card.expireTime ? Number(card.expireTime)>now : card.isSign===true)
  const codes=[account?.vipType,profile?.vipType].filter(x=>x!=null).map(Number)
  const plus=active(info?.redPlus)
  const vinyl=active(info?.associator)
  const label=plus?'黑胶 SVIP':vinyl || codes.some(x=>x===11 || x===110)?'黑胶 VIP':
    active(info?.musicPackage)?'音乐包':codes.some(x=>x>0)?'VIP':codes.includes(0)?'普通用户':'会员信息暂不可用'
  const expiry=Number((plus?info.redPlus:vinyl?info.associator:null)?.expireTime)
  return {label,until:expiry>now?expiry:0}
}
function track(t,privilege) {
  return {id:number(t.id),title:t.name,fee:t.fee,unavailable:privilege?.st<0,artist:(t.ar||t.artists||[]).map(a=>a.name).join(' / '),
    album:t.al?.name||t.album?.name||'',cover:picture(t.al?.picUrl||t.album?.picUrl),artwork:picture(t.al?.picUrl||t.album?.picUrl,1200),duration:(t.dt||t.duration||0)/1000}
}
function createClient(session) {
  const pending=new Map()
  const texts=new Map()
  const metadata=new Map()
  let epoch=0,requests=0,hits=0,latency=0
  const snapshots=new Map(), revisions=new Map()
  function metrics(){return {requests,hits,latency}}
  function reset(){
    epoch++
    metadata.clear()
    snapshots.clear();revisions.clear()
    texts.clear()
    pending.clear()
  }
  function remember(rows,stamp){
    if(stamp!==epoch)return
    for(const song of rows){
      metadata.delete(song.id)
      metadata.set(song.id,{song,until:Date.now()+90000})
      if(metadata.size>200)metadata.delete(metadata.keys().next().value)
    }
  }
  function api(route,query={},post=false) {
    if(post){pending.clear();snapshots.clear();return request(route,query,true)}
    const key=route+'?'+new URLSearchParams(query)
    if(pending.has(key)){hits++;return pending.get(key)}
    const promise=request(route,query,false).finally(()=>{
      if(pending.get(key)===promise)pending.delete(key)
    })
    pending.set(key,promise)
    return promise
  }
  async function request(route,query,post) {
    const params=new URLSearchParams(query)
    const started=Date.now()
    const attempt=async()=>{
      requests++
      return session.fetch(origin+'/api/'+route+(post?'':'?'+params),{
      credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),
      ...(post?{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:params.toString()}:{}),
    })
    }
    let response
    const stamp=epoch
    try{
      response=await attempt()
      if(!post && [502,503,504].includes(response.status))throw Error('retry')
    }catch(e){
      if(post || stamp!==epoch || Date.now()-started>=7000 || e.name==='AssertionError')throw e
      await new Promise(r=>setTimeout(r,450))
      if(stamp!==epoch) throw e
      response=await attempt()
    }
    latency=Date.now()-started
    if(!response.ok) throw Error('网易云服务暂不可用')
    const data=await response.json()
    if(data.code===301 || data.code===401) throw Error('请登录网易云音乐')
    if(data.code!==200) throw Error('网易云未接受该操作（'+data.code+'）')
    return data
  }
  async function identity(){
    const data=await api('nuser/account/get')
    if(!data.profile?.userId) return null
    return {user:{id:number(data.profile.userId),name:data.profile.nickname,avatar:picture(data.profile.avatarUrl)},
      account:data.account,profile:data.profile}
  }
  async function profile(){
    return (await identity())?.user??null
  }
  async function playlists(uid){
    const unique=new Map()
    let offset=0
    let favoriteId,likes
    while(true) {
      const response=await api('user/playlist',{uid,offset,limit:100})
      if(!Array.isArray(response.playlist)) throw Error('网易云未返回歌单')
      const before=unique.size
      for(const p of response.playlist) {
        const id=number(p.id)
        unique.set(id,p)
        const revision=p.trackUpdateTime||p.updateTime
        if(revision)revisions.set(id,[uid,revision,p.trackCount,p.name,p.coverImgUrl].join('|'))
        else revisions.delete(id)
        if(!favoriteId && p.specialType===5 && String(p.userId??p.creator?.userId)===uid){
          favoriteId=id
          // Don't block the first tracks on later pages of the account's playlists.
          likes=detail(id).catch(()=>null)
        }
      }
      if(!response.more || before===unique.size) break
      offset+=100
    }
    for(const id of revisions.keys())if(!unique.has(id))revisions.delete(id)
    if(favoriteId) unique.delete(favoriteId)
    return {lists:[...unique.values()].map(p=>summary(p,uid)),favorites:likes ? await likes : null}
  }
  function normalizeSongs(data,rows){
    const privileges=new Map((data.privileges||[]).map(p=>[p.id,p]))
    return rows.map(t=>track(t,privileges.get(t.id)))
  }
  async function detail(id,force=false){
    id=number(id)
    const revision=revisions.get(id)
    const cached=snapshots.get(id)
    if(!force && revision && cached?.revision===revision && cached.until>Date.now()){
      hits++
      return cached.data
    }
    const stamp=epoch
    const data=await api('v6/playlist/detail',{id:number(id),n:50,s:0})
    if(!data.playlist) throw Error('暂时无法访问这份歌单')
    const p=data.playlist
    const ids=(p.trackIds||p.tracks||[]).map(t=>number(t.id))
    const first=normalizeSongs(data,(p.tracks||[]).slice(0,50))
    remember(first,stamp)
    const item={...summary(p),ids,first}
    if(revision && epoch===stamp){
      snapshots.set(id,{data:item,revision,until:Date.now()+120000})
      if(snapshots.size>6)snapshots.delete(snapshots.keys().next().value)
    }
    return item
  }
  async function preview(id){
    const data=await api('v6/playlist/detail',{id:number(id),n:1,s:0})
    const p=data.playlist
    const image=picture(p?.coverImgUrl,480)
    if(!image) throw Error('封面暂不可用')
    return {id:number(p.id),image,title:p.name,description:p.description?.slice(0,200)}
  }
  async function account(force=false){
    if(force)snapshots.clear()
    const account=await identity()
    if(!account) return null
    const {user}=account
    const info=api('music-vip-membership/client/vip/info').catch(()=>null)
    const [vip,library]=await Promise.all([info,playlists(user.id)])
    return {...user,vip:membership(account.account,account.profile,vip?.data),...library}
  }
  async function songs(ids){
    if(!Array.isArray(ids)||ids.length>50) throw Error('请分批加载曲目')
    const ordered=ids.map(number)
    const map=new Map()
    const stamp=epoch
    for(const id of ordered){
      const hit=metadata.get(id)
      if(hit && hit.until>Date.now()){hits++;map.set(id,hit.song)}
    }
    const missing=[...new Set(ordered.filter(id=>!map.has(id)))]
    if(missing.length){
      const data=await api('v3/song/detail',{c:'['+missing.map(id=>'{"id":'+id+'}').join(',')+']'})
      const rows=normalizeSongs(data,data.songs)
      remember(rows,stamp)
      for(const song of rows)map.set(song.id,song)
    }
    return ordered.map(id=>map.get(id)).filter(Boolean)
  }
  async function like(uid,id,wanted){
    if(typeof wanted!=='boolean') throw Error('无效操作')
    const user=await profile()
    if(!user || user.id!==number(uid)) throw Error('账号已变化，请刷新')
    await api('radio/like',{trackId:number(id),like:String(wanted),alg:'itembased',time:'3'},true)
    const fresh=await account()
    if(!fresh?.favorites || fresh.id!==user.id || fresh.favorites.ids.includes(number(id))!==wanted)
      throw Error('尚未确认云端变更，请刷新「我喜欢的」')
    return fresh
  }
  async function similar(id){
    const data=await api('v1/discovery/simiSong',{songid:number(id),limit:8,offset:0})
    return (data.songs||[]).map(t=>track(t))
  }
  async function lyrics(id){
    id=number(id)
    const stamp=epoch
    const cached=texts.get(id)
    if(cached && Date.now()-cached.at<300000)return cached.value
    let data
    try{data=await api('song/lyric/v1',{id,lv:-1,tv:-1,kv:-1,yv:-1,ytv:-1})}catch{}
    if(!data?.lrc?.lyric && !data?.yrc?.lyric)data=await api('song/lyric',{id,lv:-1,tv:-1,kv:-1})
    const text=entry=>typeof entry?.lyric==='string' ? entry.lyric.slice(0,250000) : ''
    const value={original:text(data.lrc),words:text(data.yrc),translation:text(data.ytlrc)||text(data.tlyric),instrumental:!!data.nolyric}
    if(value.original && stamp===epoch){
      if(texts.size>=8)texts.delete(texts.keys().next().value)
      texts.set(id,{value,at:Date.now()})
    }
    return value
  }
  async function discover(kind,key){
    if(['song','album','artist'].includes(kind)){
      const q=typeof key==='string'?key.trim().slice(0,100):''
      if(!q)throw Error('请输入搜索内容')
      const data=await api('search/get/web',{s:q,type:{song:1,album:10,artist:100}[kind],limit:30,offset:0})
      const result=data.result||{}
      if(kind==='song')return {songs:await songs((result.songs||[]).map(t=>t.id))}
      const cards=(result[kind+'s']||[]).map(x=>({id:number(x.id),title:x.name,artist:x.artist?.name||'',cover:picture(x.picUrl||x.img1v1Url,240)}))
      return {cards}
    }
    let rows
    if(kind==='albumTracks'){
      const data=await api('album/'+number(key))
      rows=data.songs||data.album?.songs
    }else if(kind==='artistTracks'){
      rows=(await api('v1/artist/'+number(key))).hotSongs
    }else if(kind==='daily'){
      const data=await api('v3/discovery/recommend/songs',{}).catch(()=>api('v1/discovery/recommend/songs',{limit:30,offset:0}))
      rows=data.data?.dailySongs||data.recommend
    }else if(kind==='fm'){
      rows=(await api('v1/radio/get',{limit:10})).data
    }else throw Error('无效查询')
    if(!Array.isArray(rows)||!rows.length)throw Error('官网暂未返回曲目，请检查账号或稍后重试')
    return {songs:await songs(rows.slice(0,50).map(t=>t.id))}
  }
  return {profile,account,detail,songs,like,similar,lyrics,preview,reset,discover,metrics}
}
module.exports={createClient,number,picture,membership}
