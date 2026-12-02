# Overseer — Game Design Document

> Status: **Pre-production / ideas.** Nothing here is final. Edit freely.

## 1. Pitch

You are the **Overseer**: an unseen guiding hand over a medieval population. You
are not a character, a lord, or a god. The people never know you exist. You decide
where they settle, what they build, what they work on, and when they take up arms.
They live their own lives inside the plans you set.

Starting from a handful of families with an ox cart in a forest clearing, the
settlement grows through generations into a fortified town. It survives harsh
winters, poor harvests, disease, bandits, and the occasional war with
neighbouring realms.

**Endless.** There is no win screen. You play until the settlement falls, or forever.

Inspirations: *Manor Lords* (look, organic growth, villager realism, levies and
battles), *Banished* (survival pressure, generations), *Kingdoms and Castles*
(readable top-down town on a small screen).

**Platform:** iPhone only, **landscape**, touch-first.

**Realistic time scale:** one in-game year takes roughly 30–60 real minutes at 1×.
Villagers live for decades, so a settlement's history spans many play sessions.

## 2. Design pillars

1. **Realism and depth over arcade.** This is a long-form game meant to be played
   for weeks, not minutes. Pacing is slow and deliberate. Decisions have lasting
   consequences, logistics and seasons matter, and success comes from good
   planning rather than fast tapping. No power-ups, combos or score chasing.
   Systems interlock: a bad harvest leads to hunger, then weaker levies, then a
   tempting target for raiders.
2. **Invisible hand.** You give intentions (zones, buildings, jobs, policies, army
   orders), never direct commands to one villager. The people do the rest.
3. **Survival first.** Food, firewood, shelter and health are a constant concern.
   Winter is a real threat.
4. **A living population.** Every villager is simulated: age, family, needs, job,
   skills, mood. Zoom in and you can watch individual lives.
5. **Organic growth.** Roads and plots follow terrain. Towns look hand-grown, not
   grid-stamped.
6. **War is rare but serious.** Peace is the norm. When war comes, the farmers and
   craftsmen are the ones who fight and die, and the economy feels it.
7. **Built for the phone.** Short sessions, readable at small size, pauses cleanly,
   saves constantly.

## 3. Core loop

```
Observe  →  Plan (zone / build / assign / set policy)  →  Villagers gather, haul, build
   ↑                                                              ↓
Threats (winter, famine, disease, raids, war)  ←  Population grows, needs rise, settlement develops
```

## 4. Your tools as Overseer

- **Zones:** draw housing plots, farm fields, pasture, logging or protected woodland.
- **Buildings:** place from a radial menu. Villagers build them with real materials
  hauled to the site.
- **Roads:** drag a path. Villagers also wear their own dirt tracks over time.
- **Work priorities:** assign families to workplaces and set job priorities
  (food / construction / materials / military).
- **Policies (as the town develops):** rationing, taxes/tithes, festivals,
  conscription levels, trade rules.
- **Military orders:** raise levies, form units, place units, set formation and
  stance, attack, retreat.

No miracles and no faith system. Everything happens through ordinary means.

## 5. Population simulation

Each villager (target: ~300–500 simulated on iPhone) has:
- **Age** (child → adult → elder → death), **sex**, **household**
- **Needs:** food (variety matters), water, warmth/firewood, shelter, rest,
  clothing, social life, safety
- **Job & skills** (improve with practice and pass to apprentices)
- **Mood**, **health**, **loyalty** (to the settlement; low loyalty → emigration or unrest)
- **Military:** equipment owned, training level, wounds
- **Traits** (later): hardworking, lazy, brave, cowardly…

Growth: new households form when there is free housing and a food surplus.
Children grow up and take jobs. Migrants arrive when the town is attractive.
They leave when it is miserable.

## 6. Resources & production chains

| Tier | Resources | Source |
|---|---|---|
| Raw | Timber, Firewood, Stone, Clay, Iron ore, Berries, Game, Fish, Water | Forest, quarry, mine, wild, rivers |
| Farmed | Grain, Vegetables, Flax, Livestock, Wool, Hides, Honey | Fields, pastures, apiaries |
| Processed | Planks, Flour→Bread, Bricks, Linen/Cloth, Leather, Iron, Tools, Ale | Sawpit, mill, bakery, kiln, weaver, tannery, smelter, smithy, brewery |
| Military | Spears, Shields, Bows/Arrows, Helmets, Gambesons, Mail, Swords | Armourer, fletcher, weaponsmith |

Everything is hauled on foot or by ox cart. Storage and distance matter.

### 6a. Visible logistics (core rule)

**Nothing teleports.** Every unit of every resource exists as a physical object in the
world, and you can watch it travel from source → workshop → use:

1. **Harvest** is animated at the source (a tree is chopped, shudders, falls and is limbed).
2. **Transport** matches the good: logs are dragged by rope (later by ox), planks carried on
   the shoulder, stone in arms or on a barrow, grain in sacks, berries in baskets.
3. **Destination** is chosen by need: a construction site waiting for it first, then a
   workshop that consumes it, then storage.
4. **Craftsmen** visibly convert goods at their workplace (sawyer saws logs into planks
   on a trestle; outputs pile up until hauled away).
5. **Construction** consumes delivered piles stage by stage: staked outline → stone
   footing → timber posts → beams → wattle-and-daub walls → rafters → thatch.

| Resource | Harvest animation | Moved as | Typical next step |
|---|---|---|---|
| Timber | Fell, watch fall, limb | Dragged log | Construction site, saw pit, log yard |
| Planks | Sawn at the saw pit | Shoulder load | Construction site, storehouse |
| Firewood | Split at the woodshed | Armful | Houses (winter heating), storehouse |
| Stone | Quarried with pick and wedge | Arms / barrow / ox cart | Footings, walls, mason |
| Clay | Dug at the riverbank | Basket | Kiln → bricks / pottery |
| Grain | Reaped with sickles, sheaves stooked | Sacks / cart | Granary → mill → bakery |
| Berries / herbs | Picked into baskets | Basket | Storehouse / market |
| Game | Hunter carries carcass | Shoulder | Butcher → meat + hides → tanner |
| Fish | Nets / lines from the bank | Basket | Smokehouse / market |
| Iron ore | Mined | Cart | Smelter → smithy → tools / weapons |

Implemented so far: the full timber → planks → construction chain (see `src/sim/settlement.ts`).
The other chains use the same item, reservation and hauling system.
Trade with travelling merchants can fill gaps (sell surplus, buy what you lack).

## 7. Development stages (endless progression)

1. **Camp** — carts and tents, foraging, the first log houses.
2. **Hamlet** — farming, woodcutting, storehouse, granary.
3. **Village** — crafts, market, church/meeting hall (social, not religious mechanics), a palisade.
4. **Town** — stone buildings, guilds, walls, garrison.
5. **Endless** — keep growing, expand into neighbouring regions, upgrade defences,
   and handle bigger threats as the settlement gets richer and more tempting to raid.

Stage upgrades need a minimum population, key buildings and wealth. They unlock new
buildings and policies.

## 8. Combat & army

**Philosophy:** survival-oriented. Most years are peaceful. Conflict comes as
rare but dangerous events. Fighting costs lives, labour and equipment, so avoiding
or ending wars quickly is usually wise.

### Army composition
- **Levies:** ordinary villagers called up from their jobs. Their quality depends
  on the equipment in storage and their training. While they fight, their jobs sit
  empty (fields go unharvested, smithies go cold).
- **Militia / Garrison (later):** a small group of full-time soldiers paid in coin
  and food. Better trained, but they don't produce goods.
- **Mercenaries (later):** hired for coin when desperate. Reliable while paid.

### Unit types (initial)
Spearmen, Archers, Shield/Infantry, *(later)* Crossbowmen, Light cavalry.

### Battle model (real-time, phone-friendly)
- Units are blocks of soldiers (~10–30 each), shown as many small figures.
- Tap a unit, then tap the ground to move it. Drag to set facing. Buttons set
  formation (tight/loose), stance (hold/advance/skirmish) and retreat.
- Morale, fatigue, flanking, terrain (hills, forests, rivers), and ranged vs. shield matter.
- Pause / slow-mo during battles for phone-sized decision making.
- Wounded villagers return home to recover. The dead are mourned, and their households suffer.

### Threats and wars
| Threat | Frequency | Notes |
|---|---|---|
| Wolves / bears | Common, small | Hunters or a few levies |
| Bandit raids | Occasional | Grow with your wealth; target storehouses and outlying farms |
| Rival lord war | Rare (every few years) | Declared over borders/resources; ends by battle, siege or negotiated peace |
| Rebellion | Rare, self-inflicted | If loyalty collapses |

Defences: watchtowers (early warning), palisade → stone walls, gates, a garrison.

### Map & regions
The world is split into **regions**. You start in one and can later settle or
claim neighbouring regions (each with different resources). Rival realms hold
other regions. Wars are fought over these.

## 9. World & look

- **Setting:** late-medieval Central Europe. Rolling hills, dense mixed forests,
  meadows, rivers, mud tracks, timber-framed houses, thatch and shingle roofs.
- **Visual target:** capture the *mood* of Manor Lords in a lightweight 2D form.
  Muted, natural, earthy palette. Soft sunlight with long shadows. Morning mist.
  Grass that shifts with the wind. Snow-covered winters and golden autumns.
- **Camera:** top-down tilted to a **three-quarter (2.5D) view** that you can zoom
  from a regional overview down to individual villagers.
- Procedurally generated regions from a seed: terrain height, rivers, forests,
  fertile soil, stone/clay/iron deposits, wildlife.
- Day/night cycle, four seasons, weather (rain, fog, snow, storms).

Art direction, asset sources and the art request process are in [ART_DIRECTION.md](ART_DIRECTION.md).

## 10. Survival & events

Seasons drive everything. Winter needs stockpiled food and firewood, and crops fail
in drought. Other events: disease outbreaks (water and hygiene help), fire (wooden
towns burn, so add wells and spacing), poor harvests, harsh winters, wandering
migrants, merchant visits. Each threat should be preventable through good planning.

## 11. Phone UX

- **Landscape**, full-screen web app on the Home Screen.
- **Gestures:** 1-finger drag = pan, pinch = zoom, tap = select/inspect,
  long-press = context radial menu.
- **Thumb zones:** build menu bottom-right, army/policy menu bottom-left,
  time controls and resources top.
- **Speed:** pause / 1× / 2× / 4×. Auto-pause on important events (raid spotted,
  war declared, starvation).
- **Autosave** when the app goes to the background and once per in-game day. Multiple save slots.
- Respect the iPhone notch/Dynamic Island and home-bar safe areas.

## 12. Scope: first playable (MVP)

- One generated region, pan/zoom, seasons (summer → winter)
- 10–20 starting villagers with needs: food, firewood, shelter
- Resources: timber, firewood, stone, berries, grain
- Buildings: log house, storehouse, woodcutter, firewood splitter, forager, farm field
- Births, ageing, deaths, migration
- **Combat MVP:** wolf attacks + one bandit raid event; raise levies with spears;
  simple move/attack/retreat
- Save/load

Armies of rival lords, regions, trade and walls come after the MVP is fun.

## 13. Decisions log

- **Name:** Overseer.
- **Art style:** painterly 2.5D (can be revisited later).
- **Art sources:** free CC0/CC-BY packs, procedural generation, and AI art made
  by the owner from prompts written for them.
- **Tone:** realistic and long-form, not arcade.
- **Visible logistics:** every resource is physically harvested, moved and used (§6a).
- **View:** a tilted 3D camera is being evaluated against the 2D view (see TECH_PLAN.md).

## 14. Open questions

- **Subtle unseen influence?** Should the Overseer have any hidden nudges, or stay
  purely a planner? Default: purely a planner.
- Sound/music for the MVP? (Default: ambient nature sounds only.)
