# Caravan industrial world

Open **Industry** beside Atlas or click a port on the Industries map layer. Select a district from the header. Each scene is a schematic service map. Use **Enlarge** and scroll to inspect dense facilities. The simulation continues while the map is open.

## A first production chain

1. Visit Rotterdam in the district selector. Select the steel mill. A minority stake shares future operating receipts and expenses. Buy the remaining shares for dispatch control. Check operating costs before buying. The cash flow shown on a site includes its history under prior owners.
2. Keep input buying on. Set the input target to 12, disable automatic sales and apply the policy. Local carriers now source ore and coal if sellers have stock and the cash floor allows it. One steel batch consumes three ore and two coal.
3. In Freight, buy a truck. Schedule a line from the steel mill to the Rotterdam depot for steel, maximum five, keep zero. One vehicle works one recurring service. The maximum unit cost includes purchases and transport. Zero disables the price cap.
4. Select an empty compatible ship at Rotterdam. Under Depot assign a shuttle to Gdańsk with a minimum outbound load of three steel. Leave the backhaul empty unless a supply line will stock the other depot. The vessel pays crew, fuel and tolls and can be delayed or lose cargo.
5. At Gdańsk create another line from the depot to its port market or a compatible owned plant. Retail endpoints accept local demand and staples. A truck can only serve one line at a time. Chain multiple services at depots and prioritise scarce inputs in Freight.
6. In Company set a cash floor for automatic expenses. Manual investments can spend below it. To unwind, pause lines, wait for deliveries, retire attached lines and sell a holding. A ship released during a voyage still carries its cargo.

You can also play as an independent carrier. Serve existing markets without buying any property. Port concessions from the Atlas remain separate from owning a regional plant.

## Material accounting

Industry → Audit compares each commodity across all 160 districts. Its balance is

    opening + extracted or harvested + processed output
    − recipe inputs − consumption − construction − losses
    = markets + vehicles + transit + stores + project deliveries

The opening balance includes the initial market inventories and existing save holdings, including cargo already at sea. The five new inputs listed in startEmpty start at zero on first installation and must be produced. Thereafter, markets in this world do not drift back to target stock. The small legacy test fixture retains its original price model. Regional mines have finite reserves. Farm and fishery harvests are renewable sources, with seasonal yield intervals. Public port mills and inland factories consume their own inputs. Emergency demand removes stock and is recorded as consumption. Lost and spoiled cargo is written off. Active charter cargo leaves the origin market at departure and joins destination stock on arrival.

Quantities are game cargo units, not tonnes of conserved mass. Each recipe specifies its own conversion ratio. Auditing detects unexplained changes per commodity. It does not track the identity of each item after mixing. Labour, energy, fuel, infrastructure purchases, household finances and common carrier fleets are simplified. Vehicle purchases spend cash. Plant construction also consumes local materials. District demographics are aggregates. Independent sites use local market prices and can expand, contract or offer distressed sales. They do not have individual employee or lender simulations.

## Tuning

- industry.json controls district populations, seasonal rates, resource classes, extra recipes, eligible producers, river access, paired land corridors, technologies, fleet costs, storage, household baskets and acquisition rules. City names without overrides use a district label. City names and links are scenario data.
- recipes.json defines the existing port concessions. Inland plants also derive batch quantities, inputs and intervals from those recipes. Extra recipes supply two units by default. To extend the catalogue, give each new good a reachable raw source or a recipe with reachable inputs and at least one producing location.
- Freight operates in game minutes. Cross-district land links take three times the local fare and time. A service reserves receiving space while its cargo travels. The site sale reserve leaves units available for private lines. If a buyer lacks cash or storage, freight waits. Regional depots are distinct from leased market terminals.
- Existing saves preserve site IDs. Back up before removing IDs or changing stock definitions. Test with `node --test test/industry.test.ts test/campaign.test.ts test/expansion.test.ts`.

## Recovery

The original shipping release is tagged `caravan-before-industry-20261217` on origin. Stop the new server before running another on its port. Use the tagged code with a separate copy of the pre-industry SQLite file, setting CARAVAN_DB to that copy. Keep the current database intact. Running old code on an industrial save would leave cargo stranded and bypass the material ledger. SQLite files are local and excluded from Git.
