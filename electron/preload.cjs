const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  tool:(action,value)=>ipcRenderer.invoke('desktop-tool',action,value),
  state:data=>ipcRenderer.send('now',data),
  onSystem:callback=>ipcRenderer.on('system-control',(_,action,value)=>callback(action,value)),
  control: action => ipcRenderer.send('window-control', action),
  cache: action => ipcRenderer.invoke('cache-settings', action),
  cover: link => ipcRenderer.invoke('sync-cover', link),
  cloud: {
    ...Object.fromEntries(['account','detail','discover','songs','login','listen','player','effect','lyrics','similar','like','stop','logout'].map(name=>[
      name,async (...args)=>{
        const result=await ipcRenderer.invoke('cloud-'+name,...args)
        if(result.error) throw Error(result.error)
        return result.value
      }
    ])),
    onPlayback:callback=>ipcRenderer.on('player-state',(_event,state)=>callback(state)),
    onClose:callback=>ipcRenderer.on('cloud-closed',()=>callback())
  }
})
