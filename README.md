# Caravan Shipping

You run a shipping company: buy cargo where it is cheap, sail it between real ports,
sell where it is wanted, take on contracts, set ships on liner services, lease terminal
space, and grow the fleet. Money is in US dollars.

The code still uses its original names, which are also in the save format: a ship is a
"cart", a port a "town", a sea lane a "road", a liner service a "driver", a contract a
"guild order", terminal space a "warehouse", and cash is `coins` (in dollars).
`economy.moneyScale` in `content/world.json` (1000) scales the rules' fixed costs to
dollars; the seven-town test world keeps scale 1.

A small browser trading game to play in a work tab, on the real world map. Buy
goods where they are cheap, ship them between 160 real ports, sell where they are
wanted. Prices move when you trade
and recover over time; prices in other towns are only known as of the last time
you heard.

## Guild commissions

Follow eight optional orders around the world, starting with five steel from
Rotterdam to Istanbul. Click either town in the order to inspect it or plan travel.
The gold diamond marks the destination. Buy at the named source while the
order is active to seal goods, then sell at the destination for normal market
prices. The guild pays a one-time bonus when the full quantity arrives and
sells. Multiple carts and trips count together. Cargo bought before the order
started remains ordinary stock. Free trading continues after the final order.

Drag to pan, use the wheel or zoom buttons, and choose Fit map to reset.
The travel journal records trades, guild rewards and news.

The map stays visible during trade and travel. Choose 1, 5 or Max to set the
batch limit. Market buttons show units and total coins at current stock levels.
The server rejects stale batch prices. Trade margin subtracts the average
purchase cost of sold goods, excluding tolls and guild bonuses. Cargo from
older saves without cost data shows no margin until sold through.

## Trading tools

- **Ledger** ranks loads from the selected cart's town using live local quotes
  and the last observations elsewhere. Older estimates drift toward typical
  local supply over time. The Prices tab keeps the actual observations.
  Rank by coins per game minute or total trip profit. Buying and selling move stock one
  unit at a time. Estimates include fastest-route tolls, but exclude losses,
  guild bonuses, storage rent and future market changes. The risk percentage
  combines ordinary road hazards. Rivals' destinations are visible, their
  cargo is private. Buy, send and sell are separate decisions.
- **Prices** keeps up to 32 observations per town. Carts sample prices while
  parked every five game minutes, on visits and when trading. Rapid changes
  are grouped. Charts space observations evenly and leave unseen markets
  frozen at the last quote. A warehouse alone gives no new price information.
- **Storage** costs 12 coins for 80 spaces for one season's length (120 game
  minutes). A cart in town can deposit unsealed goods or collect them.
  Expired leases allow free withdrawals and never renew automatically.
  Stored goods retain their purchase cost. Only the quantity still needed for
  a guild order is sealed.

Autumn increases grain and wine output. Winter draws down grain reserves
and raises cloth demand. Local buying rushes create shortages that attract
nearby merchants. Large deliveries can saturate a market until consumption
and stock recovery bring prices back toward normal. Spice and wine react
more strongly than salt and tools.

## Company and drivers

Open **Company** to see cash, inventory at acquisition cost, fleet value,
seven days of earnings, today's accounts (UTC), cart results and the best
goods and journeys. Book value includes the starter cart at replacement cost.
Profit counts sales less the cost of goods sold, lost cargo, tolls, wages
and rent, plus guild bonuses. Cart results include the rent paid by that cart.
Journey margins group sales by the last dispatched origin and destination.
Tracking starts with the first recorded activity. Unpriced legacy inventory
and the proceeds from selling it are excluded from value and profit respectively.

Park an empty cart and choose **Company → Set up driver**. Pick one road,
an outbound load and a return load (or Empty). Limits apply to every unit,
including the last one after the price moves. **Hire and start** puts that
cart on repeat immediately. Each departure costs 2 coins plus 1 per three
game minutes rounded up, plus any toll. Winter pass delays affect wages.
The driver follows your limits even if you set a loss-making route.

A failed limit, insufficient coins, short supply or a bandit strike pauses
the route until **Retry now** or **Release driver**. Paused drivers are free.
Releasing during travel leaves the current trip and cargo intact. Drivers
use normal market stock and guild rules and continue during offline catch-up.
After a minute away the browser can show arrivals, profit and paused drivers
since the last visible session, using local storage for this world.

## Economy playtests

Run `node scripts/balance.ts 21 farm mill longhaul circuit ledger scout patient`
for independent four-season playthroughs. The script starts fresh worlds in
memory with matching seeds and uses normal player actions. It advances time
in one-minute steps, includes guild payments and deducts upgrades from cash.
Median earnings cover completed trips. The other columns are averages.

Fixed routes repeatedly buy the local specialty, even when the last shipment
flooded the destination. The ledger trader chooses estimated profit per minute.
The scout visits all seven towns first, then uses the ledger. The patient
trader ranks total profit and waits at least 15 minutes between departures.
For adaptive strategies the batch size is the cart capacity goal.
Set `BATCHES=10,20`, `PAUSE=15` or `SEED=9001` in the environment to vary
load sizes, minimum time between departures or starting seed.

The coin can be rebuilt with `blender -b --factory-startup --python assets/coin.py`.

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

Run the in-memory checks of trading, market history, storage, deliveries and save
recovery. They use the small seven-town test world in `test/fixture` and leave the
SQLite save alone:

```bash
CARAVAN_CONTENT=test/fixture node --test test/*.test.ts
```

## Ships and fuel

Four ship types, bought in the shipyard (bottom of the Cargo tab):

| Type | Price | Capacity | Speed | Fuel | Carries |
|---|---|---|---|---|---|
| Feeder | $250,000 | 10 containers | 1x | $2/km | textiles, electronics, coffee, spice, wine, cars, steel |
| Bulk carrier | $400,000 | 30 holds | 0.8x | $3/km | grain, coal, ore, timber, steel |
| Tanker | $450,000 | 25 tanks | 0.85x | $3.50/km | oil |
| Container ship | $900,000 | 40 containers | 1.2x | $5/km | the feeder's goods |

You start with a feeder; the oil, ore and coal contracts need a tanker or a bulk
carrier. Fuel is paid at departure by distance and shows on every route button. When
fuel and tolls make a different way round cheaper, the port panel offers a
**Cheapest** route next to Fastest and Safest: a feeder saves money going round the
Cape instead of paying the Suez toll, a big container ship does not. Types live in
`shipTypes` in `content/world.json`. Ships are drawn as hulls by type (containers,
tank deck, bulk hatches), turned to their heading, with a wake while sailing.

## Canal crises

Now and then a ship grounds in the Suez Canal or drought limits the Panama Canal
(about once every eight game hours, for one to two hours). It is world news: everyone
hears it and a banner shows over the map. Every route through that canal takes 2.5x
(Suez) or 1.8x (Panama) as long while it lasts, so the pathfound alternatives, round
the Cape or across the other canal, often become the fastest way. Route buttons mark
affected routes with "canal queue".

## Your company

Rename your ships (the pencil next to a ship's name) and your company (the pencil in
the Company tab). Hover over a port or ship on the map for a quick summary: country,
size, what a port makes and wants, where a ship is bound.

To play-test without touching your real save, point the server at another file:
`CARAVAN_DB=/tmp/test.db PORT=8138 node server/main.ts`.

## Ports and real trade data

160 real ports in 83 countries, listed with a size tier (hub, large, medium, small)
in `content/ports.json`. Tiers are estimates from published port throughput rankings;
bigger ports stock more and move more goods, so one load moves their prices less.

What each port makes and wants comes from real 2022 trade figures (UN Comtrade):
each country's exports and imports of the twelve goods, split over its ports, become a
signal per good from -1 (big importer) to +1 (big exporter) that sets the port's price
level and production. The split is port by port: ports in `content/ports.json` list
the goods they are known for (Houston oil and grain, Port Hedland ore, Norfolk coal),
and a port takes a far bigger share of its country's trade in its focus goods. With no
focus in a country for a good, port size decides. Six countries
that did not report for 2022 (Russia, Algeria, Bangladesh, Venezuela, Libya, Sudan)
use rough estimates, marked as such in `content/ports.json`.

```bash
node scripts/fetch-trade.ts <cache dir> <ne_110m_admin_0_countries.geojson>   # only to refresh content/trade-2022.json
node scripts/build-ports.ts [ne_110m_admin_0_countries.geojson]                # ports.json + trade -> world.json
node scripts/build-map.ts <ne_50m_land.geojson> [preview.png]                  # lanes between all ports, ~75 s
```

The map shows NASA Blue Marble satellite imagery (public domain, loaded by the browser
from NASA GIBS, so it needs internet access); the button next to the zoom buttons
switches to the pixel map, which also shows wherever tiles are still loading.

## The world map

The map is a land/sea grid of the real world at 0.25 degrees per cell (1440 x 560,
from 80°N to 60°S), built from Natural Earth coastlines. Ships do not follow drawn
roads: `scripts/build-map.ts` pathfinds a sea lane between every pair of ports,
avoiding land and Arctic pack ice, and keeping a little away from coasts and stormy
high latitudes. Where the fastest lane crosses pirate or storm zones, it also finds a
safer one (Rotterdam to Shanghai: the Suez route, or the safe Panama route). Lane time
is distance at 250 km per game minute, plus 2 minutes in port.

`content/geography.json` holds what the coastline data can't: canals and straits
narrower than a cell (Suez and Panama charge tolls), danger zones, and the landmarks
that name lanes. After changing ports or geography, rebuild the lanes:

```bash
node scripts/build-map.ts path/to/ne_50m_land.geojson preview.png
```

The land file is Natural Earth's public-domain `ne_50m_land.geojson`
(github.com/nvkelso/natural-earth-vector, 1.6 MB). It is not committed; the generated
`content/map.json` is. `PEEK="north,west,south,east"` prints that box of the grid as
text, for checking a strait. Saves from the old seven-town map start a fresh world.

## Layout

- `content/world.json`: goods, ports (real latitude and longitude, what they make and
  need), guild orders, seasons and economy numbers. Edit by hand, then rebuild the map.
- `content/geography.json`: canals, straits, danger zones and lane names.
- `content/map.json`: the generated land grid and sea lanes. Do not edit.
- `server/content.ts`: loads and checks the content (`CARAVAN_CONTENT` picks another
  folder, as the tests do).
- `server/world.ts`: the rules. Plain data and pure functions, no HTTP or database:
  markets with production and consumption, seasons, events, NPC merchants.
- `server/main.ts`: HTTP server, JSON API (`GET /api/state`, `POST /api/act`), ticking, saving.
- `public/`: the browser side. `worldmap.js` paints the world from the grid; `sprites.js`
  maps names to tiles in `public/tiles.png` (ships, goods icons).
- `assets/kenney-1bit/pack/`: the unpacked 1-Bit Pack. `public/tiles.png` is its
  `Tilesheet/colored-transparent_packed.png` (49 x 22 tiles of 16 px, no spacing).

## Credits

Coastlines and countries: [Natural Earth](https://www.naturalearthdata.com/), public domain.
Satellite imagery: NASA Blue Marble Next Generation via [NASA GIBS](https://www.earthdata.nasa.gov/gibs), public domain.
Trade figures: [UN Comtrade Database](https://comtradeplus.un.org), 2022.
Tiles: [1-Bit Pack](https://kenney.nl/assets/1-bit-pack) by Kenney, CC0.

## Rules for working on it

- The server decides everything. The browser only shows state and sends actions,
  and only receives what the player is allowed to know (live prices only where
  they have a cart).
- One system at a time, and play it before adding the next.
