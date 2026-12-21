# Aurelia Tower

A concept site by Perigee for a fictional residential tower on a fictional bay.

- One scroll-scrubbed film (`film.js`): golden-hour aerial, the corner terrace on floor 61, into the living room, the same room from sunset to night, and a pull-back to the tower at blue hour. Numbers ride on it: camera height, then the clock and the sun's angle.
- Rooms (`walk.js`): a 360° walk through the floor 61 penthouse, terrace to bath. One equirectangular photograph per spot drawn by a small WebGL shader; drag to look around. Between rooms you walk: the camera turns to the doorway, a Veo clip that starts on exactly that view plays you through it (`assets/walk/*.mp4`), and the 360 view takes over on its last frame. Doorways without a clip push in and cross-fade. Scrolling the pinned section walks the same route; the plan in the corner shows where you stand, which way you face, and travels with the walk.
- Floors: pick an open floor on the tower to read its residence, price and plan.
- A viewing request form that sends nothing (demo).

Stills: Higgsfield GPT Image 2.6. Clips: Seedance 2.0 Mini with start and end frames, upscaled to 2560×1440, exported with `../upscaled/export.py`. Sources in `src-assets/`.

Panoramas: Higgsfield GPT Image 2.6 at 3840×1920, the existing stills as references. `src-assets/pano/export_pano.py` cross-fades the wrap-around seam and writes `assets/pano/<room>.webp` (3840) and `<room>-m.webp` (2560, phones).

Walking clips: first and last frames cut from the panoramas (`src-assets/walk/frames.py`), Google Flow Veo 3.1 Lite with first and last frame, re-timed to 4 s with an ease in and out (`export_clips.py`); `align.py` measures where each clip really stops so the 360 view takes over on the same framing.

Film frames: `../upscaled/retime.py` picks them evenly by how much the picture changes (the AI clips move in a 4-frame cadence, and every 2nd frame juddered).
