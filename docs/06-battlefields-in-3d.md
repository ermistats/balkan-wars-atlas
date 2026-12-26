# 6. Battlefields in 3D

**Problem.** A step of a battle is a drawing on a flat map: units, arrows, front lines, forts. The question a reader has is
about the ground. Why there? The answer is usually a ridge.

**Result.** Each of the 34 battles opens on its real relief, with the units and 351 forts, trenches and walls standing on it.
WebGL 2 through the browser's own API, about 1,300 lines, no 3D library.

Code: [`ui/js/terrain3d.js`](../ui/js/terrain3d.js), [`ui/js/works3d.js`](../ui/js/works3d.js),
[`tools/terrain_build.py`](../tools/terrain_build.py).

## The ground

Heights come from the open Terrain Tiles (SRTM, GMTED and ETOPO). They are not stored as a map of the world but as *this map's*
ground: a grid laid on the map's own pixels, each point taken back to longitude and latitude through the battlefield's own fit
([chapter 3](03-projection.md)). So the relief lines up with the drawing without any reprojection in the browser.

| | |
|---|---|
| Spacing | about 250 m, 256 to 600 points on the longer side |
| Encoding | 16 bits in the red and green channels of a PNG: `value = (height + 500) * 4`, so 0.25 m steps |
| Size | 10 MB for all 34 |
| Sea | held at 0 m |

The PNG is decoded with `colorSpaceConversion: 'none'` and `premultiplyAlpha: 'none'`. Without them the browser is free to
adjust the pixel values, which for a photograph is a kindness and for a height is a cliff.

## The drape

The terrain wears the flat map: the plain squares of [chapter 5](05-baking.md), painted into one texture, with the step's
shading, fronts and arrows in a second one, so that arrows can grow while the ground stays as it is.

One texture of 4096 px over a whole battlefield is soft from close by. A sharper one everywhere would not fit in memory. So once
the camera rests for 260 ms, the part of the ground it sees is drawn again at the sharpness that view needs, up to 16 px per
map pixel, and the fragment shader fades it in over its edges:

```glsl
vec2 d = (vU - uDR.xy) / (uDR.zw - uDR.xy);              // where this fragment lies in the sharp part
float e = min(min(d.x, 1.0 - d.x), min(d.y, 1.0 - d.y));  // distance to its nearest edge
float w = uDon * smoothstep(0.0, 0.035, e);
base = mix(base, texture(uDB, clamp(d, 0.0, 1.0)).rgb, w);
```

It redraws in about 25 ms, and belongs to the ground, so it stays right while the camera moves on.

## Forts that stand on the ground

A fort is a small mesh in its real plan: pentagon, star, lunette, redan, crescent with its guns, or a castle's irregular walls
with towers. All works of a step are one draw call.

Placing them is the interesting part. A fort 600 m wide on a slope must not float on one side. So no height is computed in
JavaScript: the terrain grid is also a float texture, and the *vertex shader* reads it for each corner. It has to repeat the
mesh's own triangles, not a bilinear blend, because the two differ in the middle of a cell and walls would sink:

```glsl
return t.x + t.y <= 1.0 ? a + (b - a) * t.x + (c - a) * t.y
                        : d + (c - d) * (1.0 - t.x) + (b - d) * (1.0 - t.y);
```

A work's size is fixed on the ground. An earlier version kept forts above a minimum size on screen; zooming out then made them
grow into the landscape. Now each gets at most 0.72 of the distance to its nearest neighbour, so a ring of forts stays a ring.

## Units and names

Units are not in the WebGL scene. They are the same SVG symbols as on the flat map, projected each frame onto a layer over the
canvas, each on a short stem from its point on the ground. That keeps the text sharp and the symbols clickable, with the
same cards as in 2D. Symbols are sorted by depth, lifted when they would cover a nearer one, and faded when the line from the
camera to their foot passes under the ground (28 samples of the height grid).

## The camera

It orbits a point on the ground: drag to move, right drag or two fingers to turn and tilt, wheel or pinch to zoom. A flight
to the next step eases the distance in its logarithm, so the zoom looks even from start to end. Height can be exaggerated 1, 2 or
3 times; 2 is the default, because a decisive ridge of 300 m over a front of 20 km is hardly visible at 1.
