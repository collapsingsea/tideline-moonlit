import * as T from 'three';
export const MOON_DIRECTION = new T.Vector3(.28,.25,-1).normalize();
const WATER_LEVEL = -1.28;
function binary64(s) {const b=atob(s),a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a;}
async function loadTexture(input, color=true) {
 if(input?.isTexture)return input;
 let value=input?.data??input;if(!value)return null;
 const isURL=/^(data:|blob:|https?:)/.test(value);
 const url=isURL?value:URL.createObjectURL(new Blob([binary64(value)],{type:input?.mime??'image/jpeg'}));
 try{
  const t=await new T.TextureLoader().loadAsync(url);
  t.colorSpace=color?T.SRGBColorSpace:T.NoColorSpace;
  t.wrapS=T.RepeatWrapping;t.wrapT=T.ClampToEdgeWrapping;
  t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.anisotropy=8;return t;
 }finally{if(!isURL)URL.revokeObjectURL(url)}
}
const skyVertex=`
varying vec3 vDirection;
void main(){
 vDirection=position;
 vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.0);
 gl_Position=p.xyww;
}`;
const skyFragment=`
uniform sampler2D stars,moon;
uniform vec3 moonDirection;
uniform float moonGain,starGain;
uniform mat3 starRotation;
varying vec3 vDirection;
const float PI=3.141592653589793;
void main(){
 vec3 d=normalize(vDirection);
 float y=max(d.y,0.);
 float horizon=exp(-y*11.0);
 vec3 sky=mix(vec3(.0026,.0055,.0140),vec3(.018,.029,.047),horizon);
 float lunarAngle=acos(clamp(dot(d,moonDirection),-1.,1.));
 float halo=exp(-lunarAngle*31.)*.012+exp(-lunarAngle*140.)*.035;
 sky+=vec3(.66,.76,1.)*halo*moonGain;
 vec3 s=starRotation*d;
 vec2 uv=vec2(atan(s.z,s.x)/(2.*PI)+.5,asin(clamp(s.y,-1.,1.))/PI+.5);
 vec3 catalog=texture2D(stars,uv).rgb;
 float extinction=smoothstep(-.01,.17,d.y);
 sky+=catalog*starGain*extinction*(1.-.72*exp(-lunarAngle*5.));
 vec3 right=normalize(cross(vec3(0,1,0),moonDirection));
 vec3 top=normalize(cross(moonDirection,right));
 float radius=.0085;
 vec2 q=vec2(dot(d,right),dot(d,top))/radius;
 float rr=dot(q,q),edge=fwidth(rr)*1.25;
 float disk=1.-smoothstep(1.-edge,1.+edge,rr);
 if(rr<1.02 && dot(d,moonDirection)>0.){
   vec3 n=vec3(q,sqrt(max(0.,1.-rr)));
   vec2 moonUV=vec2(atan(n.x,n.z)/(2.*PI)+.5,asin(clamp(n.y,-1.,1.))/PI+.5);
   vec3 albedo=texture2D(moon,moonUV).rgb;
   float phase=smoothstep(-.10,.13,dot(n,normalize(vec3(-.11,.06,.99))));
   vec3 lunar=albedo*vec3(4.8,4.7,4.45)*(0.70+0.30*n.z)*phase;
   sky=mix(sky,lunar,disk*moonGain);
 }
 sky=mix(vec3(.004,.007,.013),sky,smoothstep(-.05,.015,d.y));
 gl_FragColor=vec4(sky,1);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
const wavesGLSL=`
void wave(vec2 p, vec2 direction, float wavelength, float amplitude, float speed,
          inout float height, inout vec2 slope) {
 float k=6.28318530718/wavelength;
 float ph=k*dot(direction,p)-time*speed;
 height+=amplitude*sin(ph);
 slope+=direction*(amplitude*k*cos(ph));
}
void swell(vec2 p,out float h,out vec2 g) {
 h=0.;g=vec2(0.);
 if(poolMode>.5){
   wave(p,normalize(vec2(.7,-.4)),.87,.0022,1.24,h,g);
   wave(p,normalize(vec2(-.4,-.9)),.46,.0012,1.83,h,g);
 }else{
   wave(p,normalize(vec2(.13,-1.)),10.8,.064,2.39,h,g);
   wave(p,normalize(vec2(-.33,-.94)),6.7,.030,3.03,h,g);
   wave(p,normalize(vec2(.58,-.83)),3.13,.012,4.44,h,g);
   wave(p,normalize(vec2(.91,.40)),1.87,.0048,5.74,h,g);
   float attenuation=mix(.22,1.,smoothstep(0.,7.,-p.y-21.3));
   h*=attenuation;g*=attenuation;
 }
}`;
const waterVertex=`
uniform float time,poolMode;
uniform mat4 textureMatrix;
varying vec3 vWorld;
varying vec4 vReflection;
${wavesGLSL}
void main(){
 vec3 p=(modelMatrix*vec4(position,1)).xyz;
 float h;vec2 slope;swell(p.xz,h,slope);p.y+=h;
 vWorld=p;vReflection=textureMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const waterFragment=`
uniform sampler2D reflectionMap,waterNormal,sand;
uniform vec3 moonDirection;
uniform float time,poolMode;
varying vec3 vWorld;
varying vec4 vReflection;
${wavesGLSL}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float ggx(float nh,float rough){
 float a=rough*rough,a2=a*a,d=nh*nh*(a2-1.)+1.;
 return a2/max(.000001,3.14159265*d*d);
}
void main(){
 vec3 p=vWorld;
 vec3 V=normalize(cameraPosition-p);
 float dist=length(cameraPosition-p);
 float h;vec2 g;swell(p.xz,h,g);
 float footprint=max(length(dFdx(p.xz)),length(dFdy(p.xz)));
 float fine=1.-smoothstep(.025,.34,footprint);
 vec2 ripple=vec2(0.);
 float dummy=0.;
 wave(p.xz,normalize(vec2(.32,-1.)),.48,.0015,7.4,dummy,ripple);
 wave(p.xz,normalize(vec2(-.79,-.44)),.27,.0008,9.5,dummy,ripple);
 wave(p.xz,normalize(vec2(.81,.59)),.14,.0003,12.4,dummy,ripple);
 vec2 uv0=p.xz*.19+vec2(time*.008,-time*.005);
 vec2 uv1=p.xz*.37+vec2(-time*.006,time*.007);
 vec2 micro=(texture2D(waterNormal,uv0).rg+texture2D(waterNormal,uv1).rg-1.);
 g+=(ripple+micro*.037)*fine*(poolMode>.5?.32:1.);
 vec3 N=normalize(vec3(-g.x,1.,-g.y));
 float nv=max(.001,dot(N,V));
 float fresnel=.0204+.9796*pow(1.-nv,5.);
 vec2 distortion=N.xz*(poolMode>.5?.0028:.007)/(1.+dist*.012);
 vec2 ruv=vReflection.xy/vReflection.w+distortion;
 ruv=clamp(ruv,vec2(.001),vec2(.999));
 vec3 reflected=texture2D(reflectionMap,ruv).rgb;
 float nl=max(.001,dot(N,moonDirection));
 vec3 H=normalize(V+moonDirection);
 float nh=max(0.,dot(N,H)),vh=max(0.,dot(V,H));
 float rough=poolMode>.5?.105:.15;
 float k=pow(rough+1.,2.)/8.;
 float geom=(nv/(nv*(1.-k)+k))*(nl/(nl*(1.-k)+k));
 float f=.0204+.9796*pow(1.-vh,5.);
 float lunar=ggx(nh,rough)*geom*f/(4.*nv);
 lunar=min(lunar,5.5)*(poolMode>.5?.17:.21);
 vec3 scatter=vec3(.0016,.0053,.0083);
 if(poolMode<.5){
   float depth=max(.015,-1.28-(-1.-(-p.z-18.)*.46/5.8));
   float shallow=exp(-depth*2.8)*smoothstep(-11.,-8.,p.x)*(1.-smoothstep(12.,15.,p.x));
   vec3 seabed=texture2D(sand,p.xz*.34+g*.11).rgb*vec3(.028,.035,.044);
   scatter=mix(scatter,seabed,shallow*.9);
 }
 vec3 result=mix(scatter,reflected,fresnel)+lunar*vec3(.63,.76,.98);
 float alpha=1.;
 if(poolMode>.5){
   result=mix(vec3(.006,.021,.025),reflected,fresnel)+lunar*vec3(.63,.76,.98);
   alpha=.21+.79*fresnel;
 }else{
   float s=-p.z;
   float front=21.8+.38*sin(time*.72)+.10*sin(p.x*.61+time*.23);
   float n=noise(p.xz*7.7+vec2(time*.13,time*.07));
   float broken=smoothstep(.26,.68,n*.65+noise(p.xz*2.1)*.35);
   float line=exp(-pow((s-front)/.16,2.));
   float wash=exp(-pow((s-front-.34)/.55,2.))*.18;
   float beach=smoothstep(-10.4,-8.5,p.x)*(1.-smoothstep(12.,14.,p.x));
   float foam=(line+wash)*broken*beach*.45;
   result=mix(result,vec3(.09,.115,.14),clamp(foam,0.,.46));
   float haze=1.-exp(-dist*.00105);
   result=mix(result,vec3(.018,.029,.047),haze);
 }
 gl_FragColor=vec4(result,alpha);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

function oceanGeometry(){
 const nx=240,nz=280,p=[],uv=[],ids=[];
 for(let j=0;j<=nz;j++){
  const v=j/nz,z=-17.3-2400*Math.pow(v,2.45);
  for(let i=0;i<=nx;i++){
   const u=i/nx*2-1,x=2+Math.sign(u)*1500*Math.pow(Math.abs(u),2.8);
   p.push(x,0,z);uv.push(i/nx,v);
  }
 }
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
  const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;
  ids.push(a,b,c,b,d,c);
 }
 const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(p,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(ids);geo.computeVertexNormals();geo.computeBoundingSphere();return geo;
}
function flatPoolGeometry(){
 const g=new T.PlaneGeometry(2.43,2.76,34,38);g.rotateX(-Math.PI/2);return g;
}
function reflectionPass(renderer,scene,sourceCamera,surface,skyMaterial,resolution) {
 const target=new T.WebGLRenderTarget(resolution,resolution,{type:T.HalfFloatType,depthBuffer:true});
 target.texture.generateMipmaps=false;target.texture.minFilter=T.LinearFilter;target.texture.magFilter=T.LinearFilter;
 const mirrorCamera=new T.PerspectiveCamera(),texMatrix=new T.Matrix4(),plane=new T.Plane();
 const normal=new T.Vector3(0,1,0),origin=new T.Vector3(),view=new T.Vector3(),look=new T.Vector3(),dest=new T.Vector3(),up=new T.Vector3(),rotation=new T.Matrix4();
 const clip=new T.Vector4(),q=new T.Vector4(),viewport=new T.Vector4(),scissor=new T.Vector4();
 surface.material.uniforms.reflectionMap.value=target.texture;
 surface.material.uniforms.textureMatrix.value=texMatrix;
 let initialized=false,last=-Infinity,renders=0;
 const lastPosition=new T.Vector3(Infinity,Infinity,Infinity),lastQuaternion=new T.Quaternion();
 function render(now,interval) {
  const moved=sourceCamera.position.distanceToSquared(lastPosition)>1e-10 || 1-Math.abs(sourceCamera.quaternion.dot(lastQuaternion))>1e-10;
  if(scene.userData.reflectionPass||(!moved&&now-last<interval))return false;
  sourceCamera.updateMatrixWorld();surface.updateMatrixWorld();
  origin.setFromMatrixPosition(surface.matrixWorld);
  view.copy(sourceCamera.position).sub(origin);if(view.dot(normal)<0)return false;
  last=now;lastPosition.copy(sourceCamera.position);lastQuaternion.copy(sourceCamera.quaternion);
  sourceCamera.getWorldDirection(look);look.add(sourceCamera.position);
  dest.copy(look).sub(origin).reflect(normal).add(origin);
  mirrorCamera.position.copy(sourceCamera.position).sub(origin).reflect(normal).add(origin);
  rotation.extractRotation(sourceCamera.matrixWorld);
  up.set(0,1,0).applyMatrix4(rotation).reflect(normal);
  mirrorCamera.up.copy(up);mirrorCamera.lookAt(dest);
  mirrorCamera.near=sourceCamera.near;mirrorCamera.far=sourceCamera.far;
  mirrorCamera.updateMatrixWorld();mirrorCamera.projectionMatrix.copy(sourceCamera.projectionMatrix);
  texMatrix.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
  plane.setFromNormalAndCoplanarPoint(normal,origin).applyMatrix4(mirrorCamera.matrixWorldInverse);
  clip.set(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant);
  const m=mirrorCamera.projectionMatrix.elements;
  q.set((Math.sign(clip.x)+m[8])/m[0],(Math.sign(clip.y)+m[9])/m[5],-1,(1+m[10])/m[14]);
  const div=clip.dot(q);if(Math.abs(div)<1e-6)return false;
  clip.multiplyScalar(2/div);m[2]=clip.x;m[6]=clip.y;m[10]=clip.z+1-.0005;m[14]=clip.w;
  const oldTarget=renderer.getRenderTarget(),oldFace=renderer.getActiveCubeFace(),oldMip=renderer.getActiveMipmapLevel();
  renderer.getViewport(viewport);renderer.getScissor(scissor);
  const oldScissor=renderer.getScissorTest(),oldXR=renderer.xr.enabled,oldShadow=renderer.shadowMap.autoUpdate,oldClear=renderer.autoClear,oldMoon=skyMaterial.uniforms.moonGain.value;
  const hidden=[];scene.traverse(o=>{if(o.visible&&(o.userData.reflectionSurface||o.isReflector||o.isWater)){hidden.push(o);o.visible=false}});
  const previousFlag=scene.userData.reflectionPass;scene.userData.reflectionPass=true;
  try{
   renderer.xr.enabled=false;renderer.shadowMap.autoUpdate=false;renderer.autoClear=true;
   skyMaterial.uniforms.moonGain.value=0;
   renderer.setRenderTarget(target);renderer.setViewport(0,0,resolution,resolution);renderer.setScissorTest(false);
   renderer.render(scene,mirrorCamera);initialized=true;renders++;
  }finally{
   for(const o of hidden)o.visible=true;
   skyMaterial.uniforms.moonGain.value=oldMoon;scene.userData.reflectionPass=previousFlag;
   renderer.xr.enabled=oldXR;renderer.shadowMap.autoUpdate=oldShadow;renderer.autoClear=oldClear;
   renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(oldScissor);renderer.setRenderTarget(oldTarget,oldFace,oldMip);
  }
  return true;
 }
 return {render,dispose(){target.dispose()},target,get initialized(){return initialized},get renders(){return renders}};
}
/**
 * assets: {stars,moon,waterNormal,sand}; base64, {data,mime}, data URL, or THREE.Texture.
 * update(elapsedSeconds,deltaSeconds): after navigation, before renderer.render().
 * getQuality(): 0 balanced / 1 high / 2 ultra. No animation loop or main camera mutation.
 */
export async function createNightEnvironment({scene,renderer,camera,assets,getQuality=()=>2}){
 const [stars,moon,normal,sand]=await Promise.all([
  loadTexture(assets.stars,true),loadTexture(assets.moon,true),
  loadTexture(assets.waterNormal,false),loadTexture(assets.sand,true)
 ]);
 if(!stars||!moon||!normal||!sand)throw Error('Night environment texture missing');
 normal.wrapS=normal.wrapT=T.RepeatWrapping;sand.wrapS=sand.wrapT=T.RepeatWrapping;
 const rotation=new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(.61,-1.1,.35)));
 const skyMaterial=new T.ShaderMaterial({name:'NASA_Moonlit_Sky',uniforms:{stars:{value:stars},moon:{value:moon},moonDirection:{value:MOON_DIRECTION.clone()},moonGain:{value:1},starGain:{value:.62},starRotation:{value:rotation}},vertexShader:skyVertex,fragmentShader:skyFragment,side:T.BackSide,depthTest:false,depthWrite:false,fog:false});
 const sky=new T.Mesh(new T.SphereGeometry(1,64,32),skyMaterial);sky.name='Night sky · NASA Deep Star Maps / LRO';sky.frustumCulled=false;sky.renderOrder=-10000;
 scene.background=null;scene.add(sky);
 // Capture the exact atmosphere in linear HDR, without a duplicate direct moon.
 const envScene=new T.Scene(),envSky=sky.clone();envSky.material=skyMaterial;envScene.add(envSky);
 const pmrem=new T.PMREMGenerator(renderer);skyMaterial.uniforms.moonGain.value=0;
 const envTarget=pmrem.fromScene(envScene,0,.1,2000);skyMaterial.uniforms.moonGain.value=1;pmrem.dispose();
 function surface(g,y,poolMode){
  const m=new T.ShaderMaterial({name:poolMode?'Moonlit_shallow_pool':'Moonlit_displaced_ocean',uniforms:{reflectionMap:{value:null},textureMatrix:{value:new T.Matrix4()},waterNormal:{value:normal},sand:{value:sand},moonDirection:{value:MOON_DIRECTION.clone()},time:{value:0},poolMode:{value:poolMode}},vertexShader:waterVertex,fragmentShader:waterFragment,side:T.FrontSide,transparent:!!poolMode,depthWrite:!poolMode});
  const o=new T.Mesh(g,m);o.position.y=y;o.userData.reflectionSurface=true;o.frustumCulled=false;o.renderOrder=poolMode?6:0;scene.add(o);return o;
 }
 const water=surface(oceanGeometry(),WATER_LEVEL,0);water.name='Ocean · geometric low swell';
 const pool=surface(flatPoolGeometry(),-.045,1);pool.position.x=6.485;pool.position.z=-10.08;pool.name='Still reflecting pool';
 const oceanPass=reflectionPass(renderer,scene,camera,water,skyMaterial,1024),poolPass=reflectionPass(renderer,scene,camera,pool,skyMaterial,768);
 let lastTime=0;
 function update(time,dt=0){
  if(!Number.isFinite(time))return;
  lastTime=time;water.material.uniforms.time.value=time;pool.material.uniforms.time.value=time;
  const q=getQuality();
  oceanPass.render(time,q===0?1/20:q===1?1/30:1/45);
  if(!poolPass.initialized||(camera.position.z<-4&&camera.position.z>-16))poolPass.render(time,q===0?1/15:1/30);
 }
 return {
  update,moonDirection:MOON_DIRECTION.clone(),envMap:envTarget.texture,sky,water,pool,skyMaterial,
  setStarGain(value){skyMaterial.uniforms.starGain.value=T.MathUtils.clamp(value,0,2)},
  get diagnostics(){return {time:lastTime,oceanGeometryVertices:water.geometry.attributes.position.count,moonDiameterDegrees:.974,oceanReflectionRenders:oceanPass.renders,poolReflectionRenders:poolPass.renders,reflectionPass:!!scene.userData.reflectionPass}},
  dispose(){scene.remove(sky,water,pool);sky.geometry.dispose();skyMaterial.dispose();water.geometry.dispose();water.material.dispose();pool.geometry.dispose();pool.material.dispose();oceanPass.dispose();poolPass.dispose();envTarget.dispose();for(const t of [stars,moon,normal,sand])t.dispose()}
 };
}
