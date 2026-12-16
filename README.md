# Seasonal Foliage — a fractal conservatory

Day 7 of [Advent of AI Slop](https://advent-of-slop.quesma.com): *"Make a zenlike
simulation of lifeforms growing."* The answer here is a lab with five burnished
stainless-steel pots — three on a raised wooden shelf, two staggered on a wooden
table — each holding a living mathematical specimen, all raymarched in one
fragment shader with a metalness-roughness BRDF lit by a procedural studio
environment.

- **Mandelbulb** — `z → z⁸ + c` in triplex coordinates; the power is a slider.
- **Julia bulb** — `z → z⁸ + c` over triples with c held constant: a 3D slice of the
  Julia family; the slider walks c around a circle.
- **Menger sponge** — 20 of 27 sub-cubes at ⅓ scale; a twist slider.
- **L-system tree** — bracketed rewriting drawn as capsules; tips fork only when the
  season's growth front passes them, so scrubbing the season walks growth up the branches.
- **Fern, in crozier** — a curving rachis with pinnae that lengthen and swing open as
  their growth rises: circinate vernation, the fiddlehead's unfurling.

Brass nameplates sit on the bench in front of each pot; clicking one (or the pot) opens a
specimen card with the algorithm as math, who found it and when, a link to its Wikipedia
article, and the pot's own sliders: shape parameter, growth, and a colour scheme. The dial
at the bottom scrubs the season by hand — bud, leaf-out, full, senescence, dormant — and
every plant's growth, leaf colour and the room's pad follow it. Drag the bench to orbit
the camera, scroll or pinch to zoom, double-click to come home; nothing scores, nothing
fails — it is a terrarium you can turn the year on and walk around.

Everything runs in the browser from a single WebGL2 canvas and one fullscreen triangle:
the bench, pots, soil and plants are signed distance fields, sphere-traced with
distance-scaled hit tolerances, tetrahedron normals, 5-tap ambient occlusion and a banded
environment reflection for the steel. No meshes, no textures, no runtime dependencies.
An adaptive quality tier drops resolution and the march budget when frames run long.

## Sources

- Mandelbulb — https://en.wikipedia.org/wiki/Mandelbulb (Daniel White & Paul Nylander, 2009)
- Julia set, incl. the quaternion slice and the DEM/J distance estimate —
  https://en.wikipedia.org/wiki/Julia_set (Gaston Julia, 1918)
- Menger sponge — https://en.wikipedia.org/wiki/Menger_sponge (Karl Menger, 1926)
- L-system — https://en.wikipedia.org/wiki/L-system (Aristid Lindenmayer, 1968)
- Fern / circinate vernation — https://en.wikipedia.org/wiki/Fern
- Sphere tracing: Hart, Sandin & Kauffman, *Ray Tracing Deterministic 3-D Fractals* (1989);
  Inigo Quilez's SDF and distance-estimator write-ups, https://www.iquilezles.org/
- Raymarching performance playbook (bounding spheres, reduced-resolution layers, step caps):
  https://www.quaternionstudios.com/blog/raymarching-signed-distance-fields-on-the-web and
  https://synapticspiral.nz/3d-fractal-techniques.html
- Look-dev (round 5), the PBR recipe the shader now follows: metalness-roughness with
  environment reflections standing in for IBL —
  https://discoverthreejs.com/book/first-steps/physically-based-rendering/,
  https://greenlogicstudio.com/core-technologies/three-js/pbr-metalness-roughness-pmrem-environment-maps,
  https://slicker.me/three_js/lighting_pbr.htm;
  procedural wood as a log model (rings around a drifting pith, earlywood/latewood,
  fibre sheen): https://shader.gallery/woodgrain/ and the procedural-wood BSDF paper
  https://ar5iv.labs.arxiv.org/html/1511.04224v2; anisotropic (Ward) sheen for brushed
  metal: https://shader.gallery/damascus/ and https://www.shader-learn.com/examples/brushed-metal
- Kaleidoscopic IFS discussion (probed and rejected here: its attractor collapses to a line
  under the parameterisation we tried — see the README history of round 1):
  http://www.fractalforums.com/ifs-iterated-function-systems/kaleidoscopic-%28escape-time-ifs%29/

## How it was made

- Model: Qwen 4 (strata) via the OpenCode agent, session `ses_d852c5db6ffe1GOd1ucEQnn3X9`.
- Tokens at ship time: 320,260 in / 159,769 out / 205,825 reasoning / 207,636,563
  cache-read (queried from the session database; the final push adds a little more).
- Built round by round: raymarch core → five-specimen shelf → nameplates and cards →
  season morphing and audio → mobile, quality tiers, look-dev (crisp air, burnished
  steel, two-row shelf) → orbit/zoom camera → rim-seated Menger, FXAA post-pass,
  doubled plant growth defaults.
- Commands: `pnpm install`, `pnpm dev`, `pnpm build` (typecheck + bundle to `dist/`).