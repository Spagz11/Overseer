# Overseer — Game Design Document (working title)

> Status: **Pre-production / ideas.** Nothing here is final. Edit freely.

## 1. Pitch

You are not a character. You are the unseen **Overseer** — part ruler, part god —
watching over a small band of settlers on an untouched landscape. You plan where
they build and what they work on, and you can reach down with divine power to
bless, punish, reshape land, or change the weather. Over generations the
population grows, specializes, and advances through eras — from a camp of
foragers to a thriving town.

Inspirations: *Manor Lords* (organic settlement growth, realistic villagers,
resource chains), *Black & White* / *Populous* (god powers, belief), *Banished*
(survival pressure, generations).

**Platform:** iPhone only, portrait-free **landscape** play, touch-first.

## 2. Design pillars

1. **Indirect control.** You never move a single villager by hand. You set
   intentions (zones, buildings, priorities, miracles); the people act on their own.
2. **A living population.** Every villager is simulated: age, needs, job, family,
   mood, faith. The town feels alive when you zoom in.
3. **Organic growth.** Roads and plots follow terrain. Towns look hand-grown, not grid-stamped.
4. **Power has a cost.** Miracles spend **Faith**, which the people generate only if
   they believe in you. Abuse fear and they obey but stop thriving. Neglect them
   and belief fades.
5. **Built for the phone.** Short sessions, one-thumb friendly, readable at small
   size, pauses cleanly, saves constantly.

## 3. Core loop

```
Observe the town  →  Plan (zone / build / assign)  →  Villagers gather, haul, build
       ↑                                                        ↓
  Faith & events  ←  Population grows, needs rise, eras unlock  ←  Resources accumulate
```

Moment to moment: pan around, check needs, place a building, nudge priorities,
spend Faith on a miracle when things go wrong (drought, fire, raid, disease).

## 4. The Overseer's two hands

### Ruler hand (planning) — free, but slow to take effect
- **Zones:** draw areas for housing, farmland, pasture, woodland (protected/logging).
- **Buildings:** place from a radial menu; villagers construct them using real materials.
- **Roads:** drag a path; villagers also wear their own dirt paths over time.
- **Priorities:** sliders for job focus (food / building / materials / faith).
- **Laws/edicts (later eras):** rationing, tithes, festivals, conscription.

### Divine hand (miracles) — instant, costs Faith
| Miracle | Effect | Notes |
|---|---|---|
| Rain | Ends drought, boosts crops | Too much → floods |
| Blessing | Raises mood/productivity in an area | |
| Heal | Cures sickness in an area | |
| Terraform | Raise/lower/flatten land, create water | Expensive |
| Smite | Lightning strike — destroys, terrifies | Increases **Fear**, lowers **Love** |
| Fertility | Boost births / crop growth | |
| Omen | Reveals fog of war / warns of disasters | |

**Belief model:** Faith is generated from shrines and worship. Two axes —
**Love** and **Fear** — shape how villagers react. Loved gods get willing workers
and growth bonuses. Feared gods get obedience and fewer crimes, but lower happiness.

## 5. Population simulation

Each villager (target: up to ~300–500 on screen on iPhone) has:
- **Age** (child → adult → elder → death), **sex**, **family/household**
- **Needs:** food, shelter/warmth, water, rest, social, faith
- **Job & skill** (skills improve with practice and are passed to apprentices)
- **Mood**, **health**, **belief (love/fear)**
- **Traits** (later): lazy, devout, brave, curious…

Growth: households form when there is free housing and food surplus. Children
grow up and take jobs. Migrants arrive if the town is attractive.

## 6. Resources & production chains (initial)

| Tier | Resources | Source |
|---|---|---|
| Raw | Wood, Stone, Berries, Game, Fish, Water, Clay | Forest, quarry, wild, rivers |
| Farmed | Grain, Vegetables, Livestock, Wool | Fields, pastures |
| Processed | Planks, Flour→Bread, Bricks, Cloth, Tools | Sawpit, mill, bakery, kiln, weaver, smithy |
| Spiritual | Faith | Shrine → Temple → Cathedral |

Everything is physically hauled — stockpiles and storehouses matter, and distance matters.

## 7. Eras (evolution)

1. **Wanderers** — camp, foraging, hunting, the first shrine. Learn to trust the Overseer.
2. **Settlement** — huts, farming, woodcutting, basic storage.
3. **Village** — trades, stone, markets, families multiply.
4. **Town** — walls, guilds, temples, trade caravans, laws.
5. *(stretch)* **City** — districts, festivals, wonders.

Era advance requires population + key buildings + Faith threshold.

## 8. Threats & events

Seasons (winter food/firewood pressure), drought, flood, fire, disease, wolves,
bandit raids (later), crop blight, internal unrest if Fear is too high or needs are unmet.
Each threat should be answerable by **either** planning (prevention) **or** a
miracle (cure) — a core tension between the two hands.

## 9. World

- Procedurally generated map from a seed: terrain height, rivers, forests,
  fertile soil, stone/clay deposits.
- Fog of war revealed as the town expands (or by the Omen miracle).
- Day/night cycle and four seasons with visible change (snow, autumn colors).

## 10. Phone UX

- **Landscape**, full-screen web app on the Home Screen.
- **Gestures:** 1-finger drag = pan, pinch = zoom, tap = select/inspect,
  long-press = context radial menu, two-finger rotate = *(maybe)*.
- **Thumb zones:** build menu bottom-right, miracles bottom-left, time controls top.
- **Speed:** pause / 1× / 2× / 4×.
- **Autosave** on every app background + every in-game day. Multiple save slots.
- Haptics are limited on iOS web, so visual and audio feedback carry the response instead.
- Must respect the iPhone notch/Dynamic Island and home-bar safe areas.

## 11. Scope: first playable (MVP)

Goal: a small, satisfying loop, playable on the phone.
- Generated map (one biome), pan/zoom
- 10–20 villagers with needs: food, shelter, rest
- Resources: wood, stone, berries, grain
- Buildings: hut, storehouse, woodcutter, gatherer, farm field, shrine
- Faith + 2 miracles (Rain, Blessing)
- Seasons (summer/winter), births and deaths
- Save/load

Everything else waits until the MVP is fun.

## 12. Open questions

- Final name?
- Combat at all, or purely survival + disasters?
- Is there a "win" state, or only endless sandbox + era milestones?
- Art direction: painterly vs. clean flat vs. pixel art?
- Sound/music: needed for MVP?
