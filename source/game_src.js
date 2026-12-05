import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createNavigation} from './navigation.js';
import {createAcoustics} from './acoustics.js';
import {createNightEnvironment} from './environment.js';

const $=id=>document.getElementById(id);
const scene=new T.Scene();scene.background=new T.Color(0x050c18);
scene.fog=new T.FogExp2(0x091421,.0024);
const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',alpha:false});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);
renderer.toneMapping=T.AgXToneMapping;renderer.toneMappingExposure=1.10;renderer.outputColorSpace=T.SRGBColorSpace;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
renderer.domElement.setAttribute('aria-label','月夜海岸三维漫游画面');$('view').appendChild(renderer.domElement);
const cam=new T.PerspectiveCamera(64,innerWidth/innerHeight,.055,2400);
const spawn=new T.Vector3(.79,1.62,.47),spawnTarget=new T.Vector3(2.55,1.35,-3.85);
cam.position.copy(spawn);cam.lookAt(spawnTarget);
const forward=new T.Vector3(),targetDir=new T.Vector3();
const rt=new T.WebGLRenderTarget(innerWidth,innerHeight,{type:T.HalfFloatType,samples:4});
const composer=new EffectComposer(renderer,rt);composer.addPass(new RenderPass(scene,cam));
const bloom=new UnrealBloomPass(new T.Vector2(innerWidth,innerHeight),.14,.45,1.18);composer.addPass(bloom);composer.addPass(new OutputPass());composer.setSize(innerWidth,innerHeight);
const moonLight=new T.DirectionalLight(0xb1caff,.38);moonLight.target.position.set(2,0,-8);
moonLight.position.copy(new T.Vector3(.28,.25,-1).normalize().multiplyScalar(65)).add(moonLight.target.position);
moonLight.castShadow=true;moonLight.shadow.mapSize.set(3072,3072);
Object.assign(moonLight.shadow.camera,{left:-28,right:28,top:28,bottom:-28,near:.1,far:120});
moonLight.shadow.bias=-.00012;moonLight.shadow.normalBias=.018;
scene.add(moonLight,moonLight.target,new T.HemisphereLight(0x7196bd,0x252b36,.075));
const areas=[
 {name:'客厅',x0:0,x1:5.8,z0:-5.12,z1:0},
 {name:'玄关',x0:0,x1:1.6,z0:0,z1:3},
 {name:'餐厨',x0:1.55,x1:5.8,z0:0,z1:3},
 {name:'卧室 · 工作角',x0:-3.7,x1:0,z0:-1.25,z1:3},
 {name:'海风栈道',x0:.8,x1:5,z0:-8.19,z1:-5.05},
 {name:'月下露台',x0:-2.4,x1:8.2,z0:-12.34,z1:-8.12},
 {name:'下海坡道',x0:1.4,x1:4.4,z0:-18.04,z1:-12.26},
 {name:'星夜海岸',x0:-4.5,x1:10,z0:-21.38,z1:-17.96}
];
function elevation(x,z){const t=-z;return t<=12.3?0:t<18?-(t-12.3)/5.7:-1-(t-18)*.46/5.8;}
let boxes=[],loaded=false,quality=2,nav=null,audio=null,night=null,assetRoot=null;
let glassDoor=null,glassNow=0,glassTarget=0,screenOn=false,laptopOn=true,tvReflector=null,mirror=null,screen=null,screenTex=null;
let firstEntry=true,photoPending=false,frameTime=0,mapVisible=false,hud=true,showFps=false;
const reflectionSurfaces=[],indoorMaterials=new Map(),lightmaps=new Map(),laptopMaterials=[];
let toastTimer;
function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2200);}
function status(text,percent){$('loading').textContent=text;$('loaderbar').style.width=percent+'%';}
function bytes64(str){const raw=atob(str),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes.buffer;}
async function texture64(data,mime='image/jpeg',color=true){
 const url=URL.createObjectURL(new Blob([bytes64(data)],{type:mime}));
 try{const tex=await new T.TextureLoader().loadAsync(url);tex.colorSpace=color?T.SRGBColorSpace:T.NoColorSpace;configureTexture(tex);return tex;}finally{URL.revokeObjectURL(url);}
}
function configureTexture(tex){if(!tex)return;tex.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;}
function groupName(o){for(let p=o;p;p=p.parent){for(const key of lightmaps.keys()){if(p.name===key||p.name.startsWith(key+'_'))return key;}if(p.name.startsWith('OUT_'))return p.name;}return '';}
function litMaterial(source,group){
 const meta=lightmaps.get(group);if(!meta)return source;
 const key=group+'|'+source.uuid;if(indoorMaterials.has(key))return indoorMaterials.get(key);
 const m=source.clone();m.lightMap=meta.tex;m.lightMapIntensity=meta.scale*Math.PI;m.envMapIntensity=.9;
 if(m.aoMap)m.aoMapIntensity=.42;
 if(m.isMeshStandardMaterial||m.isMeshPhysicalMaterial){
  m.onBeforeCompile=sh=>{
   const maps=T.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );','iblIrradiance += vec3(0.0);').replace('lightMapTexel.rgb * lightMapIntensity','lightMapTexel.rgb * lightMapTexel.a * lightMapIntensity');
   sh.fragmentShader=sh.fragmentShader.replace('#include <lights_fragment_maps>','irradiance = vec3(0.0);\n'+maps)
    .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nreflectedLight.directDiffuse = vec3(0.0);');
  };
  m.customProgramCacheKey=()=> 'V5_IRRADIANCE_WITH_PHYSICAL_SPECULAR';
 }
 m.name='V5_'+group+'_'+source.name;
 for(const name of ['map','normalMap','roughnessMap','metalnessMap','aoMap','lightMap','emissiveMap'])configureTexture(m[name]);
 if(/Laptop.*(Display|UI)/i.test(source.name)){laptopMaterials.push({material:m,intensity:m.emissiveIntensity||1,color:m.color.clone()});}
 indoorMaterials.set(key,m);return m;
}
function configureAsset(root){
 root.traverse(o=>{
  if(!o.isMesh)return;const group=groupName(o);o.userData.sceneGeometry=true;
  o.castShadow=true;o.receiveShadow=true;
  const convert=source=>{
   if(group.startsWith('LM_'))return litMaterial(source,group);
   const m=source;m.envMapIntensity=.6;
   for(const n of ['map','normalMap','roughnessMap','metalnessMap','aoMap'])configureTexture(m[n]);
   return m;
  };
  o.material=Array.isArray(o.material)?o.material.map(convert):convert(o.material);
  for(const m of Array.isArray(o.material)?o.material:[o.material]){
   if(/grass|leaves|potted_plant/i.test(m.name)){m.side=T.DoubleSide;o.castShadow=false;}
  }
 });
}

// Planar captures cannot nest, change the player's camera, or leave another framebuffer bound.
function safeReflector(o){
 const original=o.onBeforeRender;o.userData.reflectionSurface=true;reflectionSurfaces.push(o);
 o.onBeforeRender=function(r,s,c,...args){
  if(s.userData.reflectionPass||c!==cam)return;
  const prevTarget=r.getRenderTarget(),face=r.getActiveCubeFace(),mip=r.getActiveMipmapLevel(),wasVisible=o.visible,viewport=r.getViewport(new T.Vector4()),scissor=r.getScissor(new T.Vector4());
  const scissorTest=r.getScissorTest(),xr=r.xr.enabled,shadow=r.shadowMap.autoUpdate;
  const hidden=[];s.traverse(obj=>{if(obj!==o&&(obj.isReflector||obj.isWater||obj.userData.reflectionSurface)&&obj.visible){hidden.push(obj);obj.visible=false;}});
  s.userData.reflectionPass=true;
  try{original.call(this,r,s,c,...args);}finally{
   hidden.forEach(obj=>obj.visible=true);s.userData.reflectionPass=false;
   o.visible=wasVisible;r.xr.enabled=xr;r.shadowMap.autoUpdate=shadow;r.setViewport(viewport);r.setScissor(scissor);r.setScissorTest(scissorTest);r.setRenderTarget(prevTarget,face,mip);
  }
 };
 return o;
}
function pane(w,h){
 const g=new T.Group();
 const material=new T.MeshPhysicalMaterial({color:0xd9e7ef,transparent:true,opacity:.075,roughness:.025,metalness:.02,clearcoat:1,clearcoatRoughness:.035,depthWrite:false,side:T.DoubleSide,envMapIntensity:.5});
 const glass=new T.Mesh(new T.PlaneGeometry(w,h),material);glass.renderOrder=4;g.add(glass);
 const metal=new T.MeshStandardMaterial({color:0x20272d,roughness:.3,metalness:.84});
 const bar=(x,y,sx,sy)=>{const b=new T.Mesh(new T.BoxGeometry(sx,sy,.042),metal);b.position.set(x,y,0);b.castShadow=true;g.add(b);};
 bar(-w/2,0,.029,h);bar(w/2,0,.029,h);bar(0,-h/2,w,.032);bar(0,h/2,w,.032);return g;
}
function buildInteractors(){
 const fixed=pane(2.02,2.48);fixed.position.set(1.87,1.29,-5.04);scene.add(fixed);
 glassDoor=pane(2.03,2.48);glassDoor.position.set(1.87,1.29,-4.985);scene.add(glassDoor);
 const handle=new T.Mesh(new T.BoxGeometry(.026,.22,.045),new T.MeshStandardMaterial({color:0x68747c,metalness:.9,roughness:.2}));
 handle.position.set(.91,-.15,.035);glassDoor.add(handle);
 for(const [x,y,z,w,h]of [[3.925,1.65,3.07,1.80,1.14],[-2.17,1.52,-1.31,2.29,1.66]]){const window=pane(w,h);window.position.set(x,y,z);scene.add(window);}
 mirror=safeReflector(new Reflector(new T.PlaneGeometry(.686,1.655),{textureWidth:768,textureHeight:1536,color:0xf8f8fa,clipBias:.002,multisample:2}));
 mirror.position.set(.096,1.43,.77);mirror.rotation.y=Math.PI/2;scene.add(mirror);
 const base=Reflector.ReflectorShader;
 const shader={name:'V5_TV_Glass',uniforms:base.uniforms,vertexShader:`uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vWorld;
 void main(){vUv=textureMatrix*vec4(position,1.);vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`uniform sampler2D tDiffuse;varying vec4 vUv;varying vec3 vWorld;
 void main(){float n=abs(normalize(cameraPosition-vWorld).x);float f=.065+.30*pow(1.-n,5.);vec3 r=texture2DProj(tDiffuse,vUv).rgb;
 gl_FragColor=vec4(vec3(.0018,.0023,.0032)+r*f,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`};
 tvReflector=safeReflector(new Reflector(new T.PlaneGeometry(1.57,.86),{textureWidth:1280,textureHeight:720,color:0xffffff,clipBias:.002,shader,multisample:2}));
 tvReflector.position.set(.202,1.43,-2.35);tvReflector.rotation.y=Math.PI/2;scene.add(tvReflector);
 const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
 const c=canvas.getContext('2d'),g=c.createLinearGradient(0,0,0,720);g.addColorStop(0,'#051020');g.addColorStop(.48,'#142b43');g.addColorStop(.49,'#0b1b2a');g.addColorStop(1,'#030b13');c.fillStyle=g;c.fillRect(0,0,1280,720);
 const rng=(n)=>{const a=Math.sin(n*192.71+1.24)*43758.54;return a-Math.floor(a);};
 c.fillStyle='#a6b7cc';for(let i=0;i<180;i++){c.globalAlpha=.2+.7*rng(i+91);c.fillRect(rng(i)*1280,rng(i+14)*330,.8+1.1*rng(i+80),.8+1.1*rng(i+80));}c.globalAlpha=1;
 c.fillStyle='#d7e2ef';c.beginPath();c.arc(860,180,15,0,Math.PI*2);c.fill();
 c.fillStyle='#07111ed9';c.fillRect(0,555,1280,165);c.fillStyle='#e4e8e9';c.font='30px serif';c.fillText('N I G H T   T I D E',54,618);c.fillStyle='#a8b7c7';c.font='20px sans-serif';c.fillText('月光，海风，慢慢经过的夜。',54,666);
 screenTex=new T.CanvasTexture(canvas);screenTex.colorSpace=T.SRGBColorSpace;
 screen=new T.Mesh(new T.PlaneGeometry(1.565,.855),new T.MeshBasicMaterial({map:screenTex,color:0x818997}));screen.position.set(.205,1.43,-2.35);screen.rotation.y=Math.PI/2;screen.visible=false;scene.add(screen);
}
function doorBox(value=glassNow){const x=1.87+2.07*value;return{name:'Moving glass door',x0:x-1.03,x1:x+1.03,z0:-5.012,z1:-4.96};}
function getColliders(){return glassDoor?[...boxes,doorBox()]:boxes;}
function closeWouldHit(value){const b=doorBox(value),p=cam.position;return p.x>b.x0-.22&&p.x<b.x1+.22&&p.z>b.z0-.24&&p.z<b.z1+.24;}
function updateDoor(dt){
 const next=T.MathUtils.damp(glassNow,glassTarget,5,dt);
 if(glassTarget>glassNow&&closeWouldHit(next)){glassTarget=0;toast('门口有人，推拉门已停止关闭');}
 else glassNow=Math.abs(next-glassTarget)<.0002?glassTarget:next;
 if(glassDoor)glassDoor.position.x=1.87+2.07*glassNow;
}
const actions=[
 {id:'door',position:()=>new T.Vector3(glassDoor.position.x+.91,1.14,-4.94),radius:2.05,label:()=>glassTarget>.5?'打开推拉门':'关闭推拉门',run(){glassTarget=glassTarget>.5?0:1;}},
 {id:'tv',position:()=>new T.Vector3(.22,1.43,-2.35),radius:2.25,label:()=>screenOn?'关闭电视':'打开夜潮屏幕',run(){screenOn=!screenOn;screen.visible=screenOn;tvReflector.visible=!screenOn;}},
 {id:'bench',position:()=>new T.Vector3(-.5,.65,-10.7),radius:2.0,label:()=>nav.state.seated?'起身':'坐下来，看月亮',run(){if(nav.state.seated)nav.stand();else nav.sit({position:[-.5,1.17,-10.54],target:[6.5,5.6,-36],stand:[-.5,1.62,-11.04]});}},
 {id:'laptop',position:()=>new T.Vector3(-2.15,.93,-.91),radius:1.6,label:()=>laptopOn?'电脑休眠':'唤醒电脑',run(){laptopOn=!laptopOn;for(const {material,intensity,color}of laptopMaterials){material.emissiveIntensity=laptopOn?intensity:0;material.color.copy(laptopOn?color:new T.Color(0));}}}
];
const ray=new T.Raycaster();
function nearest(){
 if(!nav||nav.state.transitioning)return null;
 cam.getWorldDirection(forward);let best=null,bestScore=Infinity;
 for(const a of actions){
  if(a.id==='laptop'&&!laptopMaterials.length)continue;
  const p=a.position(),d=cam.position.distanceTo(p);if(d>a.radius)continue;
  targetDir.subVectors(p,cam.position).normalize();const dot=forward.dot(targetDir);if(dot<.35&&!(a.id==='bench'&&nav.state.seated))continue;
  ray.set(cam.position,targetDir);ray.far=Math.max(.01,d-.17);
  if(assetRoot&&ray.intersectObject(assetRoot,true).some(hit=>hit.object.visible&&hit.distance>0))continue;
  const score=d+(1-dot)*.7;if(score<bestScore){bestScore=score;best=a;}
 }
 return best;
}
async function localProbe(position){
 const cube=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
 const camera=new T.CubeCamera(.07,95,cube);camera.position.set(...position);scene.add(camera);
 const hidden=[];scene.traverse(o=>{if((o.isReflector||o.userData.reflectionSurface)&&o.visible){hidden.push(o);o.visible=false;}});
 scene.userData.reflectionPass=true;
 try{camera.update(renderer,scene);}finally{scene.userData.reflectionPass=false;hidden.forEach(o=>o.visible=true);scene.remove(camera);}
 const pmrem=new T.PMREMGenerator(renderer);const result=pmrem.fromCubemap(cube.texture);cube.dispose();pmrem.dispose();return result.texture;
}
async function captureRoomProbes(){
 const probes={living:await localProbe([2.7,1.5,-2.5]),kitchen:await localProbe([3.7,1.5,.9]),bedroom:await localProbe([-1.8,1.4,.5])};
 for(const [key,m]of indoorMaterials){
  if(key.includes('exterior')){m.envMap=night.envMap;m.envMapIntensity=.7;continue;}
  m.envMap=key.includes('bedroom')?probes.bedroom:key.includes('kitchen')?probes.kitchen:probes.living;m.envMapIntensity=.9;m.needsUpdate=true;
 }
 return probes;
}
function setQuality(){
 quality=+$('quality').value;renderer.setPixelRatio(Math.min(devicePixelRatio,[1,1.5,2][quality]));
 renderer.setSize(innerWidth,innerHeight);composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(innerWidth,innerHeight);bloom.enabled=quality>0;
 toast(['节能画质','平衡画质','电影画质'][quality]);
}
function pauseUI(){$('overlay').classList.remove('gone');$('start').textContent='继续漫游';$('hint').classList.remove('show');}
async function begin(){
 if(!loaded)return;
 if(firstEntry){firstEntry=false;if(!audio.state.started)audio.start().catch(()=>toast('环境音暂时无法播放，可点击声音按钮重试'));}
 await nav.begin();
}
function full(){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.().catch(()=>toast('浏览器未进入全屏'));}
function toggleHUD(){hud=!hud;document.body.classList.toggle('hidehud',!hud);}
function drawMap(){
 const c=$('map').getContext('2d'),w=200,h=246;c.clearRect(0,0,w,h);const sc=8.8,ox=76,oz=214;
 c.fillStyle='#324e6d22';c.fillRect(0,0,w,oz-21.36*sc);
 for(const a of areas){c.fillStyle=a.name.includes('海岸')?'#8a8d9960':a.z0<-5.2?'#73858f4a':'#e2cbaa38';c.strokeStyle='#b5bbbf88';c.lineWidth=1;c.fillRect(ox+a.x0*sc,oz+a.z0*sc,(a.x1-a.x0)*sc,(a.z1-a.z0)*sc);c.strokeRect(ox+a.x0*sc,oz+a.z0*sc,(a.x1-a.x0)*sc,(a.z1-a.z0)*sc);}
 for(const b of getColliders()){c.fillStyle=b.name==='Pool basin'?'#719fbb88':'#999ba257';c.fillRect(ox+b.x0*sc,oz+b.z0*sc,Math.max(.6,(b.x1-b.x0)*sc),Math.max(.6,(b.z1-b.z0)*sc));}
 cam.getWorldDirection(forward);const x=ox+cam.position.x*sc,z=oz+cam.position.z*sc;c.fillStyle='#f0c98b';c.beginPath();c.arc(x,z,2.9,0,Math.PI*2);c.fill();c.strokeStyle='#f0c98b';c.beginPath();c.moveTo(x,z);c.lineTo(x+forward.x*9,z+forward.z*9);c.stroke();
}
const views={
 living:[[1.48,1.62,-.75],[3.1,1.12,-4.55]],
 entry:[[.79,1.62,.47],[2.55,1.35,-3.85]],
 tv:[[2.8,1.5,-2.6],[.2,1.42,-2.35]],
 bedroom:[[-.74,1.62,1.90],[-2.3,.94,-.35]],
 computer:[[-1.62,1.43,.12],[-2.15,.99,-.75]],
 kitchen:[[4.15,1.55,.85],[5.40,.97,1.8]],
 sink:[[4.2,1.43,1.8],[5.395,.82,2.46]],
 terrace:[[3.85,1.62,-8.46],[6.5,.4,-12.8]],
 pool:[[3.9,1.62,-11.75],[6.48,-.03,-10.1]],
 ramp:[[2.9,1.585,-12.5],[3.1,1.5,-33]],
 sea:[[2.95,.51,-19.4],[9.8,6.2,-48]],
 house:[[2.8,.4,-19.7],[2.6,1.6,-2.8]],
 moon:[[2.95,.51,-19.4],[11,7.6,-48]]
};
function setView(name){const v=views[name]||views.entry;cam.position.set(...v[0]);cam.lookAt(...v[1]);nav?.sync();}
$('start').onclick=begin;$('sound').onclick=()=>audio?.toggle().catch(()=>toast('环境音暂时无法播放'));
$('quality').onchange=setQuality;
$('exposure').oninput=()=>renderer.toneMappingExposure=+$('exposure').value;
addEventListener('keydown',e=>{
 if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName||''))return;
 if(e.code==='KeyH')toggleHUD();
 if(e.code==='KeyM'){mapVisible=!mapVisible;$('mapbox').hidden=!mapVisible;}
 if(e.code==='KeyF')full();
 if(e.code==='KeyP'&&loaded)photoPending=true;
 if(e.code==='KeyN')audio?.toggle().catch(()=>toast('环境音暂时无法播放'));
 if(e.code==='F3'){e.preventDefault();showFps=!showFps;$('fps').hidden=!showFps;}
 if(e.code==='KeyV'){cam.fov=cam.fov===64?74:64;cam.updateProjectionMatrix();toast('视野 '+cam.fov+'°');}
});
addEventListener('resize',()=>{cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight);});
addEventListener('pagehide',()=>audio?.dispose());
async function load(){
 const E=window.EMBED_V5;if(!E)throw Error('缺少场景资源');
 status('读取月夜天空与实拍材质…',10);
 const [asset]=await Promise.all([
  new GLTFLoader().parseAsync(bytes64(E.glb),''),
  Promise.all(Object.entries(E.lightmaps).map(async([name,m])=>{const tex=await texture64(m.data,m.mime||'image/png',m.encoding!=='RGBM');tex.flipY=false;tex.channel=1;tex.wrapS=tex.wrapT=T.ClampToEdgeWrapping;tex.needsUpdate=true;lightmaps.set(name,{tex,scale:m.scale});}))
 ]);
 boxes=E.colliders;assetRoot=asset.scene;configureAsset(assetRoot);scene.add(assetRoot);buildInteractors();
 status('铺开星空、月光与海面…',48);
 night=await createNightEnvironment({scene,renderer,camera:cam,assets:E.environment,getQuality:()=>quality});
 scene.environment=night.envMap;scene.environmentIntensity=.9;
 moonLight.position.copy(night.moonDirection.clone().multiplyScalar(65)).add(moonLight.target.position);
 renderer.shadowMap.needsUpdate=true;
 status('计算室内玻璃、木材和金属反射…',72);
 await captureRoomProbes();
 nav=createNavigation({camera:cam,domElement:renderer.domElement,areas,getColliders,elevation,spawn,spawnTarget,onPause:pauseUI,onActive:()=>{$('overlay').classList.add('gone');},onInteract:()=>nearest()?.run(),onMessage:toast});
 audio=createAcoustics({assets:E.audio,onChange:enabled=>{$('sound').textContent=enabled?'环境音 · 开':'环境音 · 关';$('sound').setAttribute('aria-pressed',String(enabled));}});
 loaded=true;window.sceneReady=true;
 window.__qa={cam,scene,renderer,composer,nav,audio,night,areas,boxes,clear:nav.clear,getColliders,elevation,nearest,actions,lightmaps,indoorMaterials,views,setView,
  doorState:()=>({value:glassNow,target:glassTarget,box:doorBox()}),setDoor:value=>{glassTarget=T.MathUtils.clamp(value,0,1);},
  render:()=>{night.update(frameTime/1000,0);composer.render();},quality:()=>quality,
  stats:()=>({maps:lightmaps.size,materials:indoorMaterials.size,triangles:renderer.info.render.triangles,position:cam.position.toArray(),quaternion:cam.quaternion.toArray(),nav:nav.state,audio:audio.state})};
 $('start').disabled=false;$('start').textContent='走进月光里';status('场景已就绪 · 离线漫游',100);
 const query=new URLSearchParams(location.search);if(query.has('preview')){$('overlay').classList.add('gone');document.body.classList.add('hidehud');setView(query.get('preview'));}
 delete E.glb;delete E.lightmaps;delete E.environment;document.getElementById('embedded-assets')?.remove();
}
load().catch(e=>{status('载入失败：'+e.message,0);console.error(e);$('loading').classList.add('error');});
let last=performance.now(),frames=0,measure=last,mapTime=0;
renderer.setAnimationLoop(t=>{
 frameTime=t;const dt=Math.max(0,Math.min((t-last)/1000,.06));last=t;
 if(loaded){
  updateDoor(dt);nav.update(dt);cam.getWorldDirection(forward);
  audio.update({position:cam.position,forward,doorOpen:1-glassNow,active:nav.state.active});
  cam.updateMatrixWorld(true);night.update(t/1000,dt);
  if(nav.state.active){const a=nearest();$('hint').textContent=a?'E  '+a.label():'';$('hint').classList.toggle('show',!!a);}else $('hint').classList.remove('show');
  const zone=areas.find(a=>cam.position.x>=a.x0&&cam.position.x<=a.x1&&cam.position.z>=a.z0&&cam.position.z<=a.z1);$('room').textContent=zone?.name||'月夜海岸';
  if(mapVisible&&t-mapTime>120){drawMap();mapTime=t;}
 }
 composer.render();
 if(photoPending&&loaded){photoPending=false;const a=document.createElement('a');a.download='Tideline_Moonlit_'+new Date().toISOString().replaceAll(':','-')+'.png';a.href=renderer.domElement.toDataURL('image/png');a.click();toast('已保存无界面的当前画面');}
 frames++;if(t-measure>1000){$('fps').textContent=Math.round(frames*1000/(t-measure))+' FPS';frames=0;measure=t;}
});
