const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const smooth=(a,b,v)=>{const x=clamp((v-a)/(b-a));return x*x*(3-2*x);};
const mix=(a,b,t)=>a+(b-a)*t;

/** Physical scene-aware targets, separated from AudioContext for repeatable checks. */
export function acousticTargets({position,forward={x:0,z:-1},doorOpen=1,active=true,hidden=false}){
  const p=Array.isArray(position)?{x:position[0],y:position[1],z:position[2]}:position;
  const x=p.x,z=p.z,open=clamp(doorOpen);
  const bedroom=x<-.02&&z>-1.42,kitchen=x>1.6&&z>.04,hall=x>=-.02&&x<1.6&&z>-.02;
  let outside=z<-5.38?1:0;
  if(x>2.72&&x<5.14)outside=1-smooth(-5.38,-4.70,z);
  const portalDistance=Math.hypot(x-3.95,z+5.04);
  const obstruction=bedroom?.22:kitchen?.43:hall?.38:1;
  const portalTransmission=(.065+.50*Math.pow(open,1.4))*Math.exp(-portalDistance/9)*obstruction;
  const surfOutside=.19+.24*smooth(5.2,21.3,-z);
  const surfInside=surfOutside*portalTransmission;
  const cutoffInside=(390+1550*open)*(bedroom?.56:kitchen?.72:hall?.65:1);
  const windInside=(.0018+.023*open)*Math.exp(-portalDistance/6)*obstruction;
  const source={x:mix(3.95,2.4,outside),z:mix(-5.05,-42,outside)};
  const dx=source.x-x,dz=source.z-z,d=Math.hypot(dx,dz)||1;
  const fl=Math.hypot(forward.x,forward.z)||1;
  const pan=clamp((dx*(-forward.z/fl)+dz*(forward.x/fl))/d,-1,1)*.54;
  const audible=hidden?0:active?1:.12;
  return{
    zone:outside>.98?'outdoors':bedroom?'bedroom':kitchen?'kitchen':hall?'hall':'living',
    outside,doorOpen:open,portalDistance,
    surfGain:mix(surfInside,surfOutside,outside)*audible,
    windGain:mix(windInside,.075+.025*smooth(7,21,-z),outside)*audible,
    surfCutoff:mix(cutoffInside,10500,outside),
    windCutoff:mix(330+open*950,6900,outside),
    surfPan:pan,windPan:-.14*(1-outside*.45),
    earlyReflection:(1-outside)*(.04+.025*open)*audible,
    audible
  };
}

function decode64(data){
  if(data instanceof ArrayBuffer)return data;
  if(ArrayBuffer.isView(data))return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
  if(typeof data!=='string')throw new Error('缺少环境录音资源');
  const raw=atob(data.includes(',')?data.slice(data.indexOf(',')+1):data),a=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i);
  return a.buffer;
}

/**
 * Assets: {surf: {data: base64, mime:'audio/ogg'}, wind:{data:base64, mime:'audio/ogg'}}.
 * Call start() only from a user gesture; update() cannot start or resume audio.
 * Sound comes from bundled CC0 field recordings; all processing stays offline.
 */
export function createAcoustics({assets,onChange=()=>{}}){
  let context=null,master=null,enabled=false,started=false,disposed=false,pending=null;
  let lastTargets=null,latest={position:{x:.79,y:1.62,z:.47},forward:{x:0,z:-1},doorOpen:1,active:false};
  const layers={},sources=[];
  function ramp(param,value,time=.25){
    if(!param||!context)return;
    // setTargetAtTime is continuous even when called each render frame.
    param.setTargetAtTime(value,context.currentTime,time);
  }
  async function initialise(){
    if(started)return;
    if(disposed)throw new Error('环境音已释放');
    if(!context){
      context=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'playback'});
      master=context.createGain();master.gain.value=0;
      const limiter=context.createDynamicsCompressor();
      limiter.threshold.value=-10;limiter.knee.value=18;limiter.ratio.value=3;limiter.attack.value=.012;limiter.release.value=.22;
      master.connect(limiter).connect(context.destination);
    }
    // Invoked synchronously within the click handler before the first await.
    await context.resume();
    if(pending)return pending;
    pending=(async()=>{
      const entries=await Promise.all(['surf','wind'].map(async name=>{
        const asset=assets[name];return[name,await context.decodeAudioData(decode64(asset?.data??asset))];
      }));
      if(disposed)return;
      for(const [name,buffer]of entries){
        const source=context.createBufferSource();source.buffer=buffer;source.loop=true;
        const filter=context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=800;filter.Q.value=.5;
        const highpass=context.createBiquadFilter();highpass.type='highpass';highpass.frequency.value=42;
        const gain=context.createGain();gain.gain.value=0;
        const pan=context.createStereoPanner();pan.pan.value=0;
        source.connect(highpass).connect(filter).connect(gain).connect(pan).connect(master);
        source.start(0,name==='wind'?Math.min(buffer.duration*.31,5.2):0);
        layers[name]={filter,gain,pan,duration:buffer.duration};sources.push(source);
      }
      started=true;update(latest);
    })();
    try{await pending;}finally{pending=null;}
  }
  async function start(){
    await initialise();
    if(disposed)return false;
    enabled=true;ramp(master.gain,1,.35);onChange(true,state());return true;
  }
  async function toggle(){
    if(!started)return start();
    enabled=!enabled;
    if(enabled&&context.state==='suspended')await context.resume();
    ramp(master.gain,enabled?1:0,.3);onChange(enabled,state());return enabled;
  }
  function update(input){
    latest={...latest,...input};lastTargets=acousticTargets({...latest,hidden:document.hidden});
    if(!started)return lastTargets;
    for(const name of ['surf','wind']){
      const layer=layers[name];
      ramp(layer.gain.gain,lastTargets[name+'Gain'],.42);
      ramp(layer.filter.frequency,lastTargets[name+'Cutoff'],.30);
      ramp(layer.pan.pan,lastTargets[name+'Pan'],.3);
    }
    return lastTargets;
  }
  function state(){
    return{started,enabled,contextState:context?.state??'not-started',targets:lastTargets,layers:Object.fromEntries(Object.entries(layers).map(([name,l])=>[name,{duration:l.duration,gain:l.gain.gain.value,cutoff:l.filter.frequency.value,pan:l.pan.pan.value}]))};
  }
  const visibility=()=>{if(started)update(latest);};
  document.addEventListener('visibilitychange',visibility);
  function dispose(){
    disposed=true;enabled=false;document.removeEventListener('visibilitychange',visibility);
    sources.forEach(s=>{try{s.stop();}catch{}s.disconnect();});
    context?.close();
  }
  return{start,toggle,update,dispose,get state(){return state();}};
}
