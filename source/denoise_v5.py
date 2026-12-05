from pathlib import Path
from PIL import Image
import os,ctypes as C,numpy as np,json,shutil,time
root=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve();out=root/'play/v5'
dll_dir=root/'v5_source'/'tools'/'oidn'/'oidn-2.5.1.x64.windows'/'bin'
dll_cookie=os.add_dll_directory(str(dll_dir));lib=C.CDLL(str(dll_dir/'OpenImageDenoise.dll'))
def declare(n,restype,args):
 f=getattr(lib,n);f.restype=restype;f.argtypes=args;return f
ptr=C.c_void_p;integer=C.c_int;name=C.c_char_p;size=C.c_size_t
new_device=declare('oidnNewDevice',ptr,[integer]);commit_device=declare('oidnCommitDevice',None,[ptr])
set_device_int=declare('oidnSetDeviceInt',None,[ptr,name,integer])
new_filter=declare('oidnNewFilter',ptr,[ptr,name]);commit_filter=declare('oidnCommitFilter',None,[ptr])
set_image=declare('oidnSetSharedFilterImage',None,[ptr,name,ptr,integer,size,size,size,size,size])
set_filter_int=declare('oidnSetFilterInt',None,[ptr,name,integer])
execute=declare('oidnExecuteFilter',None,[ptr]);release_filter=declare('oidnReleaseFilter',None,[ptr]);release_device=declare('oidnReleaseDevice',None,[ptr])
get_error=declare('oidnGetDeviceError',integer,[ptr,C.POINTER(name)])
new_buffer=declare('oidnNewBuffer',ptr,[ptr,size])
get_buffer_data=declare('oidnGetBufferData',ptr,[ptr])
release_buffer=declare('oidnReleaseBuffer',None,[ptr])
set_buffer_image=declare('oidnSetFilterImage',None,[ptr,name,ptr,integer,size,size,size,size,size])
device=new_device(3);assert device
commit_device(device)
def check():
 message=name();code=get_error(device,C.byref(message))
 if code:raise RuntimeError('OIDN '+str(code)+': '+str(message.value))
check()
meta=json.loads((out/'lightmaps.json').read_text('utf-8'))
backup=out/'raw_lightmaps';backup.mkdir(exist_ok=True)
summary=[]
try:
 for n,m in meta.items():
  start=time.time();path=out/m['file'];shutil.copy2(path,backup/m['file'])
  data=np.asarray(Image.open(path).convert('RGBA'),dtype=np.float32)/255
  rgb=np.ascontiguousarray(data[:,:,:3]*data[:,:,3:4]*m['scale'],dtype=np.float32)
  result=np.empty_like(rgb);h,w=rgb.shape[:2]
  input_buffer=new_buffer(device,rgb.nbytes);output_buffer=new_buffer(device,rgb.nbytes);check()
  C.memmove(get_buffer_data(input_buffer),rgb.ctypes.data,rgb.nbytes)
  f=new_filter(device,b'RTLightmap');check();assert f
  try:
   set_buffer_image(f,b'color',input_buffer,3,w,h,0,0,0)
   set_buffer_image(f,b'output',output_buffer,3,w,h,0,0,0)
   set_filter_int(f,b'maxMemoryMB',1536);commit_filter(f);check();execute(f);check()
   C.memmove(result.ctypes.data,get_buffer_data(output_buffer),result.nbytes)
  finally:release_filter(f);release_buffer(input_buffer);release_buffer(output_buffer)
  result=np.clip(np.nan_to_num(result),0,m['scale'])
  multiplier=np.maximum(1/255,np.ceil(result.max(axis=2)/m['scale']*255)/255)
  encoded=result/(multiplier[:,:,None]*m['scale'])
  rgba=np.concatenate([encoded,multiplier[:,:,None]],axis=2)
  Image.fromarray(np.uint8(np.clip(rgba*255+.5,0,255))).save(path,compress_level=6)
  m['denoiser']='Open Image Denoise RTLightmap'
  item={'map':n,'seconds':round(time.time()-start,2),'bytes':path.stat().st_size,'mean_absolute_change':float(np.mean(np.abs(result-rgb)))}
  summary.append(item);print('DENOISED',json.dumps(item),flush=True)
  del data,rgb,result,multiplier,encoded,rgba
 (out/'lightmaps.json').write_text(json.dumps(meta),'utf-8')
 (root/'v5_denoise_report.json').write_text(json.dumps(summary,indent=2),'utf-8')
finally:release_device(device)
print('DENOISE_DONE',len(summary),flush=True)
