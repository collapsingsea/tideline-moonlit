from pathlib import Path
import json,struct,io,base64,zipfile,shutil,hashlib
from PIL import Image,ImageFilter
root=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve();p=root/'play'/'v5';src=root/'v5_source';delivery=root/'Tideline_Moonlit_V5';delivery.mkdir(exist_ok=True)
raw=(p/'apartment.glb').read_bytes()
magic,ver,sz=struct.unpack_from('<4sII',raw,0);assert magic==b'glTF' and ver==2 and sz==len(raw)
jl=struct.unpack_from('<I',raw,12)[0];doc=json.loads(raw[20:20+jl]);off=20+jl;bl=struct.unpack_from('<I',raw,off)[0];binary=raw[off+8:off+8+bl]
normal={doc['textures'][m['normalTexture']['index']]['source'] for m in doc['materials'] if 'normalTexture' in m}
replacements={}
for i,im in enumerate(doc.get('images',[])):
 if 'bufferView' not in im:continue
 idx=im['bufferView'];v=doc['bufferViews'][idx];o=v.get('byteOffset',0);b=binary[o:o+v['byteLength']]
 if im.get('mimeType')=='image/jpeg':continue
 img=Image.open(io.BytesIO(b));m=img.mode
 if 'A' in m and img.getchannel('A').getextrema()!=(255,255):continue
 if m not in ('L','RGB'):img=img.convert('RGB')
 f=io.BytesIO();img.save(f,format='JPEG',quality=98 if i in normal else 97,subsampling=0,optimize=True)
 data=f.getvalue()
 if len(data)<len(b):replacements[idx]=data;im['mimeType']='image/jpeg'
print('TEXTURE STORAGE OPTIMIZED',len(replacements),'native resolution unchanged',flush=True)
new=bytearray()
for i,v in enumerate(doc['bufferViews']):
 o=v.get('byteOffset',0);n=v['byteLength'];b=replacements.get(i,binary[o:o+n]);new.extend(b'\0'*((-len(new))%4));v['byteOffset']=len(new);v['byteLength']=len(b);new.extend(b)
new.extend(b'\0'*((-len(new))%4));doc['buffers'][0]['byteLength']=len(new)
j=json.dumps(doc,separators=(',',':'),ensure_ascii=False).encode();j+=b' '*((-len(j))%4)
glb=struct.pack('<4sII',b'glTF',2,12+8+len(j)+8+len(new))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(new),b'BIN\0')+new
(p/'apartment_optimized.glb').write_bytes(glb)
def b64(b):return base64.b64encode(b).decode('ascii')
lm={}
for n,meta in json.loads((p/'lightmaps.json').read_text()).items():
 lm[n]={'data':b64((p/meta['file']).read_bytes()),'scale':meta['scale'],'res':meta['res'],'encoding':meta.get('encoding','RGBM'),'mime':'image/png'}

metadata={}
for key in ['audio','environment','props']:
 f=root/('v5_'+key+'_manifest.json');metadata[key]=json.loads(f.read_text('utf-8')) if f.exists() else {}
audio={name:{'data':b64(Path(item['path']).read_bytes()),'mime':item.get('mime','audio/ogg')} for name,item in metadata['audio'].items() if isinstance(item,dict) and 'path' in item}
environment={}
envmeta=metadata['environment']
for name,item in envmeta.get('assets',envmeta).items():
 if isinstance(item,dict) and 'path' in item:environment[name]={'data':b64(Path(item['path']).read_bytes()),'mime':item.get('mime','image/jpeg')}
embedded=dict(glb=b64(glb),lightmaps=lm,colliders=json.loads((p/'colliders.json').read_text('utf-8')),environment=environment,audio=audio)
bundle=(p/'bundle.js').read_text('utf-8').replace('</script','<\/script')
template=(p/'template.html').read_text('utf-8')
html=template.replace('/*__EMBED_ASSET__*/','window.EMBED_V5='+json.dumps(embedded,ensure_ascii=False,separators=(',',':'))+';').replace('/*__BUNDLE__*/',bundle)
(p/'index.html').write_text(html,encoding='utf-8');shutil.copy2(p/'index.html',delivery/'index.html')
(delivery/'ASSET_MANIFEST.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')
source=delivery/'source';source.mkdir(exist_ok=True)
for n in ['game_src.js','navigation.js','acoustics.js','environment.js','template.html']:
 shutil.copy2(p/n,source/n)
for n in ['build_v5.py','bake_v5.py','patch_v5_props.py']:
 if (root/n).exists():shutil.copy2(root/n,source/n)
summary={'glb_bytes':len(glb),'html_bytes':(delivery/'index.html').stat().st_size,'texture_images':len(doc.get('images',[])),'lightmaps':len(lm),'environment_assets':list(environment),'audio_assets':list(audio),'source_version':'V5 Moonlit Coast'}
(root/'v5_build_summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(summary),flush=True)
