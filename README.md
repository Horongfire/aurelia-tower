# Aurelia Tower

A concept site by Perigee for a fictional residential tower on a fictional bay.

- One scroll-scrubbed film (`film.js`): golden-hour aerial, the corner terrace on floor 61, into the living room, the same room from sunset to night, and a pull-back to the tower at blue hour. Numbers ride on it: camera height, then the clock and the sun's angle.
- Rooms (`walk.js`): a 360° walk through the floor 61 penthouse. One equirectangular photograph per spot (living room, kitchen, main bedroom, bath, terrace) drawn by a small WebGL shader. Drag to look around; tap a doorway, a room button or a dot on the plan to walk there (the camera turns, pushes in, and the next room fades up). Scrolling the pinned section walks the same route. The plan in the corner shows where you stand and which way you face.
- Floors: pick an open floor on the tower to read its residence, price and plan.
- A viewing request form that sends nothing (demo).

Stills: Higgsfield GPT Image 2.6. Clips: Seedance 2.0 Mini with start and end frames, upscaled to 2560×1440, exported with `../upscaled/export.py`. Sources in `src-assets/`.

Panoramas: Higgsfield GPT Image 2.6 at 3840×1920, the existing stills as references. `src-assets/pano/export_pano.py` cross-fades the wrap-around seam and writes `assets/pano/<room>.webp` (3840) and `<room>-m.webp` (2560, phones).
