import bpy,json,runpy
from pathlib import Path
from mathutils import Vector
root=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve()
for filename in ['CozyApartment_v5.blend','CozyApartment_v5_baked.blend']:
 bpy.ops.wm.open_mainfile(filepath=str(root/filename))
 light=bpy.data.objects['Desk articulated lamp'];light.location=(-2.722,.997,1.303);light.data.energy=8;light.data.size=.06
 light.rotation_euler=(Vector((-2.722,.997,.775))-light.location).to_track_quat('-Z','Y').to_euler()
 bpy.ops.wm.save_as_mainfile(filepath=str(root/filename))
 print('LIGHT_FIXED',filename,flush=True)
s=(root/'rebake_v5_hdr.py').read_text('utf-8')
s=s.replace("groups=[(bpy.data.objects[n],m['res']) for n,m in previous.items()]","groups=[(bpy.data.objects[n],m['res']) for n,m in previous.items() if n=='LM_bedroom']")
s=s.replace('meta={}',"meta=json.loads((out/'lightmaps.json').read_text('utf-8'))")
exec(compile(s,'bedroom_rebake','exec'),{'__name__':'__main__'})
