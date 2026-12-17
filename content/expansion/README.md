# Adding Caravan content

The server reads these JSON tables on startup. The Atlas uses the same records. The original ports, goods and ship types live in ../world.json.

## Add a commodity

Add a property inside goods.json, separated from its neighbours by a comma. This example uses existing ports and the box group so feeder ships can carry it.

```json
"vanilla": {"name":"vanilla","price":7400,"group":"box","source":"manila","market":"rotterdam"}
```

The source produces it and the market wants it. Optional life sets the voyage time in game minutes before spoilage begins. Optional requires names a technology needed for carriage.

## Add a mission

Append an object to the missions array of a campaign in campaigns.json. For example, after adding vanilla above, use

```json
{"id":"vanilla-1","name":"First vanilla auction","port":"rotterdam","good":"vanilla","qty":8,"reward":4500}
```

Sell imported cargo at the named port to earn credit. Omit good and set qty to 1 for a port visit. Missions run in array order. A campaign also sets an era, optional brief, and the expertise commodity and bonus value earned on completion.

## Extend the other tables

| File | How to extend it |
| --- | --- |
| ships.json | Copy a hull, set its price, capacity, speed, fuelPerKm, era and cargo groups. Use preservation for refrigerated holds. |
| ports.json | Key by an existing port ID. Set local input, output and import premium. Copy a profile to reuse its art settings. |
| recipes.json | Specify port, input quantities, output and units per batch, minutes, concession price, era and dividend. |
| technologies.json | Copy an effect, set branch, value, cost, minutes and era. Optional after points to one prerequisite. |
| encounters.json | Give the offer a name, choice, cost, duration in minutes and a chart, research or reputation effect with a value. |
| eras.json | Keep entries in increasing order of peak company value, starting at zero. Reference their keys in gated content. |
| projects.json | Set the site port, era, cost, items by good ID and permanent effect and value. |
| rules.json | Tune discovery grants, encounter frequency, used ship offers and project installments. baseGroups assigns original goods to groups. extend adds groups to original hulls. |

Use stable IDs starting with a letter followed by letters, digits or underscores. Mission IDs must be unique within their campaign. Use integer quantities and whole dollars. Back up the save before changing existing records. Removing or renaming IDs, reordering completed missions or changing requirements mid-project may require save migration.

## Check and play

Run from the repository root with the default content selected.

```sh
node --input-type=module -e "import './server/content.ts'"
node --test test/expansion.test.ts test/campaign.test.ts
```

Restart the server and refresh the game. Check the Atlas and try the new entry in play. New effects or objective types need code in server/catalogue.ts for validation, server/expansion.ts for gameplay and public/atlas.js for display.

## Trade, intelligence and port standing

Edit the trade object in rules.json. Restart the server and refresh the browser after editing.

- levels start at zero and increase by imported units sold at each destination. Each premium is a percentage of eligible sales. The new rate starts with the next sale. Sales before this feature have no recorded port totals.
- officeLevel and liveLevel are zero-based level indices. The first enables a permanent regional office purchase. The second gives that port live quotes for free. reportCost buys one snapshot. Neither an office nor a report counts as a physical visit.
- shortage and surplus are stock ratios relative to each port's normal stock. busy is the number of ships in port or headed there that turns the traffic marker orange. symbols maps cargo groups to industry icons.
- priorities maps opportunity types to labels in presentation order. Reorder or remove keys to change the mix. cards limits distinct destinations. Adding a new scoring rule requires a handler in public/trade.js.
- uncertainty sets a display estimate, not a random charge. The half-width as a percentage of expected sales is base plus elapsed and sailing game minutes divided by ageMinutes, plus rival for each competing ship expected before arrival, capped by maximum. Mission rewards and accidents are separate.
- charter.rates sits alongside trade in rules.json. These percentages apply to consecutive fleet charters. An on-time non-charter delivery resets the sequence. sharedPercent is the share of commission kept when also transporting personal goods.


See [Industrial world](INDUSTRY.md) for industry.json, ownership, transport, cargo accounting and recovery.
