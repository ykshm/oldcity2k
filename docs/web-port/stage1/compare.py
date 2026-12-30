#!/usr/bin/env python3
"""Compare two raw RGBA images, or two sprites.bin files, of stage 1.

compare.py image <a.rgba> <b.rgba> <width>
compare.py sprites <a.bin> <b.bin>
"""
import struct
import sys


def image(first, second, width):
    a, b = open(first, 'rb').read(), open(second, 'rb').read()
    if len(a) != len(b):
        return f'the sizes differ: {len(a)} and {len(b)} bytes'
    if a == b:
        return None
    found = [at // 4 for at in range(0, len(a), 4) if a[at:at + 4] != b[at:at + 4]]
    xs, ys = [p % width for p in found], [p // width for p in found]
    lines = [f'{len(found)} of {len(a) // 4} pixels differ, x {min(xs)}-{max(xs)}, y {min(ys)}-{max(ys)}']
    lines += [f'  ({p % width}, {p // width}): {tuple(a[p * 4:p * 4 + 4])} {tuple(b[p * 4:p * 4 + 4])}' for p in found[:8]]
    return '\n'.join(lines)


def records(path):
    data, at, result = open(path, 'rb').read(), 0, {}
    while at < len(data):
        number, w, h = struct.unpack_from('<3i', data, at)
        indices = data[at + 12:at + 12 + w * h * 4]
        at += 12 + w * h * 4
        art = struct.unpack_from('<3i', data, at)
        pixels = data[at + 12:at + 12 + art[0] * art[1] * 4]
        at += 12 + art[0] * art[1] * 4
        # the color of a clear pixel is never visible
        shown = b''.join(pixels[p:p + 4] if pixels[p + 3] else b'\0\0\0\0' for p in range(0, len(pixels), 4))
        result[number] = (w, h, indices, art, shown)
    return result


def sprites(first, second):
    a, b = records(first), records(second)
    bad = [n for n in sorted(a.keys() | b.keys()) if a.get(n) != b.get(n)]
    print(f'{len(a)} and {len(b)} sprites')
    return f'{len(bad)} sprites differ: {bad[:20]}' if bad else None


if __name__ == '__main__':
    problem = sprites(*sys.argv[2:4]) if sys.argv[1] == 'sprites' else image(sys.argv[2], sys.argv[3], int(sys.argv[4]))
    print(problem or 'identical')
    sys.exit(1 if problem else 0)
