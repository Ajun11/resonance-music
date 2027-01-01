// All nodes belong to this player's output. No recording, system-wide filters or audio exports.
export const presets = {dry:'原声',space:'3D 环绕',room:'室内',live:'现场'}
export type Preset = keyof typeof presets
export function soundStage(audio:HTMLMediaElement){
  let context:AudioContext|undefined, source:MediaElementAudioSourceNode|undefined
  const nodes:AudioNode[]=[]
  function reset(){
    source?.disconnect()
    for(const node of nodes) node.disconnect()
    nodes.length=0
  }
  function select(preset:Preset){
    if(!context && preset==='dry') return
    const ctx=context??=new AudioContext({latencyHint:'interactive'})
    const input=source??=ctx.createMediaElementSource(audio)
    reset()
    if(audio.paused) void ctx.suspend()
    else void ctx.resume()
    if(preset==='dry'){
      input.connect(ctx.destination)
      return
    }
    const node=<T extends AudioNode>(unit:T)=>{nodes.push(unit);return unit}
    const gain=(v:number)=>{const g=node(ctx.createGain());g.gain.value=v;return g}
    const delay=(seconds:number)=>{const d=node(ctx.createDelay(.2));d.delayTime.value=seconds;return d}
    const split=node(ctx.createChannelSplitter(2))
    const stereo=node(ctx.createChannelMerger(2))
    const bus=gain(1)
    bus.channelCount=2
    bus.channelCountMode='explicit'
    input.connect(bus)
    bus.connect(split)
    stereo.connect(ctx.destination)
    if(preset==='space'){
      // Quiet, delayed opposite-channel cues widen the stereo image on headphones.
      for(const i of [0,1]){
        split.connect(gain(.85),i).connect(stereo,0,i)
        split.connect(delay(i ? .009 : .013),i).connect(gain(-.14)).connect(stereo,0,1-i)
      }
      return
    }
    const live=preset==='live'
    bus.connect(gain(live ? .74 : .84)).connect(ctx.destination)
    for(const i of [0,1]){
      const echo=delay(live?[.071,.093][i]:[.019,.027][i])
      const damp=node(ctx.createBiquadFilter())
      damp.type='lowpass'
      damp.frequency.value=live?4800:6500
      damp.Q.value=-4
      split.connect(echo,i)
      echo.connect(damp)
      damp.connect(gain(live ? .48 : .24)).connect(echo)
      damp.connect(gain(live ? .13 : .11)).connect(stereo,0,1-i)
    }
  }
  audio.addEventListener('play',()=>{void context?.resume()})
  audio.addEventListener('pause',()=>{void context?.suspend()})
  return (preset:Preset)=>{
    try{select(preset); return true}
    catch{
      reset()
      if(source && context) source.connect(context.destination)
      else {void context?.close();context=undefined}
      return false
    }
  }
}
