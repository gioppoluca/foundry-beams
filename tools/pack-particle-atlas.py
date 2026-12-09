#!/usr/bin/env python3
"""Repack a standard PIXI atlas at a fixed width without resampling its frames.

This is a development tool, never loaded by Foundry. Pillow copies the selected
RGBA rectangles; rectpack chooses their positions. Logical source sizes, trims,
anchors, frame names and named animation lists are preserved verbatim.
"""
import argparse
import copy
import hashlib
import json
from pathlib import Path

from PIL import Image
from rectpack import newPacker, MaxRectsBssf


def pack_atlas(image_path, metadata_path, output, width=1024, height_step=256, padding=2, max_height=4096, version=None):
    """Pack one atlas into the smallest tested height and verify every copied frame's RGBA bytes."""
    if width < 1 or height_step < 1 or padding < 0 or max_height < height_step:
        raise ValueError('Invalid atlas dimensions or padding.')
    image = Image.open(image_path).convert('RGBA')
    data = json.loads(Path(metadata_path).read_text(encoding='utf-8'))
    if data.get('meta', {}).get('size') != {'w': image.width, 'h': image.height}:
        raise ValueError('Source PNG and atlas size disagree.')
    if not data.get('frames'):
        raise ValueError('Atlas has no frames.')
    rectangles, frame_keys = {}, {}
    for key, item in data['frames'].items():
        frame = item['frame']
        bounds = tuple(frame[name] for name in ['x', 'y', 'w', 'h'])
        x, y, w, h = bounds
        if not all(isinstance(value, int) for value in bounds) or min(x, y) < 0 or min(w, h) < 1:
            raise ValueError('Invalid integer frame rectangle: ' + key)
        if x + w > image.width or y + h > image.height or w + padding * 2 > width:
            raise ValueError('Frame exceeds source bounds or target width: ' + key)
        rectangles.setdefault(bounds, len(rectangles))
        frame_keys[key] = bounds
    placements = None
    for height in range(height_step, max_height + 1, height_step):
        packer = newPacker(pack_algo=MaxRectsBssf, rotation=False)
        for bounds, identifier in rectangles.items():
            packer.add_rect(bounds[2] + padding * 2, bounds[3] + padding * 2, rid=identifier)
        packer.add_bin(width, height)
        packer.pack()
        packed = packer.rect_list()
        if len(packed) == len(rectangles):
            placements = {identifier: (x + padding, y + padding) for _bin, x, y, _w, _h, identifier in packed}
            break
    if placements is None:
        raise ValueError('Frames do not fit within the configured atlas height limit.')
    result = copy.deepcopy(data)
    atlas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    for bounds, identifier in rectangles.items():
        x, y, w, h = bounds
        # No mask: alpha is copied as data, rather than composited a second time.
        atlas.paste(image.crop((x, y, x + w, y + h)), placements[identifier])
    identities = []
    for key, bounds in frame_keys.items():
        x, y, w, h = bounds
        px, py = placements[rectangles[bounds]]
        original = image.crop((x, y, x + w, y + h)).tobytes()
        copied = atlas.crop((px, py, px + w, py + h)).tobytes()
        if original != copied:
            raise ValueError('RGBA verification failed: ' + key)
        result['frames'][key]['frame'] = {'x': px, 'y': py, 'w': w, 'h': h}
        identities.append({'name': key, 'sha256_rgba': hashlib.sha256(original).hexdigest()})
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    image_output, json_output = output.with_suffix('.png'), output.with_suffix('.json')
    result['meta'].update(image=image_output.name, size={'w': width, 'h': height})
    if version is not None:
        result['meta']['version'] = version
    atlas.save(image_output)
    json_output.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    return {'input_size': list(image.size), 'output_size': [width, height], 'frames': len(frame_keys),
            'unique_rectangles': len(rectangles), 'padding': padding, 'resampled': False,
            'source_rgba_bytes': image.width * image.height * 4, 'target_rgba_bytes': width * height * 4,
            'frame_pixels': identities}


def main():
    """Expose layout parameters without coupling artwork generation to the runtime module."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', type=Path)
    parser.add_argument('metadata', type=Path)
    parser.add_argument('--output', required=True, type=Path, help='Output path without .png/.json suffix')
    parser.add_argument('--width', type=int, default=1024)
    parser.add_argument('--height-step', type=int, default=256)
    parser.add_argument('--padding', type=int, default=2)
    parser.add_argument('--max-height', type=int, default=4096)
    parser.add_argument('--version')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    report = pack_atlas(args.image, args.metadata, args.output, args.width, args.height_step, args.padding, args.max_height, args.version)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: value for key, value in report.items() if key != 'frame_pixels'}, indent=2))


if __name__ == '__main__':
    main()
