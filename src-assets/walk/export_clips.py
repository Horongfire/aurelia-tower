"""Turn the Flow walking clips into the site's room-to-room walks.

usage: python -I export_clips.py [name ...]   (default: every clips/*.mp4)

Veo walks at one speed from the first frame to the last, so a clip played as is
would start and stop with a jolt against the still 360 view on either side.
This re-times each 8 s clip to SECONDS, starting from a standstill and slowing
to one (source time follows an ease curve, in-between moments are a cross-fade
of the two nearest frames), and writes ../../assets/walk/<name>.mp4 (H.264,
1280x720, 30 fps, no sound).
"""
import glob, os, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'assets', 'walk')
W, H, FPS, SECONDS = 1280, 720, 30, 4.0


def ease(u):
    # mostly smoothstep, a little linear so the walk never fully stalls mid-way
    return 0.35 * u + 0.65 * u * u * (3 - 2 * u)


def frames(mp4):
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', mp4, '-vf', f'scale={W}:{H}:flags=lanczos', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    out, size = [], W * H * 3
    while True:
        b = p.stdout.read(size)
        if len(b) < size:
            break
        out.append(np.frombuffer(b, np.uint8).reshape(H, W, 3))
    p.wait()
    return out


def export(src):
    name = os.path.splitext(os.path.basename(src))[0]
    fs = frames(src)
    n = round(FPS * SECONDS)
    dst = os.path.join(OUT, name + '.mp4')
    enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                            '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-g', '15', '-movflags', '+faststart', '-an', dst], stdin=subprocess.PIPE)
    for k in range(n):
        t = ease(k / (n - 1)) * (len(fs) - 1)
        i = min(int(t), len(fs) - 2)
        a = t - i
        f = fs[i] if a < 1e-3 else (fs[i] * (1 - a) + fs[i + 1] * a).astype(np.uint8)
        enc.stdin.write(f.tobytes())
    enc.stdin.close(); enc.wait()
    print(name, n, 'frames', os.path.getsize(dst) // 1024, 'KB')


def main():
    os.makedirs(OUT, exist_ok=True)
    names = sys.argv[1:] or [os.path.splitext(os.path.basename(p))[0] for p in sorted(glob.glob(os.path.join(HERE, 'clips', '*.mp4')))]
    for name in names:
        export(os.path.join(HERE, 'clips', name + '.mp4'))


if __name__ == '__main__':
    main()
