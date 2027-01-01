const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const find=id=>document.getElementById(id)
  document.body.className=location.hash.slice(1)
  for(const button of document.querySelectorAll('button'))
    button.onclick=()=>ipcRenderer.send('overlay-action',button.dataset.action)
  ipcRenderer.on('track',(_,s)=>{
    find('title').textContent=s.title
    find('artist').textContent=s.artist
    find('line').textContent=s.line||s.title+'  ·  '+s.artist
    find('line').style.opacity=s.opacity
    find('toggle').textContent=s.playing?'Ⅱ':'▶'
    find('progress').style.width=Math.min(100,100*s.time/(s.duration||1))+'%'
    if(typeof s.cover==='string' && /^https:\/\/p\d+\.music\.126\.net\//.test(s.cover)){
      find('cover').style.background='center / cover url("'+s.cover+'")'
    }else{
      const i=Number(s.cover)||0
      find('cover').style.background='url(art/atlas.png) '+(i%3)*50+'% '+(i<3?50:100)+'% / 300% auto'
    }
  })
})
