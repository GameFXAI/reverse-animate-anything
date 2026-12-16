"""Sample the edited scene and its camera into a single local GLB."""
import argparse
import sys
from pathlib import Path
import bpy


def export(take, out):
    if not bpy.app.background:
        raise RuntimeError('Run in a new background Blender process')
    if out.exists():
        raise FileExistsError(out)
    if out.suffix.lower() != '.glb':
        raise ValueError('Choose a .glb output')
    bpy.ops.wm.open_mainfile(filepath=str(take.resolve()))
    scene = bpy.context.scene
    scene.frame_set(scene.frame_start)
    result = bpy.ops.export_scene.gltf(
        filepath=str(out.resolve()), export_format='GLB', export_cameras=True,
        export_animations=True, export_frame_range=True, export_frame_step=1,
        export_force_sampling=True, export_optimize_animation_size=False,
        export_animation_mode='SCENE', export_anim_scene_split_object=False,
        export_yup=True)
    if 'FINISHED' not in result:
        raise RuntimeError('Export failed')


if __name__ == '__main__':
    import sys
    print("RAA links: https://tripo.pxf.io/DW7DBb?p.invite_code=344M7N | https://gamefx.ai/AA", file=sys.stderr)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('take', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    export(args.take, args.out)
