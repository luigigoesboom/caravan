"""Run with blender -b --factory-startup --python assets/coin.py."""
from pathlib import Path
from math import radians
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 32
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'

def disc(radius, height, z, color, sides=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius,
                                      depth=height, location=(0, 0, z))
    obj = bpy.context.object
    mat = bpy.data.materials.new('Mint')
    mat.use_nodes = True
    mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*color, 1)
    obj.data.materials.append(mat)

disc(1, .32, 0, (.54, .19, .025))
disc(.98, .1, .18, (1, .64, .1))
disc(.79, .04, .24, (.74, .31, .035))
disc(.58, .12, .31, (1, .82, .22), 4)
disc(.25, .02, .38, (.58, .22, .02), 4)
bpy.ops.object.light_add(type='SUN', rotation=(radians(24), radians(-34), 0))
bpy.context.object.data.energy = 4
bpy.ops.object.camera_add(location=(0,-4,8), rotation=(radians(26.565),0,0))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 2.2
scene.render.filepath = str(Path(__file__).resolve().parents[1] / 'public' / 'coin.png')
bpy.ops.render.render(write_still=True)
