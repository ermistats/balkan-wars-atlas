# 7. Data model

Plain JSON and GeoJSON files, read whole by the browser. There is no database and no server code. Everything can be
diffed, and a mistake in a date is one line in a commit.

**Coordinates** are pixels of the merged map (x right, y down), also in the GeoJSON files, which therefore do not follow the
standard's longitude and latitude. Real coordinates, where known, are in `lon` and `lat`.

**Dates** come in pairs. The Balkan states used the Julian calendar, 13 days behind: `date_os` is the date they wrote,
`date_greg` ours. Thessaloniki fell on 26 October 1912 to those who took it, and on 8 November to the newspapers in Paris.

## Files

| File | Records | What |
|---|---|---|
| `labels.json` | 630 | names on the map: category, text, box |
| `history/dossiers.json` | 541 | places: before the wars, each war, after, sources |
| `history/events.json` | 186 | events, 1912 to 1914 |
| `history/people.json` | 108 | commanders, monarchs, politicians |
| `history/battle_cards.json` | 43 | sides, strength, losses, phases of a battle |
| `history/battle_stories.json` | 34 | battles step by step ([chapter 8](08-battle-stories.md)) |
| `history/tours.json` | 8 | stories that lead over the map |
| `history/aliases.json` | 605 | other names of places, people and events |
| `history/phases.json` | 12 | phases of the wars, for the timeline |
| `stages/` | 12 | who held what at twelve dates, and what changed in between |
| `vectors/` | 13 layers | coast, sea, lakes, rivers, states, borders, towns, army routes |
| `history/terrain/` | 34 | elevation grids |

About 2,000 different sources are linked, on the page they support.

```mermaid
erDiagram
  LABEL ||--o| DOSSIER : "label_ids"
  DOSSIER ||--o{ EVENT : "place_key"
  EVENT }o--o{ PERSON : "commanders, event_ids"
  EVENT ||--o| BATTLE_CARD : "event id"
  BATTLE_CARD ||--o| BATTLE_STORY : "card_id"
  BATTLE_STORY ||--|{ STEP : steps
  BATTLE_STORY ||--|{ UNIT : roster
  BATTLE_STORY ||--o{ WORK : works
  STEP }o--|{ UNIT : "units, moves"
  BATTLE_STORY ||--|| TERRAIN : id
  STAGE }o--o{ EVENT : event_ids
```

## Disagreeing with the source

The map says one thing, the historians another, and the historians also differ. The model keeps the disagreement:

- `date_os` is the date on the map; `history_date_os` the one the records support; `date_note` says who says what.
- `map_text` is what is printed; `verified` says how it compares with the records: `match`, `partial`, `mismatch`,
  `unverified` or `not_on_map`.
- Strengths and losses carry a note when the sources differ, and stay empty when no source gives a figure.
- A commander nobody names is left out. Ottoman regiments often have none.
- A route that is not on the print has `printed: false` and is drawn lighter.

## Links between pages

Texts are plain text, without markup for links. [`ui/js/links.js`](../ui/js/links.js) finds the names in them when a page
opens:

1. All names and aliases are normalised: one character in, one out, so that a match's position is also its position in the
   original text. Accents and case are dropped.
2. They are indexed by first word, longest first, so "Battle of Kilkis" wins over "Kilkis".
3. An alias that leads to two pages is dropped. A general and a diplomat were both called Toshev; a wrong link
   is worse than none.

The same scan over all texts, run once in idle time, gives every page its list of pages that mention it.

## Stages: territory as paint

The twelve stages are not twelve drawings. [`pipeline/stages/engine.py`](../pipeline/stages/engine.py) treats a stage as paint on
land. A new stage is a copy of the last with strokes over it:

```python
state.paint(area, 'greece', 'Greek-held Macedonia', frm=['ottoman_empire'])
```

The stroke is clipped to the coast, taken only from the states in `frm`, and subtracted from their pieces. So two states can
never overlap and no land can be lost, and the difference of two stages *is* the list of what changed hands. Fronts are
computed too: the border between two states at war, where they touch.
