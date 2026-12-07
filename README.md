# Βαλκανικοί Πόλεμοι 1912–1913 · Balkan Wars map

An interactive, digitised version of the Loukopoulos wall map of the Balkan Wars (*Ιστορικοί Χάρται Λουκοπούλου*), with the history of every place, army, battle and treaty on it, in English and Greek.

## Run it

```powershell
python serve.py 8771
```

Then open http://localhost:8771/. The server listens on all interfaces, so other devices on the same network can open `http://<this computer's LAN address>:8771/`. On Windows they also need an inbound firewall rule for port 8771.

No build step: plain HTML, CSS and JavaScript.

## What's in it

- **Map.** A digital base map redrawn from the print: coasts, rivers, borders, the countries' 1912 colours, towns and the print's lettering. You can also switch to the photographed paper map (tiles) or a blend of both.
- **War switch.** Choose both wars, the First (Oct 1912 – May 1913) or the Second (June – July 1913).
- **Playback.** Day-by-day playback of the wars: armies move along their routes, the front lines and held areas change, battles light up, and the dates printed on the map appear once they're reached.
- **Sidebar tabs** (History · Places · Events · Stories):
  - **History:** the story of whatever you click, with Obsidian-style links between places, people, events and army routes, and a "Linked mentions" list on every page.
  - **Places:** a list of places you can search and filter.
  - **Events:** every dated event, all together or one war at a time, phase by phase, with search and filters.
  - **Stories:** guided tours with narration.
- **Battle cards.** The forces, losses, how each battle unfolded, and why it mattered.

## Folders

| Path | What |
|---|---|
| `index.html`, `ui/js/`, `ui/css/` | the viewer |
| `labels.json`, `vectors/`, `insets/` | the lettering and vector layers traced from the print, in canvas pixels |
| `tiles/` | the photographed map as zoomable tiles |
| `stages/` | map stages (held areas, front lines, sieges) through the wars |
| `history/` | place pages (`dossiers.json`), events, phases, people, aliases, tours, battle cards |
