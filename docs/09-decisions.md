# 9. Decisions

What was chosen, against what, and why. The history of the repository has the dead ends.

| Decision | Instead of | Because |
|---|---|---|
| The merged map's pixels are the only coordinates | longitude and latitude | the map distorts by up to a few hundred pixels; drawing in degrees would move every name off its town |
| No framework, no build step, no dependencies | a bundler and a map library | map libraries expect a real projection, and the hard parts (lettering along curves, dates, battles) are not in them. The app runs from a folder, today and in ten years |
| Winner takes all when merging photographs | weighted average | averages blur two-pixel strokes |
| OCR locates, a transcription reads | OCR text with corrections | 808 of 1,043 regions read, few without an error |
| Trace, then correct the files | re-runnable tracing with exceptions | an exception list grows into a second, worse copy of the data |
| Bake the static map into images | render vectors live | [chapter 4](04-rendering.md): four live versions failed on weak machines |
| Squares are screenshots of the app | a second, offline renderer | one drawing code; the picture cannot differ from the live map |
| Levels vote on bad squares | look at 24,794 pictures | nobody can |
| One canvas for the squares | `<img>` elements in a moved layer | the browser rasters a layer when it likes, a canvas when told |
| Units in 3D as SVG over the canvas | textures in the scene | sharp text and clicks for free, one symbol code for both views |
| Fort heights in the vertex shader | computed in JavaScript | thousands of corners, and they follow the height scale at once |
| Shading by nearest unit | drawn zones | drawn zones claim knowledge that no source has |
| Both calendars, both dates when sources differ | one "right" date | the disagreement is part of the history |
| Unknown stays empty | plausible estimates | a reader cannot tell an estimate from a fact |

## Known limits

- The rivers of eastern Thrace and around Prilep are drawn in pieces, because the print's lines there are broken by lettering.
- A few towns sit up to 270 px from where a projection would put them. That is the print; their neighbours are shifted too.
- The close levels exist only for the main map. Around it the finest far level is enlarged.
- The 3D view drops to about 15 frames per second on a CPU slowed four times ([chapter 6](06-battlefields-in-3d.md)).
- Only Chrome is tested automatically.
- `labels.json` has gaps in its ids where names of the print's inset maps were removed.
