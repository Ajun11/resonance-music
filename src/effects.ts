// All nodes belong to this player's output. No recording, system-wide filters or audio exports.
export const presets = {dry:'原声',space:'3D 环绕',room:'室内',live:'现场'}
export type Preset = keyof typeof presets
export type Mix={bands:number[],balance:number,normalize:boolean}
export type SoundChoice=Preset | (Mix & {preset:Preset})
export const frequencies=[31,62,125,250,500,1000,2000,4000,8000,16000]
export const curves:Record<string,number[]>={
  '平直':[0,0,0,0,0,0,0,0,0,0],'人声':[0,-2,-2,0,2,3,4,2,0,-1],
  '低音':[5,5,4,2,0,-1,-1,0,0,0],'古典':[2,2,1,0,-1,0,1,2,3,2],
  '摇滚':[4,3,1,-1,-2,0,2,3,4,3]
}
export function soundStage(audio:HTMLMediaElement){
  let context:AudioContext|undefined, source:MediaElementAudioSourceNode|undefined
  const nodes:AudioNode[]=[]
  function reset(){
    source?.disconnect()
    for(const node of nodes) node.disconnect()
    nodes.length=0
  }
  function select(choice:SoundChoice){
    const preset=typeof choice==='string'?choice:choice.preset
    if(!context && choice==='dry') return
    const ctx=context??=new AudioContext({latencyHint:'interactive'})
    const input=source??=ctx.createMediaElementSource(audio)
    reset()
    if(audio.paused) void ctx.suspend()
    else void ctx.resume()
    if(choice==='dry'){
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
    let tail:AudioNode=input
    if(typeof choice!=='string'){
      const {bands,balance,normalize}=choice
      tail=tail.connect(gain(10**(-Math.max(0,...bands)/20)))
      frequencies.forEach((f,i)=>{
        if(!bands[i])return
        const eq=node(ctx.createBiquadFilter())
        eq.type=i===0?'lowshelf':i===9?'highshelf':'peaking'
        eq.frequency.value=f
        eq.Q.value=1.25
        eq.gain.value=bands[i]
        tail=tail.connect(eq)
      })
      if(balance){
        const pan=node(ctx.createStereoPanner())
        pan.pan.value=balance
        tail=tail.connect(pan)
      }
      if(normalize){
        const comp=node(ctx.createDynamicsCompressor())
        comp.threshold.value=-18
        comp.ratio.value=3
        comp.knee.value=12
        comp.release.value=.35
        tail=tail.connect(comp).connect(gain(1.5))
      }
    }
    if(preset==='dry'){tail.connect(ctx.destination);return}
    tail.connect(bus)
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
  return (preset:SoundChoice)=>{
    try{select(preset); return true}
    catch{
      reset()
      if(source && context) source.connect(context.destination)
      else {void context?.close();context=undefined}
      return false
    }
  }
}
