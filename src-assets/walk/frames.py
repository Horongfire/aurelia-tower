"""Cut the first and last frame of each walking clip out of the panoramas.

usage: python -I frames.py

A walk starts where the viewer stands looking at the doorway and ends in the
next room, looking the way the walk arrives. Both are flat 16:9 views
(90 degrees across) cut from ../pano/<room>.jpg with the same projection
walk.js uses, so the clip begins and ends on exactly what the 360 view shows.
"""
import math, os
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
HFOV = 90
W, H = 1920, 1080
# name: (from room, yaw, to room, yaw)
WALKS = {
    'living-kitchen': ('living', -165, 'kitchen', -75),
    'kitchen-bedroom': ('kitchen', 152, 'bedroom', -60),
    'bedroom-bath': ('bedroom', -150, 'bath', 5),
    'living-terrace': ('living', -45, 'terrace', 0),
    'terrace-living': ('terrace', 178, 'living', 140),
}


def view(pano, yaw, pitch=0.0):
    H0, W0, _ = pano.shape
    t = math.tan(math.radians(HFOV) / 2)
    ys, xs = np.mgrid[0:H, 0:W]
    px = ((xs + 0.5) / W * 2 - 1) * t
    py = (1 - (ys + 0.5) / H * 2) * t * H / W
    d = np.stack([px, py, np.ones_like(px)], -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    p, y = math.radians(pitch), math.radians(yaw)
    dy = d[..., 1] * math.cos(p) + d[..., 2] * math.sin(p)
    dz = -d[..., 1] * math.sin(p) + d[..., 2] * math.cos(p)
    dx = d[..., 0] * math.cos(y) + dz * math.sin(y)
    dz2 = -d[..., 0] * math.sin(y) + dz * math.cos(y)
    u = 0.5 + np.arctan2(dx, dz2) / (2 * math.pi)
    v = 0.5 - np.arcsin(np.clip(dy, -1, 1)) / math.pi
    # bilinear sample
    fx, fy = u * W0 - 0.5, v * H0 - 0.5
    x0, y0 = np.floor(fx).astype(int), np.floor(fy).astype(int)
    ax, ay = (fx - x0)[..., None], (fy - y0)[..., None]
    g = lambda yy, xx: pano[np.clip(yy, 0, H0 - 1), xx % W0].astype(np.float32)
    out = (g(y0, x0) * (1 - ax) + g(y0, x0 + 1) * ax) * (1 - ay) + (g(y0 + 1, x0) * (1 - ax) + g(y0 + 1, x0 + 1) * ax) * ay
    return Image.fromarray(out.clip(0, 255).astype(np.uint8))


def main():
    cache = {}
    for name, (a, ya, b, yb) in WALKS.items():
        for room, yaw, tag in ((a, ya, 'start'), (b, yb, 'end')):
            if room not in cache:
                cache[room] = np.asarray(Image.open(os.path.join(HERE, '..', 'pano', room + '.jpg')).convert('RGB'))
            view(cache[room], yaw).save(os.path.join(HERE, f'{name}-{tag}.jpg'), quality=92)
        print(name)


if __name__ == '__main__':
    main()
