# 3. Projection: fitting real geography to a printed map

The print does not name its projection, and it is a school map: towns are moved apart so their names fit, and a coast is where it
looks right. But the atlas has to place things the print does not show, such as a battery on a ridge, a coastline beyond the
sheet, or an elevation model. It uses three transforms, each at the scale where it is good:

| Transform | Used for | Error |
|---|---|---|
| Degree 2 polynomial from the printed graticule | the base of the battlefield fits | 62 px rms, useless off the sheet |
| Lambert conic + affine + local correction | the wider map, the graticule | median 56 px, 90% under 132 px |
| Weighted similarity per battlefield + pull onto towns | units, forts, terrain | sits on the printed names by construction |

100 px is about 12 km on the ground, or 0.8% of the sheet's width. Most of the error is the print, not the fit.

Code: [`pipeline/10_georeference.py`](../pipeline/10_georeference.py), [`pipeline/projection.py`](../pipeline/projection.py),
`make_proj` in [`tools/battle_build.py`](../tools/battle_build.py).

## The polynomial, and why it was not enough

A Hough transform finds the printed graticule. Clustered into meridians and parallels it gives 18 crossings whose longitude
and latitude are printed at the frame. A degree 2 polynomial through them is the textbook answer. It is fine inside the
crossings and explodes a few hundred pixels outside them, so nothing could be drawn beyond the sheet.

## A real projection

`projection.py` assumes that the map behind the print was a Lambert conformal conic, a common choice for a region of this
shape and latitude, and looks for its parameters:

1. For each pair of standard parallels and each central meridian on a grid, project the control points and solve the affine
   map to pixels by least squares.
2. The control points are the towns whose true position is known, about 300, plus the 18 crossings at eight times the
   weight.
3. Points further out than 3.5 robust standard deviations (1.4826 x the median error) are dropped, and the fit repeats four
   times.

With standard parallels $`\varphi_1,\varphi_2`$, central meridian $`\lambda_0`$ and origin $`\varphi_0=40^\circ`$ the cone is

```math
n=\frac{\ln(\cos\varphi_1/\cos\varphi_2)}{\ln\!\big(\tan(\tfrac{\pi}{4}+\tfrac{\varphi_2}{2})/\tan(\tfrac{\pi}{4}+\tfrac{\varphi_1}{2})\big)},\quad
F=\frac{\cos\varphi_1\,\tan^n(\tfrac{\pi}{4}+\tfrac{\varphi_1}{2})}{n},\quad
\rho(\varphi)=\frac{F}{\tan^n(\tfrac{\pi}{4}+\tfrac{\varphi}{2})}
```

```math
u=\big(\rho\sin\theta,\;\rho(\varphi_0)-\rho\cos\theta\big),\quad \theta=n(\lambda-\lambda_0),\qquad
b=A\,u+t
```

and for each $`(\varphi_1,\varphi_2,\lambda_0)`$ on the grid, $`A`$ and $`t`$ are the weighted least squares solution.

```
$ python pipeline/projection.py
fit 3: rms 93.8 px, LCC 30/37, l0 23, 321 of 321 points kept
after the local correction: median 55.8 px, 90% 131.9 px (all points)
```

The best parameters are weakly determined: over eight degrees of latitude, a conic with other parallels plus an affine map
looks almost the same. That does not matter here, because only the composition is used.

What remains is the print's own distortion, and it is smooth: whole valleys are shifted together. So the residuals are
averaged with a Gaussian kernel (sigma 700 px) and added back, fading out over 2200 px beyond the sheet. Near the print the
transform follows the print; far away it is a plain Lambert conic. With residuals $`r_i`$ at the control points $`b_i`$ of weight
$`w_i`$:

```math
x = b+\underbrace{e^{-(D(b)/2200)^2}}_{\text{fades off the sheet}}\;\underbrace{\frac{W}{W+0.05}}_{\text{thin support}}\;\frac{1}{W}\sum_i w_iK_i\,r_i,
\qquad K_i=e^{-|b-b_i|^2/2\sigma^2},\quad W=\sum_i w_iK_i
```

$`D`$ is the distance from the sheet. The middle factor keeps one lone town from dragging a whole region with it.

## Joining Natural Earth to a printed coast

The ground around the sheet, from Italy to the Caucasus, is Natural Earth 1:10m. Every vertex goes through the transform, and
long segments are first cut every 0.05 degrees, since a straight line on the globe is not straight on the map. At the seam
the two coasts meet within 21 to 35 px, and the last points are drawn to the print's.

The graticule is redrawn as curves. It has to pass exactly through the 18 printed crossings, so their residuals are
interpolated with Gaussian radial basis functions (sigma 1500 px), which are exact at the points.

## Battlefields

At battlefield scale the print is more drawing than map. On it, the road from Ioannina to the forts of Bizani is about 1.7
times its true length. No global transform can follow that, and a unit 60 px off stands on the wrong side of a river.

`make_proj` fits each of the 34 battlefields on its own:

1. Take the ten printed towns that matter most around the battlefield, weighted by a Gaussian of the distance.
2. Solve the weighted similarity (scale, rotation, shift) from the georeferenced positions to the printed ones. Four
   parameters cannot fold or shear, so directions stay believable.
3. Pull what is left onto each printed town within about 8 km.
4. A place of the story that *is* a printed town takes that town's dot.

The similarity has a closed form. With georeferenced positions $`g_i`$ and printed ones $`m_i`$, both taken from their weighted
centroids:

```math
\begin{pmatrix}x'\\y'\end{pmatrix}=\begin{pmatrix}p&-q\\q&p\end{pmatrix}\begin{pmatrix}x\\y\end{pmatrix},\quad
p=\frac{\sum w_i\,g_i\cdot m_i}{\sum w_i|g_i|^2},\quad q=\frac{\sum w_i\,g_i\times m_i}{\sum w_i|g_i|^2},\quad
w_i=e^{-(d_i/\sigma)^2}
```

with $`\sigma`$ 1.3 times the battlefield's radius, at least 0.22°. The pull of step 3 averages the residuals $`r_i`$ with weights
$`3e^{-(d_i/0.07^\circ)^2}`$, divided by one plus their sum, so it vanishes away from the towns.

## Going back: the inverse for the terrain

The 3D view needs the opposite direction: for each point of a grid on the map, which longitude and latitude, and so which
height? Step 3 makes the forward map slightly non-injective near a town that is far from its true place, and plain Newton
iteration diverges there; the first full run put one battlefield's ground out by up to 2,500 px.

`tools/terrain_build.py` first walks 40 damped steps with the inverse of the fit's linear part, which cannot fold. Then come up to
15 Newton steps with a numerical Jacobian:

```math
\binom{\lambda}{\varphi}\leftarrow\binom{\lambda}{\varphi}+2^{-h}J^{-1}\big(x-f(\lambda,\varphi)\big),\qquad h=0,1,\dots,7
```

taking the first $`h`$ that brings the point closer, with no step longer than 0.05°. The best answer so far is always kept. All 34
grids agree with the drawing to within 2 px.
