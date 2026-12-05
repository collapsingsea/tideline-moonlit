import bpy, json, math, struct, zlib
from mathutils import Vector
from pathlib import Path
import numpy as np
root=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve();out=root/'play'/'v5';out.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.open_mainfile(filepath=str(root/'CozyApartment_v5.blend'))
S=bpy.context.scene;bpy.context.view_layer.update()
# Record world-space collision boxes before batching; the fixed cabinet is now a compact volume.
def bounds(obs):
 pts=[o.matrix_world@Vector(v) for o in obs for v in o.bound_box]
 return tuple(min(v[i] for v in pts) for i in range(3)),tuple(max(v[i] for v in pts) for i in range(3))
cols=[]
def addcol(n,obs):
 if not obs:return
 lo,hi=bounds(obs);zone=obs[0].get('zone')
 if zone!='outdoor' and (lo[2]>1.13 or hi[2]<.06):return
 cols.append(dict(name=n,x0=lo[0],x1=hi[0],z0=-hi[1],z1=-lo[1]))
for o in S.objects:
 if o.type=='MESH' and o.get('collision'):addcol(o.name,[o])
for label in str(S.get('colliders_pending','')).split(';'):
 if label:addcol(label,[o for o in S.objects if o.type=='MESH' and o.name.startswith(label+' ')])
for prefix in ['Blue sofa base','Coffee table top','Side table']:
 for o in S.objects:
  if o.type=='MESH' and o.name.startswith(prefix) and not any(c['name']==o.name for c in cols):addcol(o.name,[o])
cols.append(dict(name='Fixed glass panel',x0=.83,x1=2.90,z0=-5.07,z1=-5.01))
cols.append(dict(name='Pool basin',x0=5.18,x1=7.79,z0=-11.55,z1=-8.61))
# Retain only unique physical collider bounds; source tags may name one object twice.
unique={}
for c in cols:
 k=tuple(round(c[a],5) for a in ['x0','x1','z0','z1']);unique.setdefault(k,c)
cols=list(unique.values())
(out/'colliders.json').write_text(json.dumps(cols,ensure_ascii=False),encoding='utf-8')
print('COLLIDERS',len(cols),[x for x in cols if x['name']=='Living media cabinet'],flush=True)
# Keep physically-based materials, their albedo, normal and roughness maps, and an independent UV1 atlas.
# The bake will be lighting only, NOT a final photograph baked into material.
for o in list(S.objects):
 if o.get('unbaked'):bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
meshes=[o for o in S.objects if o.type in {'MESH','CURVE'}]
for o in meshes:o.select_set(True)
bpy.context.view_layer.objects.active=meshes[0];bpy.ops.object.convert(target='MESH');meshes=list(bpy.context.selected_objects)
for o in meshes:
 me=o.data
 if len(me.uv_layers):
  uv=me.uv_layers.active or me.uv_layers[0];uv.name='SourceUV'
  for other in list(me.uv_layers):
   if other.name!='SourceUV':me.uv_layers.remove(other)
 else:uv=me.uv_layers.new(name='SourceUV')
 me.uv_layers.active=uv;uv.active_render=True
all_mats={m for o in meshes for m in o.data.materials if m}
for m in all_mats:
 if not m.use_nodes:continue
 t=m.node_tree;uv=None
 for n in list(t.nodes):
  if n.bl_idname=='ShaderNodeUVMap':n.uv_map='SourceUV'
  elif n.bl_idname=='ShaderNodeNormalMap':n.uv_map='SourceUV'
  elif n.bl_idname=='ShaderNodeTexImage' and not n.inputs['Vector'].is_linked:
   uv=uv or t.nodes.new('ShaderNodeUVMap');uv.uv_map='SourceUV';t.links.new(uv.outputs['UV'],n.inputs['Vector'])
 for link in list(t.links):
  if link.from_node.bl_idname=='ShaderNodeTexCoord' and link.from_socket.name=='UV':
   to=link.to_socket;t.links.remove(link);uv=uv or t.nodes.new('ShaderNodeUVMap');uv.uv_map='SourceUV';t.links.new(uv.outputs['UV'],to)
arch=('Living continuous oak','Entry oak','Kitchen stone','Bedroom oak','Living west wall','East living wall','Entry west','Entry east','Kitchen east','Kitchen back','Bedroom west','Bedroom rear','Bedroom window','Living partition','Living opening','Kitchen window','Window left','Window right','Window header','Ceiling','Hall ceiling','Entry ceiling','Kitchen ceiling','Bedroom ceiling','Back entry','Bedroom door lintel','Kitchen door lintel','Skirting','Hall skirting','Portal lintel','Hall portal jamb','Bedroom doorway','Kitchen doorway','Dining doorway','Entrance frame','Entrance top frame')
groupspec=[('LM_living_shell',[o for o in meshes if o.get('zone')=='living' and o.name.startswith(arch)],3072),('LM_living_furnishings',[o for o in meshes if o.get('zone')=='living' and not o.name.startswith(arch)],4096),('LM_kitchen',[o for o in meshes if o.get('zone')=='kitchen'],3072),('LM_bedroom',[o for o in meshes if o.get('zone')=='bedroom'],3072),('LM_hall',[o for o in meshes if o.get('zone')=='hall'],2048)]
near_words=('terrace','pool','lantern','bench','boardwalk','deck','ramp','rail')
groupspec.append(('LM_exterior_near',[o for o in meshes if o.get('zone')=='outdoor' and any(w in o.name.lower() for w in near_words)],4096))
covered={o for _,obs,_ in groupspec for o in obs}
outdoors=[o for o in meshes if o not in covered]
def combine(name,obs):
 if not obs:return None
 bpy.ops.object.select_all(action='DESELECT')
 for o in obs:o.select_set(True)
 bpy.context.view_layer.objects.active=obs[0];bpy.ops.object.join();o=bpy.context.object;o.name=name;o.data.name=name
 return o
groups=[]
for name,obs,res in groupspec:
 o=combine(name,obs)
 if not o:continue
 uv=o.data.uv_layers.new(name='AtlasUV');o.data.uv_layers.active=uv;uv.active_render=True
 bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.uv.smart_project(angle_limit=math.radians(68),island_margin=.004,area_weight=.48);bpy.ops.object.mode_set(mode='OBJECT')
 print('ATLAS UV',name,len(o.data.vertices),len(o.data.polygons),res,flush=True);groups.append((o,res))
# Outdoor geometry remains real PBR, with dynamic shadow and no baked albedo.
# Batch by spatial category for culling.
outgroups={}
for o in outdoors:
 n=o.name.lower()
 key='coast'
 if any(x in n for x in ['roof','foundation']):key='structure'
 elif any(x in n for x in ['terrace','pool','lantern','bench','boardwalk','deck','ramp','rail']):key='terrace'
 elif 'island' in n:key='islands'
 elif 'grass' in n:key='plants'
 outgroups.setdefault(key,[]).append(o)
for key,obs in outgroups.items():
 o=combine('OUT_'+key,obs);print('OUT',key,len(o.data.vertices),len(o.data.polygons),flush=True)
S.render.engine='CYCLES';S.cycles.samples=128;S.cycles.use_denoising=False;S.cycles.max_bounces=10
try:
 p=bpy.context.preferences.addons['cycles'].preferences;p.compute_device_type='OPTIX';p.get_devices()
 for d in p.devices:d.use=d.type=='OPTIX'
 S.cycles.device='GPU'
except Exception as e:print('GPU fallback',e);S.cycles.device='CPU'
S.render.bake.use_pass_direct=True;S.render.bake.use_pass_indirect=True;S.render.bake.use_pass_color=False;S.render.bake.margin=20;S.render.bake.use_clear=True
# Write a precisely defined sRGB-encoded irradiance map with its linear HDR scale.
def png(path,a):
 h,w,c=a.shape
 def chunk(tag,data):return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data)&0xffffffff)
 raw=b''.join(b'\0'+row.tobytes() for row in a[::-1])
 with open(path,'wb') as f:
  f.write(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,3))+chunk(b'IEND',b''))
meta={}
for idx,(o,res) in enumerate(groups):
 im=bpy.data.images.new('LM_Bake_'+str(idx),width=res,height=res,alpha=False,float_buffer=True)
 nodes=[]
 for mat in set(o.data.materials):
  if not mat:continue
  for n in mat.node_tree.nodes:n.select=False
  n=mat.node_tree.nodes.new('ShaderNodeTexImage');n.image=im;n.select=True;mat.node_tree.nodes.active=n;nodes.append((mat,n))
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
 print('BAKE_BEGIN',o.name,res,flush=True)
 try:bpy.ops.object.bake(type='DIFFUSE')
 except RuntimeError as e:print('GPU retry CPU',e,flush=True);S.cycles.device='CPU';bpy.ops.object.bake(type='DIFFUSE')
 arr=np.empty(res*res*4,dtype=np.float32);im.pixels.foreach_get(arr);rgb=np.nan_to_num(arr.reshape(res,res,4)[:,:,:3],nan=0,posinf=0,neginf=0)
 vals=rgb[::4,::4,:].max(axis=2);vals=vals[vals>.0001]
 peak=max(1.0,float(np.percentile(vals,99.95))*1.10) if len(vals) else 1.
 norm=np.clip(rgb/peak,0,1);srgb=np.where(norm<=.0031308,norm*12.92,1.055*np.power(norm,1/2.4)-.055)
 filename=o.name+'.png';png(out/filename,np.uint8(np.clip(srgb*255+.5,0,255)))
 meta[o.name]={'file':filename,'scale':peak,'res':res}
 print('BAKE_DONE',o.name,'p50',float(np.median(vals)) if len(vals) else 0,'max',float(np.max(vals)) if len(vals) else 0,'scale',peak,flush=True)
 for mat,n in nodes:mat.node_tree.nodes.remove(n)
 bpy.data.images.remove(im)
 del arr,rgb,vals,norm,srgb
 (out/'lightmaps.json').write_text(json.dumps(meta),encoding='utf-8')
bpy.ops.wm.save_as_mainfile(filepath=str(root/'CozyApartment_v5_baked.blend'))
# SourceUV index 0; AtlasUV index 1. glTF retains both sets.
for o,res in groups:
 uv=o.data.uv_layers['SourceUV'];o.data.uv_layers.active=uv;uv.active_render=True
bpy.ops.export_scene.gltf(filepath=str(out/'apartment.glb'),export_format='GLB',export_apply=True,export_cameras=False,export_lights=False,export_texcoords=True,export_image_format='AUTO',export_extras=True)
print('GLB_DONE',(out/'apartment.glb').stat().st_size,flush=True)


