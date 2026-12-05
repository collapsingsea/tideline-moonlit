"""V5 interior rebuild. Invoke apply_v5_props() after opening CozyApartment_v4.blend."""
import bpy, math, json
from pathlib import Path
from mathutils import Vector, Matrix
ROOT=Path(__import__('os').environ.get('TIDELINE_ROOT','.')).resolve()
AS=ROOT/'v5_source'/'props'
S=None

def bounds(obs):
 p=[o.matrix_world@Vector(v) for o in obs for v in o.bound_box]
 return Vector([min(v[i] for v in p) for i in range(3)]),Vector([max(v[i] for v in p) for i in range(3)])
def remove(*prefix):
 for o in list(S.objects):
  if o.name.startswith(prefix):bpy.data.objects.remove(o,do_unlink=True)
def material(n,c,r=.5,metal=0,coat=0):
 m=bpy.data.materials.new(n);m.use_nodes=True;m.diffuse_color=(*c,1);p=m.node_tree.nodes.get('Principled BSDF')
 p.inputs['Base Color'].default_value=(*c,1);p.inputs['Roughness'].default_value=r;p.inputs['Metallic'].default_value=metal
 p.inputs['Coat Weight'].default_value=coat;p.inputs['Coat Roughness'].default_value=.13
 return m
def photo(n,asset,scale,strength=.14,albedo=None,rough=.65):
 m=material(n,(.5,.5,.5),rough);m['uv_scale']=scale;t=m.node_tree;p=t.nodes.get('Principled BSDF')
 for kind,socket,cs in [('Diffuse','Base Color','sRGB'),('Rough','Roughness','Non-Color')]:
  fp=AS/asset/(kind+'.jpg')
  if kind=='Diffuse' and albedo:fp=AS/albedo
  if not fp.exists():continue
  node=t.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(fp),check_existing=True);node.image.colorspace_settings.name=cs
  t.links.new(node.outputs['Color'],p.inputs[socket])
 fp=AS/asset/'nor_gl.jpg'
 if fp.exists():
  node=t.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(fp),check_existing=True);node.image.colorspace_settings.name='Non-Color'
  nm=t.nodes.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=strength;t.links.new(node.outputs['Color'],nm.inputs['Color']);t.links.new(nm.outputs['Normal'],p.inputs['Normal'])
 return m
def emit(n,c,power):
 m=material(n,c,.35);p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Emission Color'].default_value=(*c,1);p.inputs['Emission Strength'].default_value=power;return m
def finish(o,n,m,zone='bedroom',collision=False):
 o.name=n;o.data.materials.clear();o.data.materials.append(m);o['zone']=zone
 if collision:o['collision']=True
 return o
def box(n,p,s,m,b=.002,zone='bedroom',collision=False):
 bpy.ops.mesh.primitive_cube_add(size=1,location=p);o=bpy.context.object;o.dimensions=s;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);finish(o,n,m,zone,collision)
 if b:
  q=o.modifiers.new('Machined edge','BEVEL');q.width=b;q.segments=3
  o.modifiers.new('Weighted face normals','WEIGHTED_NORMAL')
 return o
def tube(n,points,r,m,zone='bedroom',closed=False):
 cu=bpy.data.curves.new(n,'CURVE');cu.dimensions='3D';cu.resolution_u=16;cu.bevel_depth=r;cu.bevel_resolution=3
 sp=cu.splines.new('BEZIER');sp.bezier_points.add(len(points)-1)
 for a,p in zip(sp.bezier_points,points):a.co=p;a.handle_left_type='AUTO';a.handle_right_type='AUTO'
 sp.use_cyclic_u=closed;o=bpy.data.objects.new(n,cu);S.collection.objects.link(o);finish(o,n,m,zone);return o
def disk(n,p,r,depth,m,zone='bedroom'):
 bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=r,depth=depth,location=p);return finish(bpy.context.object,n,m,zone)
def text(n,body,p,size,m,zone='bedroom',rot=(0,0,0)):
 cu=bpy.data.curves.new(n,'FONT');cu.body=body;cu.size=size;cu.extrude=0;cu.resolution_u=2;cu.align_x='CENTER'
 o=bpy.data.objects.new(n,cu);S.collection.objects.link(o);o.location=p;o.rotation_euler=rot;finish(o,n,m,zone)
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o;bpy.ops.object.convert(target='MESH')
 return bpy.context.object
def transform_group(prefix,center,angle=0,span=None):
 obs=[o for o in S.objects if o.type in {'MESH','CURVE'} and o.name.startswith(prefix)]
 lo,hi=bounds(obs);c=Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z));R=Matrix.Rotation(angle,4,'Z')
 scale=Matrix.Diagonal((*(span[i]/(hi[i]-lo[i]) for i in range(3)),1)) if span else Matrix.Identity(4)
 M=Matrix.Translation(Vector(center))@R@scale@Matrix.Translation(-c)
 for o in obs:o.matrix_world=M@o.matrix_world
 bpy.context.view_layer.update()
 return obs
def uv_project(o,scale):
 if o.type!='MESH':return
 me=o.data;uv=me.uv_layers.active or me.uv_layers.new(name='SourceUV');uv.name='SourceUV';uv.active_render=True
 mw=o.matrix_world;nm=mw.to_3x3().inverted_safe().transposed()
 for p in me.polygons:
  n=nm@p.normal;axis=max(range(3),key=lambda i:abs(n[i]))
  for li in p.loop_indices:
   v=mw@me.vertices[me.loops[li].vertex_index].co
   uv.data[li].uv=((v.x,v.y) if axis==2 else (v.y,v.z) if axis==0 else (v.x,v.z))
   uv.data[li].uv*=scale

def apply_v5_props():
 global S
 S=bpy.context.scene;bpy.context.view_layer.update()
 # Fine weave is reserved for textiles; smooth manufactured objects get their own BRDF.
 linen=photo('V5_Natural_Linen','rough_linen',5.0,.10)
 cotton=photo('V5_Cotton_Bedding','cotton_jersey',4.0,.10)
 sofa=photo('V5_Smoked_Blue_Linen','rough_linen',5.0,.12,'linen_blue.jpg')
 wood=photo('V5_Oiled_Oak_Veneer','oak_veneer_01',.90,.075,rough=.38)
 paper=material('V5_Uncoated_Paper',(.72,.70,.65),.82)
 leather=material('V5_Book_Cloth_Cover',(.075,.12,.13),.72)
 ceramic=material('V5_Glazed_Stoneware',(.63,.62,.55),.19,0,.35)
 rubber=material('V5_Soft_Rubber',(.012,.014,.016),.77)
 steel=material('V5_Brushed_Stainless',(.48,.52,.55),.23,.92)
 chrome=material('V5_Faucet_Chrome',(.60,.66,.69),.13,.98)
 aluminum=material('V5_Anodized_Aluminum',(.23,.26,.28),.29,.88)
 keys=material('V5_Keyboard_Keycaps',(.012,.016,.019),.40)
 ink=material('V5_Key_Legends',(.59,.63,.65),.5)
 glass=material('V5_Black_Ceramic_Glass',(.008,.011,.014),.095,.08,.8)
 cabinet=material('V5_Satin_Painted_Cabinet',(.16,.225,.205),.34,0,.12)
 quartz=material('V5_Honed_Quartz',(.65,.64,.59),.25,0,.22)
 for o in S.objects:
  if o.type not in {'MESH','CURVE'}:continue
  for slot in o.material_slots:
   a=slot.material
   if not a:continue
   if a.name=='PBR_Blue_Fabric':slot.material=sofa
   elif a.name in {'PBR_Cream_Fabric','PBR_Rust_Fabric'}:slot.material=cotton if o.get('zone')=='bedroom' else linen
   elif a.name=='PBR_Timber':slot.material=wood
   elif a.name=='PBR_Brushed stainless':slot.material=steel
  if o.name.startswith(('Book','Shelf book','Desk notebook')):o.data.materials.clear();o.data.materials.append(leather if o.name=='Book' else paper)
  if o.name.startswith(('Ceramic saucer','Remote key')):o.data.materials.clear();o.data.materials.append(ceramic if 'saucer' in o.name else rubber)
  if o.name.startswith('Oil and spice bottle'):
   o.data.materials.clear();o.data.materials.append(material('V5_Olive_Glass',(.04,.075,.025),.14,0,.7));o.location.z-=.015
  if o.name.startswith('Bottle cap'):
   suffix=o.name[len('Bottle cap'):];b=S.objects.get('Oil and spice bottle'+suffix)
   if b:
    _,hi=bounds([b]);lo,oldhi=bounds([o]);o.location.z+=hi.z-.017-(lo.z+oldhi.z)/2
 # Correct the backwards desk chair, pull it underneath the desk edge, and ground lamp.
 transform_group('Desk chair',(-2.15,.245,0),math.pi)
 transform_group('Real oak armchair',(1.62,3.74,0),math.radians(52))
 transform_group('Dining oak table',(3.00,-1.80,0),0,(1.22,.80,.76))
 transform_group('Dining chair north',(3.00,-1.08,0),0,(.46,.50,.87))
 transform_group('Dining chair south',(3.00,-2.52,0),0,(.46,.50,.87))
 for o in S.objects:
  if o.name.startswith(('Dining pendant stem','Pendant shade')):o.location.x+=.19;o.location.y-=.70
  if o.name.startswith('Desk articulated lamp'):o.location.x+=.035;o.location.y-=.065;o.location.z-=.005
 # Align all tabletop decorations to the resized table and avoid interpenetrating fruit.
 fruit=[o for o in S.objects if o.name.startswith('Fruit orange')]
 for i,o in enumerate(fruit):
  target=Vector((3.13+(.075 if i%2 else -.015),-1.69+(i//2)*.086,.762))
  lo,hi=bounds([o]);o.location+=target-Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z))
 for o in S.objects:
  if o.name.startswith('Dining vase'):o.location.x-=.26;o.location.y+=.03
 disk('V5 Desk lamp foot',(-2.745,.875,.784),.073,.018,aluminum)
 # Detailed notebook computer at true laptop scale, 15 mm chassis and 13 degree screen lean.
 remove('Laptop base','Laptop screen')
 cx,cy=-2.15,.805;z=.7875
 box('V5 Laptop unibody',(cx,cy,z),(.345,.233,.013),aluminum,.004)
 box('V5 Laptop lower seam',(cx,cy,z-.0065),(.335,.225,.001),rubber,.0004)
 for dx in [-.135,.135]:
  for dy in [-.082,.082]:disk('V5 Laptop rubber foot',(cx+dx,cy+dy,.778),.010,.006,rubber)
 box('V5 Keyboard recess',(cx,cy+.030,z+.0067),(.289,.108,.0014),rubber,.003)
 rows=['1234567890-=','QWERTYUIOP[]','ASDFGHJKL;','ZXCVBNM,./']
 for row,letters in enumerate(rows):
  yy=cy+.069-row*.022
  for j,ch in enumerate(letters):
   xx=cx-.122+j*.022
   box('V5 Laptop individual key',(xx,yy,z+.009),(.019,.018,.0032),keys,.0015)
   text('V5 Laptop legend',ch,(xx,yy-.0017,z+.0107),.0042,ink)
 for j in range(13):
  xx=cx-.132+j*.022
  box('V5 Laptop function key',(xx,cy+.092,z+.0085),(.019,.010,.0027),keys,.001)
 box('V5 Laptop spacebar',(cx,cy-.019,z+.009),(.115,.018,.0032),keys,.0015)
 for dx in [-.13,-.105,-.079,.079,.105,.13]:
  box('V5 Laptop modifier key',(cx+dx,cy-.019,z+.009),(.020,.018,.0032),keys,.0015)
 box('V5 Trackpad bevel',(cx,cy-.071,z+.0071),(.127,.070,.0014),steel,.002)
 box('V5 Glass trackpad',(cx,cy-.071,z+.0079),(.125,.068,.001),aluminum,.002)
 for side in [-1,1]:
  for dy in [.045,.080]:
   box('V5 USB C port',(cx+side*.173,cy+dy,z),(.001,.009,.004),rubber,.001)
 hinge=(cx,cy+.105,z+.003)
 tube('V5 Laptop hinge',[(cx-.137,cy+.105,z+.003),(cx+.137,cy+.105,z+.003)],.0055,aluminum)
 M=Matrix.Translation(Vector(hinge))@Matrix.Rotation(math.radians(-13),4,'X')
 def lidbox(n,p,s,m,b=.001):
  o=box(n,p,s,m,b);o.matrix_world=M@o.matrix_world;return o
 lidbox('V5 Laptop display shell',(0,.002,.112),(.345,.005,.224),aluminum,.003)
 lidbox('V5 Laptop screen bezel',(0,-.0018,.111),(.336,.002,.215),glass,.002)
 display=emit('V5_Laptop_Display',(.013,.027,.048),.65)
 lidbox('V5 Laptop display',(0,-.003,.111),(.320,.0007,.200),display,.001)
 moonmat=emit('V5_Laptop_UI',(.36,.48,.57),.65)
 def lidtext(body,x,z,size,mat=moonmat):
  o=text('V5 Laptop screen typography',body,(x,-.00355,z),size,mat,rot=(math.pi/2,0,0));o.matrix_world=M@o.matrix_world;return o
 lidtext('02:14',-.080,.137,.026)
 lidtext('MOONLIGHT',-.079,.119,.0058)
 lidtext('COASTAL OBSERVATORY',-.070,.184,.005)
 lidtext('18 C   /   LOW TIDE',-.073,.057,.005)
 lidtext('QUIET HOURS',-.075,.040,.0042)
 # Small crescent diagram and horizon lines are actual vector geometry on the screen.
 for i in range(31):
  a=-1.30+i/30*2.60
  lx=.075+.024*math.cos(a);lz=.128+.024*math.sin(a)
  lidbox('V5 Screen moon line',(lx,-.0036,lz),(.0017,.0003,.0025),moonmat,.0002)
 for i in range(3):lidbox('V5 Screen status line',(.080,-.0036,.066+i*.007),(.08-i*.013,.0002,.0005),moonmat,0)
 lens=lidbox('V5 Laptop webcam',(0,-.0032,.216),(.004,.001,.002),glass,.0009)
 tube('V5 USB charge cable',[(cx+.173,cy+.045,z),(cx+.21,cy+.045,.785),(cx+.28,cy+.09,.782),(cx+.30,1.07,.782),(cx+.32,1.12,.72)],.0014,rubber)
 # Desk notebook with real cover, page block and elastic.
 remove('Desk notebook')
 box('V5 Notebook paper',(-1.575,.79,.786),(.205,.265,.018),paper,.001)
 box('V5 Notebook cover',(-1.575,.79,.796),(.214,.274,.002),leather,.001)
 box('V5 Notebook lower cover',(-1.575,.79,.776),(.214,.274,.002),leather,.001)
 box('V5 Notebook elastic',(-1.493,.79,.798),(.006,.273,.001),rubber,.0004)
 tube('V5 Desk pen',[(-1.72,.68,.783),(-1.72,.82,.783)],.003,aluminum)
 # Replace the physically impossible solid flat sink with a true open bowl and cutout.
 remove('Kitchen quartz countertop','Kitchen base carcass','Kitchen inset drawer','Kitchen inset cabinet door','Kitchen brass pull','Sink recess','Sink rim','Gooseneck faucet')
 # Carcasses have actual panels, plinth and consistent 3 mm shadow gaps.
 for i in range(4):
  y0=-2.97+i*.68;y1=y0+.674
  box('V5 Cabinet back',(5.752,(y0+y1)/2,.485),(.022,y1-y0,.77),cabinet,.001,'kitchen')
  for yy in [y0+.011,y1-.011]:
   sinkbay=-2.75<yy<-2.17
   box('V5 Cabinet side',(5.42,yy,.38 if sinkbay else .475),(.66,.022,.60 if sinkbay else .79),cabinet,.001,'kitchen')
  box('V5 Cabinet plinth',(5.40,(y0+y1)/2,.07),(.60,y1-y0,.14),rubber,.001,'kitchen',True)
  for j,(zz,hh) in enumerate([(.268,.259),(.533,.259),(.753,.173)]):
   box('V5 Drawer front',(5.055,(y0+y1)/2,zz),(.020,y1-y0-.005,hh),cabinet,.002,'kitchen',True)
   hy=(y0+y1)/2
   tube('V5 Cabinet handle',[(5.026,hy-.115,zz+.050),(5.006,hy-.115,zz+.050),(5.006,hy+.115,zz+.050),(5.026,hy+.115,zz+.050)],.005,steel,'kitchen')
 def counter(x0,x1,y0,y1):
  box('V5 Quartz countertop',((x0+x1)/2,(y0+y1)/2,.895),(x1-x0,y1-y0,.040),quartz,.002,'kitchen',True)
 counter(5.02,5.15,-2.98,-.26);counter(5.64,5.8,-2.98,-.26)
 counter(5.15,5.64,-2.98,-2.735);counter(5.15,5.64,-2.185,-.26)
 def rr(rx,ry,r,z):
  pp=[]
  for xx,yy,ang in [(rx-r,ry-r,0),(-rx+r,ry-r,90),(-rx+r,-ry+r,180),(rx-r,-ry+r,270)]:
   for j in range(9):
    a=math.radians(ang+j*90/8);pp.append((5.395+xx+r*math.cos(a),-2.46+yy+r*math.sin(a),z))
  return pp
 rings=[rr(.252,.282,.032,.920),rr(.232,.262,.030,.918),rr(.203,.233,.049,.754),rr(.168,.198,.058,.738)]
 vs=[v for ring in rings for v in ring];N=len(rings[0]);fs=[]
 for k in range(len(rings)-1):
  for i in range(N):j=(i+1)%N;fs.append((k*N+i,k*N+j,(k+1)*N+j,(k+1)*N+i))
 fs.append(tuple(range((len(rings)-1)*N,len(rings)*N)))
 me=bpy.data.meshes.new('V5 recessed sink bowl');me.from_pydata(vs,[],fs);me.update()
 ob=bpy.data.objects.new('V5 recessed sink bowl',me);S.collection.objects.link(ob);finish(ob,ob.name,steel,'kitchen')
 for f in me.polygons:f.use_smooth=True
 disk('V5 Sink drain',(5.395,-2.46,.740),.027,.002,rubber,'kitchen')
 disk('V5 Sink drain steel',(5.395,-2.46,.742),.023,.001,steel,'kitchen')
 for i in range(9):
  a=i*math.tau/9;disk('V5 Drain perforation',(5.395+.014*math.cos(a),-2.46+.014*math.sin(a),.7428),.002,.0005,rubber,'kitchen')
 tube('V5 Arched faucet',[(5.70,-2.46,.92),(5.70,-2.46,1.17),(5.65,-2.46,1.285),(5.49,-2.46,1.29),(5.405,-2.46,1.22),(5.405,-2.46,1.15)],.012,chrome,'kitchen')
 disk('V5 Faucet base',(5.70,-2.46,.923),.025,.012,steel,'kitchen')
 tube('V5 Faucet lever',[(5.70,-2.42,.95),(5.70,-2.38,1.02)],.006,chrome,'kitchen')
 # Thin glass hob with printed fine rings; rings are no longer bright metal pipes.
 remove('Induction glass','Induction ring')
 box('V5 Ceramic glass cooktop',(5.39,-.83,.919),(.51,.64,.009),glass,.004,'kitchen')
 ringmat=material('V5 Hob screenprint',(.10,.12,.13),.34)
 for x,y,r in [(5.26,-1.01,.089),(5.51,-1.01,.080),(5.26,-.71,.075),(5.51,-.71,.095)]:
  tube('V5 Hob printed ring',[(x+r*math.cos(i*math.tau/40),y+r*math.sin(i*math.tau/40),.9238) for i in range(40)],.00055,ringmat,'kitchen',True)
 for i in range(4):
  disk('V5 Hob touch control',(5.18,-1.05+i*.12,.924),.006,.0003,ringmat,'kitchen')
 # Fix floating refrigerator handles and separate the two doors.
 remove('Fridge pull')
 fr=bpy.data.objects.get('Fridge')
 if fr:fr.data.materials.clear();fr.data.materials.append(material('V5 Refrigerated enamel',(.50,.53,.51),.25,0,.35))
 for zc,hh in [(.50,.96),(1.455,.91)]:
  box('V5 Fridge door',(4.55,-2.311,zc),(.637,.027,hh),bpy.data.materials['V5 Refrigerated enamel'],.012,'kitchen')
  tube('V5 Fridge steel handle',[(4.31,-2.293,zc-.13),(4.31,-2.269,zc-.13),(4.31,-2.269,zc+.13),(4.31,-2.293,zc+.13)],.007,steel,'kitchen')
 # Lamp emission is restrained; root adds actual lighting at these fixture positions.
 for mat in bpy.data.materials:
  if mat.name=='desk_lamp_arm_01_light':
   pp=mat.node_tree.nodes.get('Principled BSDF')
   if pp:
    pp.inputs['Emission Color'].default_value=(1,.58,.25,1);pp.inputs['Emission Strength'].default_value=1.8
 for o in S.objects:
  if o.type=='MESH':
   scales=[float(m.get('uv_scale',0)) for m in o.data.materials if m and m.get('uv_scale')]
   if scales:uv_project(o,scales[0])
 bpy.context.view_layer.update()
 # One inventory includes measured bounds to make layout validation possible downstream.
 names=['Desk chair','Real oak armchair','Dining oak table','Dining chair north','Dining chair south','Writing desk','V5 Laptop']
 layout={}
 for prefix in names:
  obs=[o for o in S.objects if o.type in {'MESH','CURVE'} and o.name.startswith(prefix)]
  if obs:
   lo,hi=bounds(obs);layout[prefix]={'min':list(lo),'max':list(hi)}
 manifest={'version':5,'new_assets':json.loads((AS/'sources.json').read_text('utf-8')) if (AS/'sources.json').exists() else [],'license_url':'https://polyhaven.com/license','geometry':'Original detailed laptop, sink bowl, faucet, kitchen fronts and fixtures','layout':layout,'lights':[{'name':'Desk articulated lamp','position':[-2.722,.997,1.303],'target':[-2.722,.997,.775],'power':8,'size':.06,'color':[1,.68,.39]},{'name':'Dining pendant','position':[3,-1.80,2.04],'target':[3,-1.80,.76],'power':32,'size':.32,'color':[1,.71,.44]}]}
 for asset in manifest['new_assets']:
  asset['bytes']=Path(asset['file']).stat().st_size
  if asset['map']=='Rough':asset['processing']='Scalar roughness calibration; original preserved as Rough_source.jpg'
 manifest['derived_albedo']={'file':str(AS/'linen_blue.jpg'),'source':'rough_linen','processing':'Muted blue dye color preserving photographed luminance microtexture'}
 (ROOT/'v5_props_manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
 print('V5 PROPS READY',len(S.objects),json.dumps(layout),flush=True)
 return manifest
