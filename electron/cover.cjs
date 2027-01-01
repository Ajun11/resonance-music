// A user-provided link supplies only a numeric playlist ID. No arbitrary URL
// is fetched, and the public page never receives account credentials.
function playlistId(text) {
  if(typeof text !== 'string' || text.length>2048) return
  const match = text.trim().match(/^(?:https?:\/\/music\.163\.com\/(?:#\/)?(?:m\/)?playlist\?(?:[^#\s]*?&)?id=)?(\d{1,20})(?:&[^#\s]*)?$/i)
  return match?.[1]
}
async function readBytes(response, type, limit) {
  if(!response.ok || !type.test(response.headers.get('content-type')||'')) throw Error('unexpected format')
  const chunks=[]
  let size=0
  for await(const chunk of response.body) {
    size+=chunk.length
    if(size>limit) throw Error('response too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function getCover(session, text) {
  const id=playlistId(text)
  if(!id) return {error:'请输入网易云歌单的完整链接或数字 ID'}
  const options={credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(12000)}
  try {
    const url='https://music.163.com/playlist?id='+id
    const html=(await readBytes(await session.fetch(url, options),/^text\/html/i,4*1024*1024)).toString('utf8')
    const title=html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"]*)"/i)?.[1]?.slice(0,100)
    const description=html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"]*)"/i)?.[1]?.slice(0,200)
    const src=html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i)?.[1]
    if(!src) return {error:'官网没有返回公开封面，请检查歌单是否公开'}
    const cover=new URL(src)
    if(!/^p\d+\.music\.126\.net$/.test(cover.hostname) || cover.port || cover.username || cover.password ||
        !['https:','http:'].includes(cover.protocol) || !/\.(jpg|jpeg|png|webp)$/i.test(cover.pathname)) throw Error('unexpected image')
    cover.protocol='https:'
    cover.search='?param=180y180'
    const response=await session.fetch(cover.href,options)
    const image=await readBytes(response,/^image\/(?:jpe?g|png|webp)/i,512*1024)
    const mime=response.headers.get('content-type').split(';')[0].replace('image/jpg','image/jpeg')
    return {id,title,description,image:'data:'+mime+';base64,'+image.toString('base64')}
  } catch { return {error:'封面暂时无法更新，请检查链接或网络后重试'} }
}
module.exports={getCover,playlistId}
