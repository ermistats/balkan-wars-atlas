# Credits

## The map

The main map was drawn after a printed Greek school wall map, *Balkan Wars 1912–1913*, of the Loukopoulos series of historical
maps (historical editing by Ioannis Charitos). The print is not reproduced here: neither the photographs of it nor the merged
image are in this repository. `vectors/paper_texture.jpg` is a patch of blank paper, used as grain.

## Open data

| Data | Used for | Licence and attribution |
|---|---|---|
| [Natural Earth](https://www.naturalearthdata.com/) 1:10m | land, lakes, rivers and towns around the main map | public domain |
| [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data | the ground of the 34 battlefields in 3D | see below |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | positions of villages, hills and forts in the battles | © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| [Wikidata](https://www.wikidata.org/) | positions of places | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [GeoNames](https://www.geonames.org/) | positions of places | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Where a position comes from is noted with it, in the `src` field of `history/battle_stories/src/*.json`.

**Elevation.** The Terrain Tiles combine several sources. For this region:
- SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey;
- ETOPO1 global terrain data, U.S. National Oceanic and Atmospheric Administration;
- EU-DEM: produced using Copernicus data and information funded by the European Union.

## Sources of the history

The texts were written for this atlas. Each page links the sources of its facts, about 2,000 links in all. The ones used most:

- General staff histories and army accounts in Greek, Bulgarian, Serbian and Turkish, among them the official Serbian history
  digitised by [Veliki rat](https://velikirat.rs/), the [Hellenic Navy's Averof museum](https://averof.hellenicnavy.gr/) and
  the [Hellenic Army](https://army.gr/);
- contemporary books at the [Internet Archive](https://archive.org/), [Project Gutenberg](https://www.gutenberg.org/) and
  [Wikisource](https://en.wikisource.org/), among them Price, Cassavetti and Trapmann;
- [Wikipedia](https://www.wikipedia.org/) in English, Greek, Bulgarian, Turkish, Serbian, Macedonian, Romanian, Albanian,
  Italian, Russian and German.

## Software and type

- [Inter](https://rsms.me/inter/) by Rasmus Andersson, [SIL Open Font License 1.1](https://openfontlicense.org/), loaded from
  Google Fonts.
- The app uses no libraries. The tools use NumPy, SciPy, Pillow, OpenCV, scikit-learn, scikit-image and Shapely.
