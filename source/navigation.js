import * as T from 'three';

/** Circle-vs-AABB collision plus a sampled circular footprint against the walkable union. */
export function createWalkability({areas,getColliders,radius=.175,margin=.015}){
  const inside=(x,z)=>areas.some(a=>x>=a.x0-margin&&x<=a.x1+margin&&z>=a.z0-margin&&z<=a.z1+margin);
  function clear(x,z){
    if(!Number.isFinite(x)||!Number.isFinite(z)||!inside(x,z))return false;
    for(let i=0;i<12;i++){const a=i*Math.PI/6;if(!inside(x+Math.cos(a)*radius,z+Math.sin(a)*radius))return false;}
    for(const b of getColliders()){
      const dx=x-Math.max(b.x0,Math.min(x,b.x1)),dz=z-Math.max(b.z0,Math.min(z,b.z1));
      if(dx*dx+dz*dz<radius*radius)return false;
    }
    return true;
  }
  function move(x,z,dx,dz){
    const count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.045));
    let hitX=false,hitZ=false;
    for(let i=0;i<count;i++){
      const nx=x+dx/count;if(clear(nx,z))x=nx;else hitX=true;
      const nz=z+dz/count;if(clear(x,nz))z=nz;else hitZ=true;
    }
    return{x,z,hitX,hitZ};
  }
  return{clear,move,inside,radius};
}

/**
 * Owns only WASD / arrows / Shift / Escape / E / R.
 * The app owns all UI keys, rendering, reflection cameras, interactions and door geometry.
 * getColliders() must return current animated panel bounds together with static bounds.
 */
export function createNavigation({
  camera,domElement,areas,getColliders,elevation,
  spawn=new T.Vector3(.79,1.62,.47),spawnTarget=new T.Vector3(2.55,1.35,-3.85),
  onPause=()=>{},onActive=()=>{},onInteract=()=>{},onMessage=()=>{}
}){
  const walk=createWalkability({areas,getColliders});
  const keys=new Set(),listeners=[];
  const eu=new T.Euler(0,0,0,'YXZ'),direction=new T.Vector3(),right=new T.Vector3();
  let active=false,mode='idle',drag=false,yaw=0,pitch=0,vx=0,vz=0,discardMouse=0;
  let transitioning=null,seated=false,seatSpec=null,requestVersion=0,requestTimer=null,distance=0;
  const fade=document.createElement('div');
  fade.id='navigation-fade';
  Object.assign(fade.style,{position:'fixed',inset:'0',background:'#02050b',opacity:'0',pointerEvents:'none',zIndex:'80'});
  document.body.appendChild(fade);
  function listen(target,name,fn,options){target.addEventListener(name,fn,options);listeners.push(()=>target.removeEventListener(name,fn,options));}
  function sync(){eu.setFromQuaternion(camera.quaternion,'YXZ');yaw=eu.y;pitch=eu.x;}
  function applyAngles(){eu.set(pitch,yaw,0,'YXZ');camera.quaternion.setFromEuler(eu);}
  function clearMotion(){keys.clear();vx=vz=0;drag=false;}
  function freeNear(point){
    if(walk.clear(point.x,point.z))return point.clone();
    for(let r=.06;r<=.48;r+=.06)for(let a=0;a<16;a++){
      const p=point.clone();p.x+=r*Math.cos(a*Math.PI/8);p.z+=r*Math.sin(a*Math.PI/8);
      if(walk.clear(p.x,p.z)){p.y=elevation(p.x,p.z)+1.62;return p;}
    }
    return null;
  }
  function toVector(p){return p?.isVector3?p.clone():new T.Vector3(...p);}
  function poseQuaternion(position,target){
    const c=camera.clone();c.position.copy(position);c.lookAt(target);return c.quaternion.clone();
  }
  function announceActive(){onActive({mode,active});}
  function dragMode(){
    if(!active||mode==='drag')return;clearTimeout(requestTimer);mode='drag';discardMouse=0;sync();announceActive();
    onMessage('拖动鼠标观察，WASD 移动');
  }
  async function begin(){
    if(active)return;
    active=true;clearMotion();sync();mode='requesting';announceActive();
    const token=++requestVersion;
    if(!domElement.requestPointerLock){dragMode();return;}
    try{
      const request=domElement.requestPointerLock();
      if(request?.then)await request;
      if(token===requestVersion&&active&&document.pointerLockElement!==domElement){
        // Some browsers expose the legacy void-returning asynchronous API.
        requestTimer=setTimeout(()=>{if(token===requestVersion&&active&&mode==='requesting')dragMode();},600);
      }
    }catch{if(token===requestVersion&&active)dragMode();}
  }
  function pause(){
    const was=active;active=false;mode='idle';++requestVersion;clearTimeout(requestTimer);clearMotion();
    // A deliberate reset may be interrupted without leaving an opaque screen.
    if(transitioning?.kind==='reset'){transitioning=null;fade.style.opacity='0';}
    else if(transitioning){transitioning=null;sync();}
    if(document.pointerLockElement===domElement)document.exitPointerLock?.();
    if(was)onPause();
  }
  function reset({smooth=true}={}){
    const dest=freeNear(toVector(spawn));if(!dest){onMessage('入口暂时无法落脚');return false;}
    clearMotion();seated=false;seatSpec=null;
    const q=poseQuaternion(dest,toVector(spawnTarget));
    if(!smooth){camera.position.copy(dest);camera.quaternion.copy(q);sync();return true;}
    transitioning={kind:'reset',time:0,duration:.52,to:dest,q,switched:false};
    onMessage('返回入口');return true;
  }
  function animateTo(position,quaternion,duration=.72){
    vx=vz=0;
    transitioning={kind:'move',time:0,duration,from:camera.position.clone(),to:position.clone(),q0:camera.quaternion.clone(),q1:quaternion.clone()};
  }
  function sit(spec){
    if(seated)return stand();
    const p=toVector(spec.position),target=toVector(spec.target);
    const standPoint=freeNear(toVector(spec.stand));
    if(!standPoint){onMessage('座位前方暂时没有空间');return false;}
    seatSpec={position:p,target,stand:standPoint};seated=true;
    animateTo(p,poseQuaternion(p,target),.82);
    return true;
  }
  function stand(){
    if(!seated||!seatSpec)return false;
    const p=freeNear(seatSpec.stand);if(!p){onMessage('请等待前方通道空出');return false;}
    seated=false;
    animateTo(p,camera.quaternion,.62);return true;
  }
  listen(document,'pointerlockchange',()=>{
    if(document.pointerLockElement===domElement){
      if(!active){document.exitPointerLock?.();return;}
      clearTimeout(requestTimer);mode='locked';drag=false;discardMouse=2;sync();announceActive();
    }else if(mode==='locked')pause();
  });
  listen(document,'pointerlockerror',()=>{if(active&&mode==='requesting')dragMode();});
  listen(window,'blur',pause);
  listen(document,'visibilitychange',()=>{if(document.hidden)pause();});
  listen(window,'keydown',e=>{
    if(!active||e.ctrlKey||e.metaKey||e.altKey||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName||''))return;
    const codes=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Escape','KeyE','KeyR'];
    if(!codes.includes(e.code))return;
    e.preventDefault();keys.add(e.code);
    if(e.repeat)return;
    if(e.code==='Escape'){pause();return;}
    if(e.code==='KeyE'&&!transitioning)onInteract();
    if(e.code==='KeyR')reset();
  });
  listen(window,'keyup',e=>keys.delete(e.code));
  listen(domElement,'pointerdown',e=>{
    if(active&&mode==='drag'&&e.button===0){drag=true;domElement.setPointerCapture?.(e.pointerId);}
  });
  listen(window,'pointerup',()=>drag=false);
  listen(window,'pointercancel',()=>drag=false);
  listen(document,'mousemove',e=>{
    if(!active||transitioning)return;
    const locked=mode==='locked'&&document.pointerLockElement===domElement;
    const dragged=mode==='drag'&&drag;
    if(!locked&&!dragged)return;
    if(discardMouse>0){discardMouse--;return;}
    // Ignore OS cursor-warp spikes when focus or lock state changes.
    if(!Number.isFinite(e.movementX)||!Number.isFinite(e.movementY)||Math.abs(e.movementX)>420||Math.abs(e.movementY)>420)return;
    yaw-=e.movementX*.00165;pitch=T.MathUtils.clamp(pitch-e.movementY*.00165,-1.47,1.47);
    applyAngles();
  });
  function update(dt){
    dt=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.06));
    if(transitioning){
      const a=transitioning;a.time=Math.min(a.duration,a.time+dt);
      if(a.kind==='reset'){
        if(a.time<.22)fade.style.opacity=String(a.time/.22);
        else{
          if(!a.switched){camera.position.copy(a.to);camera.quaternion.copy(a.q);a.switched=true;sync();fade.style.opacity='1';}
          else fade.style.opacity=String(Math.max(0,1-(a.time-.22)/.30));
        }
      }else{
        const t=a.time/a.duration,k=t*t*t*(t*(t*6-15)+10);
        camera.position.lerpVectors(a.from,a.to,k);camera.quaternion.slerpQuaternions(a.q0,a.q1,k);
      }
      if(a.time>=a.duration){transitioning=null;fade.style.opacity='0';sync();}
      return state();
    }
    if(!active){vx=vz=0;return state();}
    const f=+keys.has('KeyW')-+keys.has('KeyS'),s=+keys.has('KeyD')-+keys.has('KeyA');
    if(seated&&(f||s)){stand();return state();}
    yaw+=(+keys.has('ArrowLeft')-+keys.has('ArrowRight'))*dt*1.25;
    pitch=T.MathUtils.clamp(pitch+(+keys.has('ArrowUp')-+keys.has('ArrowDown'))*dt,-1.47,1.47);
    applyAngles();
    if(seated)return state();
    direction.set(-Math.sin(yaw),0,-Math.cos(yaw));right.set(Math.cos(yaw),0,-Math.sin(yaw));
    const length=Math.max(1,Math.hypot(f,s)),speed=(keys.has('ShiftLeft')||keys.has('ShiftRight')?2.8:1.55)/length;
    const response=1-Math.exp(-16*dt);
    vx+=(speed*(direction.x*f+right.x*s)-vx)*response;
    vz+=(speed*(direction.z*f+right.z*s)-vz)*response;
    if(Math.abs(vx)<.0003)vx=0;if(Math.abs(vz)<.0003)vz=0;
    const result=walk.move(camera.position.x,camera.position.z,vx*dt,vz*dt);
    distance+=Math.hypot(result.x-camera.position.x,result.z-camera.position.z);
    camera.position.x=result.x;camera.position.z=result.z;
    if(result.hitX)vx=0;if(result.hitZ)vz=0;
    const eye=elevation(camera.position.x,camera.position.z)+1.62;
    camera.position.y+=(eye-camera.position.y)*(1-Math.exp(-24*dt));
    return state();
  }
  function state(){return{active,mode,seated,transitioning:!!transitioning,speed:Math.hypot(vx,vz),distance,position:camera.position.toArray(),yaw,pitch};}
  function dispose(){pause();listeners.splice(0).forEach(fn=>fn());fade.remove();}
  sync();
  return{begin,pause,update,reset,sit,stand,sync,clear:walk.clear,dispose,get state(){return state();}};
}
