"""Measure where each walk ends compared with the 360 view it hands over to.

usage: python -I align.py   (prints JSON for the walk plan)

Veo stops close to the end frame it was given, not on it: a few percent nearer
and a little off centre. This finds the similarity transform from the end frame
(cut from the panorama, see frames.py) to the clip's last frame and turns it
into the view walk.js should take over with: yaw and pitch shift, and the
horizontal field of view the last frame covers.
"""
import glob, json, math, os, subprocess
import numpy as np
import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
HFOV = 90
W, H = 1280, 720


def last_frame(mp4):
    out = subprocess.run(['ffmpeg', '-v', 'error', '-sseof', '-0.2', '-i', mp4, '-vf', f'scale={W}:{H}', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True).stdout
    return np.frombuffer(out[:W * H], np.uint8).reshape(H, W)


def main():
    res = {}
    for mp4 in sorted(glob.glob(os.path.join(HERE, '..', '..', 'assets', 'walk', '*.mp4'))):
        name = os.path.splitext(os.path.basename(mp4))[0]
        end = cv2.resize(cv2.imread(os.path.join(HERE, name + '-end.jpg'), cv2.IMREAD_GRAYSCALE), (W, H), interpolation=cv2.INTER_AREA)
        last = last_frame(mp4)
        orb = cv2.ORB_create(4000)
        k1, d1 = orb.detectAndCompute(end, None)
        k2, d2 = orb.detectAndCompute(last, None)
        m = sorted(cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True).match(d1, d2), key=lambda x: x.distance)[:600]
        a = np.float32([k1[x.queryIdx].pt for x in m]); b = np.float32([k2[x.trainIdx].pt for x in m])
        M, inl = cv2.estimateAffinePartial2D(a, b, method=cv2.RANSAC, ransacReprojThreshold=3)
        s = float(math.hypot(M[0, 0], M[1, 0]))
        # the end-frame point that sits at the centre of the last frame
        c = np.linalg.solve(M[:, :2], np.array([W / 2, H / 2]) - M[:, 2])
        t = math.tan(math.radians(HFOV) / 2)
        xn, yn = (c[0] - W / 2) / (W / 2), (c[1] - H / 2) / (H / 2)
        dyaw = math.degrees(math.atan(xn * t))
        dpitch = -math.degrees(math.atan(yn * t * H / W))
        hfov = 2 * math.degrees(math.atan(t / s))
        res[name] = {'dyaw': round(dyaw, 2), 'pitch': round(dpitch, 2), 'hfov': round(hfov, 2), 'scale': round(s, 3), 'inliers': int(inl.sum())}
    print(json.dumps(res, indent=1))


if __name__ == '__main__':
    main()
