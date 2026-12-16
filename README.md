# Caravan

A small browser trading game to play in a work tab. Buy goods where they are
cheap, haul them by cart, sell where they are wanted. Prices move when you trade
and recover over time; prices in other towns are only known as of the last time
you heard.

## Run

Needs Node 22.18 or newer. No npm packages.

```bash
node server/main.ts
```

Then open http://localhost:8080. For testing, `SPEED=10` makes trips ten times
faster and `PORT` changes the port:

```bash
PORT=8137 SPEED=10 node server/main.ts
```

The world is saved in `data/world.db` (SQLite). Delete that file to start over.

## Layout

- `content/world.json`: the world itself. Towns (position, look, what they make and
  need), goods, roads (path on the map, travel time, danger, toll, kind: road, mountain
  pass or ferry), seasons and economy numbers. Add a town or road here; the server
  checks the file on start and refuses to run if a road doesn't connect two towns.
- `server/content.ts`: loads and checks `content/world.json`.
- `server/world.ts`: the rules. Plain data and pure functions, no HTTP or database:
  markets with production and consumption, seasons, events, NPC merchants.
- `server/main.ts`: HTTP server, JSON API (`GET /api/state`, `POST /api/act`), ticking, saving.
- `public/`: the browser side. `sprites.js` is the only file that knows what things look like,
  and maps names to tiles in `public/tiles.png`.
- `assets/kenney-1bit/pack/`: the unpacked 1-Bit Pack. `public/tiles.png` is its
  `Tilesheet/colored-transparent_packed.png` (49 x 22 tiles of 16 px, no spacing).

## Credits

Tiles: [1-Bit Pack](https://kenney.nl/assets/1-bit-pack) by Kenney, CC0.

## Rules for working on it

- The server decides everything. The browser only shows state and sends actions,
  and only receives what the player is allowed to know (live prices only where
  they have a cart).
- One system at a time, and play it before adding the next.
