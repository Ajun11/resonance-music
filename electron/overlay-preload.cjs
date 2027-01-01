const {ipcRenderer}=require('electron')

// Sample just the displayed tile, including for the six covers packed into the local atlas.
function palette(image, tile){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=12
  const ctx=canvas.getContext('2d')
  if(tile==null)ctx.drawImage(image,0,0,12,12)
  else{
    const side=image.naturalWidth/3
    ctx.drawImage(image,(tile%3)*side,(1+Math.floor(tile/3))*side,side,side,0,0,12,12)
  }
  const pixels=ctx.getImageData(0,0,12,12).data
  const sums=[[0,0,0,0],[0,0,0,0]]
  for(let i=0;i<pixels.length;i+=4){
    const [r,g,b]=pixels.subarray(i,i+3)
    const chroma=Math.max(r,g,b)-Math.min(r,g,b)
    const weight=(1+chroma/40)**2*pixels[i+3]/255
    const group=sums[i/4%12<6?0:1]
    for(let c=0;c<3;c++)group[c]+=pixels[i+c]*weight
    group[3]+=weight
  }
  return sums.map(([r,g,b,total],index)=>{
    if(!total)return ''
    const rgb=[r/total,g/total,b/total]
    const light=.213*rgb[0]+.715*rgb[1]+.072*rgb[2]
    const scale=Math.min(1.6,(index?44:78)/Math.max(1,light))
    return 'rgb('+rgb.map((x,c)=>Math.round(Math.max(0,Math.min(190,(light+(x-light)*1.35)*scale))+[10,10,16][c])).join(',')+')'
  })
}

window.addEventListener('DOMContentLoaded',()=>{
  const find=id=>document.getElementById(id)
  const mini=location.hash==='#mini'
  document.body.className=mini?'mini':'lyrics'
  const menu=find('menu')
  let drag
  function dismiss(){
    menu.hidden=true
    drag=null
  }
  // Keep right clicks in this document, away from native title-bar menus.
  window.addEventListener('contextmenu',e=>{
    e.preventDefault()
    drag=null
    if(mini || e.target.closest('button'))return
    menu.hidden=false
    menu.style.left=Math.max(4,Math.min(e.clientX,innerWidth-menu.offsetWidth-4))+'px'
    menu.style.top=Math.max(4,Math.min(e.clientY,innerHeight-menu.offsetHeight-4))+'px'
    menu.querySelector('button').focus({preventScroll:true})
  })
  window.addEventListener('blur',dismiss)
  window.addEventListener('keydown',e=>{if(e.key==='Escape')dismiss()})
  ipcRenderer.on('dismiss',dismiss)
  window.addEventListener('pointerdown',e=>{
    if(menu.contains(e.target))return
    dismiss()
    if(e.button!==0 || !e.isPrimary || e.target.closest('button'))return
    drag={id:e.pointerId,x:e.clientX,y:e.clientY}
    document.body.setPointerCapture(e.pointerId)
  })
  window.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId || e.buttons!==1)return
    ipcRenderer.send('overlay-move',Math.round(e.screenX-drag.x),Math.round(e.screenY-drag.y))
  })
  window.addEventListener('lostpointercapture',()=>{drag=null})
  for(const button of document.querySelectorAll('button'))
    button.onclick=()=>{
      dismiss()
      ipcRenderer.send('overlay-action',button.dataset.action)
    }
  let current,request
  function cover(value){
    if(current===value)return
    current=value
    if(request)request.onload=request.onerror=null
    request=null
    const box=find('box'),art=find('cover')
    function tint(colors=[],fallback=''){
      box.classList.toggle('has-art',!!fallback)
      box.style.setProperty('--art',fallback)
      box.style.setProperty('--left',colors[0]||'')
      box.style.setProperty('--right',colors[1]||'')
    }
    const tile=Number.isInteger(value)&&value>=0&&value<6?value:null
    const online=typeof value==='string' && /^https:\/\/p\d+\.music\.126\.net\/[\w./+=?&%-]+$/.test(value)
    if(tile===null&&!online){art.style.background='';tint();return}
    const image=request=new Image()
    image.referrerPolicy='no-referrer'
    if(online)image.crossOrigin='anonymous'
    const src=online?value:'art/atlas.png'
    const background=online?'center / cover url("'+value+'")':
      'url(art/atlas.png) '+(tile%3)*50+'% '+(tile<3?50:100)+'% / 300% auto'
    art.style.background=''
    const fallback=online?'url("'+value+'")':''
    image.onerror=()=>{
      if(image!==request)return
      // A CDN may allow display but not pixel access.
      if(online)art.style.background=background
      tint([],fallback)
    }
    image.onload=()=>{
      if(image!==request)return
      art.style.background=background
      try{tint(palette(image,tile))}catch{tint([],fallback)}
    }
    image.src=src
  }
  ipcRenderer.on('track',(_,s)=>{
    if(!mini){
      find('line').textContent=s.line||s.title+'  ·  '+s.artist
      find('line').style.opacity=s.opacity
      return
    }
    find('title').textContent=s.title
    find('artist').textContent=s.artist
    const toggle=find('toggle')
    toggle.dataset.playing=String(!!s.playing)
    toggle.title=s.playing?'暂停':'播放'
    toggle.setAttribute('aria-label',toggle.title)
    find('progress').style.width=Math.min(100,100*s.time/(s.duration||1))+'%'
    cover(s.cover)
  })
})
