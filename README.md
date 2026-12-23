# Aurelia Tower

A concept site by Perigee for a fictional residential tower on a fictional bay.

- One scroll-scrubbed film (`film.js`): golden-hour aerial, the corner terrace on floor 61, into the living room, the same room from sunset to night, and a pull-back to the tower at blue hour. Numbers ride on it: camera height, then the clock and the sun's angle.
- Rooms (`walk.js`): a 360° walk through the floor 61 penthouse, terrace to bath, driven by the scroll from end to end and reversible. In a room the camera turns from the way you came in, past the best view, to the next doorway (an equirectangular photograph, small WebGL shader); between rooms a filmed walk is scrubbed frame by frame (`assets/walk/<clip>/full|m|lo/001-080.webp`: 1920 wide, 1280 for phones, 480 previews) and starts and ends on exactly the 360 view. Drag to look around; doorways, room buttons and the plan scroll you there.
- Floors: pick an open floor on the tower to read its residence, price and plan.
- A viewing request form that sends nothing (demo).

Stills: Higgsfield GPT Image 2.6. Clips: Seedance 2.0 Mini with start and end frames, upscaled to 2560×1440, exported with `../upscaled/export.py`. Sources in `src-assets/`.

Panoramas: Higgsfield GPT Image 2.6 at 3840×1920, the existing stills as references. `src-assets/pano/export_pano.py` cross-fades the wrap-around seam and writes `assets/pano/<room>.webp` (3840) and `<room>-m.webp` (2560, phones).

Walking clips: first and last frames cut from the panoramas (`src-assets/walk/frames.py`), Google Flow Veo 3.1 Lite with first and last frame (`src-assets/walk/clips`), 80 frames each picked evenly by change. `align.py` measured where each clip really stops, so the 360 view takes over on the same framing (`export_clips.py` made the earlier self-playing version).

Film frames: `../upscaled/retime.py` picks them evenly by how much the picture changes (the AI clips move in a 4-frame cadence, and every 2nd frame juddered).
