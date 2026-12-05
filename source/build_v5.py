import bpy, math, json, runpy
from pathlib import Path
from mathutils import Vector
root=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve()
out=root/'play'/'v5';out.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.open_mainfile(filepath=str(root/'CozyApartment_v4.blend'))
runpy.run_path(str(root/'patch_v5_props.py'))['apply_v5_props']()
S=bpy.context.scene
for o in list(S.objects):
 if o.type in {'LIGHT','CAMERA'} or o.name.startswith('Distant sea island'):
  bpy.data.objects.remove(o,do_unlink=True)

def material(name,color,rough=.3,metal=0,emission=0):
 m=bpy.data.materials.new(name);m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1)
 p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
 if emission:
  p.inputs['Emission Color'].default_value=(*color,1);p.inputs['Emission Strength'].default_value=emission
 return m
aluminum=material('V5_Anodized_fixture',(.035,.041,.05),.32,.78)
diffuser=material('V5_Warm_lamp_diffuser',(1,.64,.32),.22,0,2.1)
opal=material('V5_Opal_lamp_shade',(.88,.78,.61),.53,0,.14)
def box(n,p,d,mat,zone,bevel=.006):
 bpy.ops.mesh.primitive_cube_add(size=1,location=p);o=bpy.context.object;o.name=n;o.dimensions=d
 bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(mat);o['zone']=zone
 if bevel:
  mod=o.modifiers.new('Manufactured edge','BEVEL');mod.width=bevel;mod.segments=3
  o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
 return o
lights=[]
def area(n,p,target,power,size,color=(1,.70,.43),shape='DISK',size_y=None):
 bpy.ops.object.light_add(type='AREA',location=p);o=bpy.context.object;o.name=n
 o.data.energy=power;o.data.color=color;o.data.shape=shape;o.data.size=size
 if size_y is not None:o.data.size_y=size_y
 o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
 lights.append({'name':n,'type':'area','position':[p[0],p[2],-p[1]],'target':[target[0],target[2],-target[1]],'power':power,'size':size,'sizeY':size_y or size,'color':color})
 return o
def point(n,p,power,color=(1,.66,.35),radius=.09):
 bpy.ops.object.light_add(type='POINT',location=p);o=bpy.context.object;o.name=n
 o.data.energy=power;o.data.color=color;o.data.shadow_soft_size=radius
 lights.append({'name':n,'type':'point','position':[p[0],p[2],-p[1]],'power':power,'color':color,'radius':radius})
 return o

# Night illumination is baked from actual fixtures, with a single distant lunar direction.
S.world.use_nodes=True;nt=S.world.node_tree;nt.nodes.clear()
bg=nt.nodes.new('ShaderNodeBackground');bg.inputs['Color'].default_value=(.035,.055,.11,1);bg.inputs['Strength'].default_value=.14
wo=nt.nodes.new('ShaderNodeOutputWorld');nt.links.new(bg.outputs[0],wo.inputs[0])
bpy.ops.object.light_add(type='SUN',location=(8.4,30,7.5));moon=bpy.context.object;moon.name='V5 Moonlight'
moon.data.energy=.24;moon.data.color=(.62,.74,1);moon.data.angle=math.radians(.65)
moon.rotation_euler=(-Vector((.28,1,.25))).to_track_quat('-Z','Y').to_euler()

# Low luminous ceiling diffusers add enough light to read surfaces, while preserving a night interior.
for n,x,y,power,size,zone in [('Living',3.05,2.20,115,1.15,'living'),('Kitchen',3.8,-1.25,88,.7,'kitchen'),('Hall',.78,-1.35,32,.38,'hall'),('Bedroom',-2.05,-1.10,50,.65,'bedroom')]:
 box('V5 '+n+' ceiling housing',(x,y,2.808),(size+.06,size*.55+.04,.045),aluminum,zone)
 box('V5 '+n+' ceiling diffuser',(x,y,2.779),(size,size*.55,.012),diffuser,zone,.003)
 area('V5 '+n+' ceiling softbox',(x,y,2.76),(x,y,.1),power,size,(1,.72,.47),'RECTANGLE',size*.55)

# Grazing cove reveals plaster and gives a coherent source for the room's warm bounce.
box('V5 living cove recess',(5.66,2.5,2.63),(.12,4.6,.06),aluminum,'living')
box('V5 living cove source',(5.595,2.5,2.648),(.008,4.52,.026),diffuser,'living',.002)
area('V5 living wall wash',(5.51,2.5,2.61),(5.1,2.5,1.15),52,3.8,(1,.67,.36),'RECTANGLE',.12)

# Concrete terrace lanterns illuminate the walkable route without turning the sea into daylight.
for o in S.objects:
 if o.name.startswith('Path lantern diffuser'):
  o.data.materials.clear();o.data.materials.append(diffuser)
for i,(x,y) in enumerate([(1.04,7.66),(4.77,7.66),(-2.10,11.85),(7.95,12.06)]):
 area('V5 Path lantern '+str(i),(x,y-.12,.51),(x,y-.3,-.3),13,.15,(1,.62,.29))
for i,y in enumerate([13.1,15.35,17.55]):
 z=-(y-12.3)/5.7
 for x in [1.48,4.32]:
  box('V5 Ramp step fixture',(x,y,z+.11),(.065,.20,.15),aluminum,'outdoor',.005)
  box('V5 Ramp step diffuser',(x,y-.104,z+.12),(.045,.007,.055),diffuser,'outdoor',.001)
  area('V5 Ramp guide '+str(i)+' '+str(x),(x,y-.12,z+.12),(x+(1 if x<3 else -1)*.5,y-.3,z-.1),3.8,.06,(1,.57,.25))

# Shallow reflecting basin gets a restrained underwater strip, not a glowing turquoise sheet.
poolglow=material('V5_Pool_recessed_glow',(.32,.52,.57),.25,0,.7)
box('V5 Pool recessed lamp',(7.63,10.08,-.27),(.014,.48,.035),poolglow,'outdoor',.003)
area('V5 Pool wall light',(7.60,10.08,-.24),(5.4,10.08,-.37),4,.4,(.45,.63,.70),'RECTANGLE',.035)

# Bind the scanned desk lamp to the desk rather than illuminate from an unrelated point.
task_positions=[]
for o in S.objects:
 if o.name.startswith('V5 Task') and o.type=='MESH':
  pass
props=json.loads((root/'v5_props_manifest.json').read_text('utf-8')) if (root/'v5_props_manifest.json').exists() else {}
for entry in props.get('lights',[]):
 p=entry['position'];target=entry.get('target',[p[0],p[1],0])
 area(entry.get('name','V5 Desk task lamp'),p,target,entry.get('power',16),entry.get('size',.12),tuple(entry.get('color',[1,.68,.39])))

# Remove the exaggerated fabric-like response from decorative outdoor stone.
for mat in bpy.data.materials:
 if mat.name.startswith('PBR_CoastRock') and mat.use_nodes:
  for n in mat.node_tree.nodes:
   if n.bl_idname=='ShaderNodeNormalMap':n.inputs['Strength'].default_value=.38

S.render.engine='CYCLES';S.cycles.samples=96;S.cycles.use_denoising=True;S.cycles.max_bounces=10
S.view_settings.view_transform='AgX';S.view_settings.look='AgX - Medium High Contrast';S.view_settings.exposure=0
try:
 pref=bpy.context.preferences.addons['cycles'].preferences;pref.compute_device_type='OPTIX';pref.get_devices()
 for d in pref.devices:d.use=d.type=='OPTIX'
 S.cycles.device='GPU'
except:pass
S['description']='Tideline House V5 / Moonlit coast: real textures, warm interiors, corrected physical furniture'
bpy.context.view_layer.update();bpy.ops.file.pack_all()
(out/'lights.json').write_text(json.dumps(lights,ensure_ascii=False,indent=2),encoding='utf-8')
bpy.ops.wm.save_as_mainfile(filepath=str(root/'CozyApartment_v5.blend'))
print('V5_BUILD_DONE',len(S.objects),'objects',len(lights),'practical lights',flush=True)
