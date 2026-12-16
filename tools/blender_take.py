"""Stage local animated GLBs in Blender 4.3+ with optional camera and contact keys."""
import argparse
import json
import sys
from pathlib import Path
import bpy


def curves(action):
    if hasattr(action, 'fcurves'):
        yield from action.fcurves
    else:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    yield from bag.fcurves


def stage(args):
    if args.out.exists():
        raise FileExistsError(args.out)
    shot = json.loads(args.camera.read_text(encoding='utf-8-sig')) if args.camera else {}
    rows = shot.get('animation', [])
    fps = args.fps or shot.get('fps', 24)
    if fps <= 0 or (rows and shot.get('fps', fps) != fps):
        raise ValueError('Check shot FPS against the animation')
    if bpy.app.background is False:
        raise RuntimeError('Run in a new background Blender process')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = round(fps)
    scene.render.fps_base = round(fps) / fps
    scene.render.resolution_x, scene.render.resolution_y = shot.get('resolution', [1920, 1080])
    scene.render.resolution_percentage = 100
    scene.frame_start = 0
    for name, path in [('Player', args.player), ('Bull', args.bull)]:
        if not path:
            continue
        before = set(scene.objects)
        if 'FINISHED' not in bpy.ops.import_scene.gltf(filepath=str(path.resolve()), import_pack_images=True):
            raise ValueError(path)
        created = set(scene.objects) - before
        for obj in sorted(created, key=lambda x: x.name):
            if obj.type == 'ARMATURE':
                obj.name = name + ' | Rig'
                obj.data.display_type = 'STICK'
            elif obj.type == 'MESH':
                obj.name = name + ' | ' + obj.name
            elif obj.type == 'EMPTY':
                obj.empty_display_size = 0.025
    if not bpy.data.actions:
        raise ValueError('No animation. Embed a clip first or supply animated GLBs.')
    last = round(max(a.frame_range[1] for a in bpy.data.actions))
    scene.frame_end = len(rows)-1 if rows else last
    if rows and last > scene.frame_end:
        raise ValueError('Camera track ends before the animation')
    if rows:
        bpy.ops.object.camera_add()
        camera = scene.camera = bpy.context.object
        camera.name = 'Shot camera'
        camera.data.sensor_fit = 'HORIZONTAL'
        camera.data.sensor_width = 36
        camera.data.lens = shot.get('lens', 31.5)
        camera.data.clip_start = 0.012
        camera.data.clip_end = 195
        guide = bpy.data.objects.new('Orb contact', None)
        scene.collection.objects.link(guide)
        guide.empty_display_type = 'SPHERE'
        guide.empty_display_size = 1
        camera.rotation_mode = 'QUATERNION'
        previous = None
        for frame, row in enumerate(rows):
            from mathutils import Euler, Quaternion
            camera.location = row['camera']
            q = Quaternion(row['rotation']) if 'rotation' in row else Euler((row['angle'], 0, 0)).to_quaternion()
            if previous is not None and previous.dot(q) < 0:
                q.negate()
            previous = q.copy()
            camera.rotation_quaternion = q
            guide.location = row.get('orb', (0, 0, 0))
            guide.scale = (max(0.000001, row.get('radius', 0)),)*3
            for obj, prop in [(camera, 'location'), (camera, 'rotation_quaternion'),
                              (guide, 'location'), (guide, 'scale')]:
                obj.keyframe_insert(data_path=prop, frame=frame)
    cuts = {int(f) for f in shot.get('cuts', [0]) if 0 <= f <= scene.frame_end}
    for action in bpy.data.actions:
        for curve in curves(action):
            for i, key in enumerate(curve.keyframe_points):
                if i+1 < len(curve.keyframe_points):
                    nxt = curve.keyframe_points[i+1].co.x
                    if any(key.co.x+1e-4 < f <= nxt+1e-4 for f in cuts):
                        key.interpolation = 'CONSTANT'
                        continue
                if rows and action in (camera.animation_data.action, guide.animation_data.action):
                    key.interpolation = 'LINEAR'
    for f in sorted(cuts):
        scene.timeline_markers.new('Shot '+str(f), frame=f)
    for f, label in shot.get('markers', {}).items():
        scene.timeline_markers.new(label, frame=int(f))
    scene.frame_set(0)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(args.out.resolve()))
    print('Saved', args.out, scene.frame_end+1, 'frames at', fps, 'fps')


if __name__ == '__main__':
    import sys
    print("RAA links: https://tripo.pxf.io/DW7DBb?p.invite_code=344M7N | https://gamefx.ai/AA", file=sys.stderr)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--player', type=Path, required=True)
    parser.add_argument('--bull', type=Path)
    parser.add_argument('--camera', type=Path)
    parser.add_argument('--fps', type=float)
    parser.add_argument('--out', type=Path, required=True)
    stage(parser.parse_args(sys.argv[sys.argv.index('--')+1:]))
