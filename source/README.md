# Runtime source

`game_src.js` assembles the scene. `navigation.js` handles movement, `acoustics.js` handles recorded audio and enclosure, and `environment.js` handles the sky and reflective water.

To rebuild the offline page after changing runtime code or `template.html`, install Node.js and Python, open this folder in a terminal, run `npm install`, then `python rebuild.py`. The script reuses the complete asset payload already inside the parent `index.html`; keep that file beside this folder. Playing the scene needs neither Node nor Python.

The Blender scripts document the scene pipeline. Set the `TIDELINE_ROOT` environment variable to the working folder (it holds the V4/V5 source assets and `CozyApartment_v5.blend`, which are not included in this repository because of their size); scripts default to the current folder.

Lighting stages: `build_v5.py` → `bake_v5.py` → `rebake_v5_hdr.py` → `denoise_v5.py`. These stages create and clean the RGBM HDR lighting maps consumed by the V5 shader. Denoising reads the official project-local Open Image Denoise 2.5.1 library from v5_source/tools/oidn. `package_v5.py` builds the standalone delivery from the working project.
