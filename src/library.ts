export interface Track {
  id: string
  title: string
  artist: string
  cover: number
  src: string
  length: number
  local?: boolean
  file?: File
}

export const demos: Track[] = [
  ['月海航线', 'Moonlit Passage'],
  ['灼热回声', 'Afterglow'],
  ['有风的山丘', 'Summer Hills'],
  ['紫色梦境', 'Iris'],
  ['城市留白', 'In Between'],
  ['潮汐之间', 'Rising Tide']
].map(([title, artist], cover) => ({
  id: String(cover), title, artist, cover, length: 16, src: './music/' + cover + '.mp3'
}))

export const tones = ['#255485','#dc5036','#54a894','#9879bb','#777484','#078797']
export function art(index:number) {
  return {backgroundPosition: (index % 3) * 50 + '% ' + (index < 3 ? 50 : 100) + '%'}
}

export function clock(n:number) {
  if (!Number.isFinite(n)) return '--:--'
  return Math.floor(n/60) + ':' + String(Math.floor(n % 60)).padStart(2,'0')
}

const library = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('resonance', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('tracks', {keyPath:'id'})
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

type Stored = Omit<Track,'src'> & {file:File}
async function transact<T>(cb:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db = await library
  return new Promise((resolve,reject) => {
    const tx = db.transaction('tracks','readwrite')
    const req = cb(tx.objectStore('tracks'))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
function hydrate({file, ...meta}:Stored):Track {
  return {...meta, file, src: ''}
}
export async function restore() {
  const all = await transact<Stored[]>(s => s.getAll())
  return all.map(hydrate)
}
export function erase(id:string) {
  return transact(s => s.delete(id))
}
export async function addFile(file: File) {
  const probe = new Audio()
  probe.preload = 'metadata'
  const url = URL.createObjectURL(file)
  try {
    await new Promise<void>((resolve,reject)=>{
      probe.onloadedmetadata = () => resolve()
      probe.onerror = () => reject(new Error('format'))
      probe.src = url
    })
    const name = file.name.replace(/\.[^.]+$/, '')
    const parts = name.split(' - ')
    const artist = parts.length>1 ? parts.shift()! : '本地音乐'
    const track:Stored = {
      id: [file.name,file.size,file.lastModified].join(':'), title:parts.join(' - '), artist, file,
      cover: file.size % 6, length: probe.duration, local:true
    }
    await transact(s=>s.put(track))
    return hydrate(track)
  } finally {
    URL.revokeObjectURL(url)
  }
}
