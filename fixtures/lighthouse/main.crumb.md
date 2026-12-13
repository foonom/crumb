---
id: the-lighthouse
title: The Lighthouse
start: start
version: 0.1.0
vars:
  trust: 1
  hasKey: false
  inventory: []
  note: ""
characters:
  mara:
    name: Mara
    color: "#d8a657"
player:
  presentation: vn
  rewind: "choices"
  textSpeed: normal
  autoAdvance: false
  showUnavailableChoices: false
build:
  targets: [web, windows, android]
  appId: com.example.lighthouse
extensions: fixtures/lighthouse/extensions.ts
---
# The Lighthouse

## start
The light has been out for three days.

**Mara:** You came. Trust: {{ trust }}.

- [Climb the stairs](stairs)
- [Ask about the light](ask) if trust >= 1
  ::set trust += 1
  ::run recordVisit

## stairs
::bg lighthouse-stairs
::music wind loop 500
::sfx creak
::show mara neutral left
::wait 250

**Mara:** Careful, the third step is rotten.

::if trust >= 2 || hasKey
The stairs hold your weight.
::else
The stairs groan underfoot.
::endif

- [Open the inventory](top)
- [Keep climbing](top)

## ask
::set hasKey = true
::set inventory = ["key"]
::set note = null

**Mara:** "No one has come in years."

::goto start

## top
::hide mara 300
::stopMusic 500
::custom inventory { "mode": "inspect" }

**Mara:** The lamp is cold.

::if (trust + 1) * 2 % 3 >= 1 && (trust - 1) / 1 < 2 && length(inventory) <= 5 && hasKey != true || contains(inventory, "key") && seen("ask")
You carry the key.
::else
Your pockets are empty.
::endif

- [Stay with the lamp](ending) if !chance(0.5) && visited("stairs") >= 1 && seen("ask")
- [Leave the lighthouse](ending) if note == null || contains(inventory, "key")

## ending
::end ending-lamp
