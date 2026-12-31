import bpy, os, json, bmesh
from mathutils import Vector
SRC=os.path.expanduser("~/workspace/github/dr-parking-pc-latest/public/models")
OUT=os.path.expanduser("~/workspace/car-sim-assets/glb-fixed/models")
os.makedirs(OUT,exist_ok=True)
import sys
FILES=[x for x in ["alphard-low","alphard-player","angkot-low","civic2015-low","civic2015-player","civic2023-low","civic2023-player","lcgc-low","mclaren-low","mclaren-player","prius-low","prius-player","scooter-rider"] if not sys.argv[sys.argv.index("--")+1:] or x in sys.argv[sys.argv.index("--")+1:]]
report={}
def tris():
    t=0
    for o in bpy.context.scene.objects:
        if o.type=='MESH':
            o.data.calc_loop_triangles(); t+=len(o.data.loop_triangles)
    return t
def bbox():
    mn=Vector((1e9,)*3); mx=Vector((-1e9,)*3)
    for o in bpy.context.scene.objects:
        if o.type=='MESH':
            for c in o.bound_box:
                v=o.matrix_world @ Vector(c)
                mn=Vector(map(min,mn,v)); mx=Vector(map(max,mx,v))
    return mn,mx
for f in FILES:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC,f+".glb"))
    before=tris(); before_mb=os.path.getsize(os.path.join(SRC,f+".glb"))/1048576
    # rename existing separate wheels
    for o in bpy.context.scene.objects:
        if o.name.startswith("Wheel_"):
            o.name="wheel_"+o.name[6:]
    # clean meshes
    for o in list(bpy.context.scene.objects):
        if o.type!='MESH': continue
        bpy.context.view_layer.objects.active=o; o.select_set(True)
        bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
        bm=bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=0.0005)
        loose=[v for v in bm.verts if not v.link_faces]
        if loose: bmesh.ops.delete(bm,geom=loose,context='VERTS')
        bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
        bm.to_mesh(o.data); bm.free()
        for p in o.data.polygons: p.use_smooth=True
        if o.data.shape_keys: pass
        elif not any(m.type=='WEIGHTED_NORMAL' for m in o.modifiers):
            wn=o.modifiers.new("WeightedNormal",'WEIGHTED_NORMAL'); wn.keep_sharp=True
        o.select_set(False)
    # decimate low/scooter over target
    target=12500 if f=="scooter-rider" else (15000 if "-low" in f else 60000)
    t=tris()
    if t>target:
        ratio=max(0.45,target/t)
        for o in bpy.context.scene.objects:
            if o.type=='MESH' and not o.data.shape_keys:
                d=o.modifiers.new("Decimate",'DECIMATE'); d.ratio=ratio
                bpy.context.view_layer.objects.active=o
                bpy.ops.object.modifier_apply(modifier=d.name)
    # apply weighted normal too (bake)
    for o in bpy.context.scene.objects:
        if o.type=='MESH':
            for m in list(o.modifiers):
                bpy.context.view_layer.objects.active=o
                try: bpy.ops.object.modifier_apply(modifier=m.name)
                except: o.modifiers.remove(m)
    # materials
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        bsdf=next((n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None)
        if not bsdf: continue
        n=m.name.lower()
        def setin(name,val):
            if name in bsdf.inputs: bsdf.inputs[name].default_value=val
        if any(k in n for k in ["glass","window","guong"]):
            setin("Alpha",0.35); setin("Roughness",0.08); setin("Metallic",0.0)
            try: m.surface_render_method='BLENDED'
            except: pass
        elif any(k in n for k in ["light","lamp","blinker","brake","reverse"]):
            setin("Roughness",0.25)
            if "Emission Color" in bsdf.inputs:
                c=bsdf.inputs["Base Color"].default_value
                bsdf.inputs["Emission Color"].default_value=(c[0],c[1],c[2],1)
            setin("Emission Strength",0.6)
        elif any(k in n for k in ["tire","tyre","rubber","wheel"]):
            setin("Roughness",0.95); setin("Metallic",0.0)
        elif any(k in n for k in ["paint","body","color","coloured"]):
            setin("Roughness",0.35); setin("Metallic",0.1)
        elif any(k in n for k in ["rim","alloy","silver","chrome","metal"]):
            setin("Roughness",0.3); setin("Metallic",0.85)
    # textures max 1024
    for img in bpy.data.images:
        if img.size[0]>1024 or img.size[1]>1024:
            s=1024/max(img.size); img.scale(max(1,int(img.size[0]*s)),max(1,int(img.size[1]*s)))
    # scale: cars length(Y) target keep if 3.8-5.2, scooter ~1.9 total length
    mn,mx=bbox(); size=mx-mn
    want=1.9 if f=="scooter-rider" else None
    if want and size.y>0:
        s=want/size.y
        for o in bpy.context.scene.objects:
            if o.type=='MESH':
                o.scale=(o.scale.x*s,o.scale.y*s,o.scale.z*s)
                bpy.context.view_layer.objects.active=o; o.select_set(True)
                bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.select_set(False)
        mn,mx=bbox(); size=mx-mn
    # origin center X/Y, ground Z=0 : shift object locations
    shift=Vector((-(mn.x+mx.x)/2,-(mn.y+mx.y)/2,-mn.z))
    for o in bpy.context.scene.objects:
        if o.parent is None: o.location+=shift
    bpy.context.view_layer.update()
    mn,mx=bbox(); size=mx-mn
    wheels=[o.name for o in bpy.context.scene.objects if o.name.startswith("wheel_")]
    out=os.path.join(OUT,f+".glb")
    bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_apply=True,export_yup=True)
    report[f]={"before_tris":before,"after_tris":tris(),"before_mb":round(before_mb,2),
      "after_mb":round(os.path.getsize(out)/1048576,2),
      "dims_m":[round(size.x,2),round(size.y,2),round(size.z,2)],"wheels":wheels}
    print("DONE",f,report[f])
json.dump(report,open(os.path.expanduser("~/workspace/car-sim-assets/glb-fixed/report.json"),"w"),indent=1)
