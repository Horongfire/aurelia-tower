"""Close the wrap-around seam of the AI panoramas and export them for the walkthrough.

usage: python -I export_pano.py <name> [...]   (reads <name>.png beside this file)

The model paints a little past 360 degrees, so the first and last columns show
the same wall twice. The last BLEND columns are cross-faded into the first ones,
which shortens the image a few percent; it is then stretched back to 2:1.
Writes ../../assets/pano/<name>.webp (3840 wide), <name>-m.webp (2560, phones)
and keeps a JPEG master as src-assets/pano/<name>.jpg.
"""
import os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'assets', 'pano')
BLEND = 112


def close_seam(im, b=BLEND):
    a = np.asarray(im, dtype=np.float32)
    h, w, _ = a.shape
    t = np.linspace(0, 1, b, dtype=np.float32)[None, :, None]
    t = t * t * (3 - 2 * t)  # smoothstep
    joined = a[:, w - b:] * (1 - t) + a[:, :b] * t
    out = np.concatenate([joined, a[:, b:w - b]], axis=1)
    return Image.fromarray(out.clip(0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name in sys.argv[1:]:
        src = os.path.join(HERE, name + '.png')
        im = close_seam(Image.open(src).convert('RGB'))
        im.save(os.path.join(HERE, name + '.jpg'), quality=94)
        im.save(os.path.join(OUT, name + '.webp'), quality=80, method=6)
        im.resize((2560, 1280), Image.LANCZOS).save(os.path.join(OUT, name + '-m.webp'), quality=80, method=6)
        print(name, 'ok')


if __name__ == '__main__':
    main()
