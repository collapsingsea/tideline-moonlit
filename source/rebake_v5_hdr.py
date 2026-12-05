import bpy, json, math, struct, zlib
from pathlib import Path
import numpy as np
root=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve();out=root/'play'/'v5'
bpy.ops.wm.open_mainfile(filepath=str(root/'CozyApartment_v5_baked.blend'))
S=bpy.context.scene
previous=json.loads((out/'lightmaps.json').read_text('utf-8'))
groups=[(bpy.data.objects[n],m['res']) for n,m in previous.items()]
for o,res in groups:
 o.data.uv_layers.active=o.data.uv_layers['AtlasUV'];o.data.uv_layers['AtlasUV'].active_render=True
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
  f.write(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,6 if c==4 else 2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,3))+chunk(b'IEND',b''))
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
 peak=32.0
 rgb=np.clip(rgb,0,peak)
 multiplier=np.maximum(1/255,np.ceil(rgb.max(axis=2)/peak*255)/255)
 encoded=rgb/(multiplier[:,:,None]*peak)
 rgba=np.concatenate([encoded,multiplier[:,:,None]],axis=2)
 filename=o.name+'.png';png(out/filename,np.uint8(np.clip(rgba*255+.5,0,255)))
 meta[o.name]={'file':filename,'scale':peak,'res':res,'encoding':'RGBM','mime':'image/png'}
 print('BAKE_DONE',o.name,'p50',float(np.median(vals)) if len(vals) else 0,'max',float(np.max(vals)) if len(vals) else 0,'scale',peak,flush=True)
 for mat,n in nodes:mat.node_tree.nodes.remove(n)
 bpy.data.images.remove(im)
 del arr,rgb,vals,multiplier,encoded,rgba
 (out/'lightmaps.json').write_text(json.dumps(meta),encoding='utf-8')
print('HDR_LIGHTMAPS_DONE',len(meta),flush=True)
