<script setup lang="ts" generic="T">
import {ref,computed,onMounted,onBeforeUnmount,watch,nextTick} from 'vue'
const props=defineProps<{items:T[]}>()
const root=ref<HTMLElement>()
let parent:HTMLElement|null
let observer:ResizeObserver
const first=ref(0),count=ref(32)
const start=computed(()=>props.items.length>120?Math.min(first.value,Math.max(0,props.items.length-count.value)):0)
const end=computed(()=>props.items.length>120?Math.min(props.items.length,start.value+count.value):props.items.length)
function adjust(){
  if(!parent||!root.value)return
  first.value=Math.max(0,Math.floor((parent.getBoundingClientRect().top-root.value.getBoundingClientRect().top)/64)-6)
  count.value=Math.ceil(parent.clientHeight/64)+14
}
onMounted(()=>{
  parent=root.value!.closest('main,.drawer')
  if(!parent)return
  observer=new ResizeObserver(adjust)
  observer.observe(parent)
  parent.addEventListener('scroll',adjust,{passive:true})
  adjust()
})
watch(()=>props.items.length,()=>nextTick(adjust))
onBeforeUnmount(()=>{observer?.disconnect();parent?.removeEventListener('scroll',adjust)})
</script>
<template>
<div ref="root" :class="{virtual:items.length>120}" :style="{paddingTop:start*64+'px',paddingBottom:(items.length-end)*64+'px'}">
  <slot :rows="items.slice(start,end)"/>
</div>
</template>
<style>
.virtual>.row,.virtual>button.info{height:64px}
</style>
