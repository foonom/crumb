---
id: lighthouse-md
title: The Lighthouse at Crumb Point
start: shore
version: 0.1.0
vars:
  trust: 0
  hasKey: false
  lanternLit: false
characters:
  mara:
    name: Mara
    color: "#e6b86a"
player:
  presentation: vn
  rewind: choices
  textSpeed: normal
  autoAdvance: false
  showUnavailableChoices: false
build:
  targets: [web, windows, android]
  appId: com.example.crumb.lighthouse
extensions: story/extensions.ts
---
# The Lighthouse at Crumb Point

## Shore {#shore}

::bg shore-night
::music storm loop 800
::sfx waves

The lighthouse has been dark for three nights.

The cliff road is a ribbon of wet stone between black fields, and every few steps the wind leans in as if to test your balance.

You have walked it before, in summer, when the tower was white and the gulls wheeled around its gallery.

Tonight the fog takes the light from your torch and gives back only shapes.

The letter in your pocket is soft from folding. Three lines in the keeper’s cramped hand, and no signature.

You have read it so often you can hear his voice in it.

You walk the last mile of cliff road with your collar turned up and the sea roaring somewhere below the fog.

At the gate, a woman waits with a storm lantern and no umbrella.

She is younger than you expected, and her lantern is the only warm thing in the world.

**Mara:** You came. I was beginning to think I had imagined you.

**Mara:** My father kept the light. Three nights ago he climbed the tower and never came down.

She looks past you at the black shape of the lighthouse.

**Mara:** The door at the top is locked. The lamp is cold. And I cannot do this alone.

Rain runs off the iron gate between you. Somewhere inside, a shutter bangs.

- [Follow Mara up the stairs](stairs_landing)
  ::set trust += 1
- [Search the boathouse first](boathouse_door)

## Stairs Landing {#stairs_landing}

::bg stairs 400
::sfx step

The tower stairs spiral up through cold stone.

The wall is close on one side and open to a drop on the other, and the lantern light climbs ahead of you in nervous leaps.

Below, the door you came through is a square of gray no bigger than a stamp.

Mara’s coat is dark with rain. She does not look down.

Mara climbs ahead of you, one hand on the rope rail, her lantern throwing long shapes.

On the twelfth step, the stair groans and shifts under your boot.

**Mara:** Careful. The sea takes the mortar a little more every winter.

**Mara:** My father used to say the tower is held together by stubbornness and salt.

She pauses on the landing, breathing hard, and looks back at you.

There is a question in the way she waits.

- [Tell her why you came](stairs_truth)
  ::set trust += 1
  ::run rememberKindness
- [Ask about the light](stairs_light)

## Stairs Truth {#stairs_truth}

**Mara:** You came because I asked. That is reason enough.

The lantern creaks on its wire. She waits with her hand on the rail, and you can see her deciding whether to believe you.

You tell her about the letter her father sent you last spring.

How he wrote that the light was failing, and that Mara would need someone who listened.

**Mara:** He never told me he wrote to anyone.

Her jaw tightens, but she does not turn away.

For a moment the only sound is the sea working at the cliffs below.

Then she lets out a breath and starts climbing again, slower than before.

::goto stairs_watch

## Stairs Light {#stairs_light}

**Mara:** The light has a name. Every keeper gives it one.

**Mara:** His was the Keeper. Not very imaginative, but he loved it.

She touches the cold iron of the rail.

You do not ask the question she is waiting for, and after a moment she starts climbing again.

Her answer stays with you on the next turn of the stairs, and the silence is not empty so much as careful.

You think about names, and about what a person leaves behind when they stop tending a light.

::goto stairs_watch

## Stairs Watch {#stairs_watch}

::show mara worried left 250

At the watch room, the wind finds a gap in the glass and whistles through.

The great lens hangs above you, dull as a dead eye.

Mara sets her lantern on the chart table and folds her arms.

The flame makes a small yellow room inside the dark.

Beyond it, the watch room goes on and on, full of glass and shadow.

**Mara:** If he is up there, I want to be angry with him before I am afraid.

The stair to the lamp room waits above, and she waits beside you.

- [Take her hand](stairs_hand) if trust >= 2
  ::set trust += 1
- [Keep your hands in your pockets](stairs_pockets)

## Stairs Hand {#stairs_hand}

**Mara:** Thank you.

Her hand is cold and steady, and she does not let go until the wind quiets.

You climb the last stairs together, shoulders brushing the narrow walls.

Whatever waits above, it will have to face both of you.

**Mara:** All right. Let us see what he left us.

::goto landing

## Stairs Pockets {#stairs_pockets}

You keep your hands where they are and pretend not to see her outstretched fingers.

Mara lets her hand fall and picks up the lantern.

**Mara:** Right. The lamp room, then.

The silence between you is not unkind, but it is careful.

You climb the last stairs a step apart.

::goto landing

## Boathouse Door {#boathouse_door}

::bg boathouse 400
::sfx door

The boathouse smells of tar, rope, and old rain.

Mara holds her lantern high. The flame bends and recovers, and the shadows of hooks and ropes swing across the walls.

Somewhere under the floor, water knocks softly against the pilings.

You remember the keeper’s boat, and how he would row out at dusk even when the sea was bad.

A rowboat hangs from its davits like a held breath.

On the bench, beside a coil of fishing line, something brass catches the lantern light.

**Mara:** Find anything?

Her voice comes from the doorway, half swallowed by the storm.

- [Take the brass key](boathouse_key)
  ::set hasKey = true
- [Leave the key on its hook](boathouse_empty)

## Boathouse Key {#boathouse_key}

The key is small and warm, stamped with a spiral.

The metal has gone smooth at the edges, worn by years of pockets and hands.

You think of all the mornings he must have carried it up these stairs before dawn.

A tag in faded ink reads: LAMP ROOM. DO NOT LOSE.

You close your fist around it.

**Mara:** The lamp room key. He wore it on a chain for as long as I can remember.

She does not ask how it came to be in the boathouse.

::goto boathouse_leave

## Boathouse Empty {#boathouse_empty}

You leave the key where it lies and wipe your hands on your coat.

The dark smells of salt and old varnish. You stand there a moment longer than you need to, listening to the storm.

When you turn, Mara is watching you from the door.

The brass glints once as you turn away.

**Mara:** Nothing useful?

You shrug, and the lie settles between you like another shadow.

::goto boathouse_leave

## Boathouse Leave {#boathouse_leave}

Outside, the storm leans against the boathouse door.

**Mara:** We should get inside before the path floods.

She waits under the eaves, lantern held low, and you have one more chance to choose your words.

- [Show Mara what you found](boathouse_show) if hasKey == true
  ::set trust += 1
- [Say you found nothing](boathouse_hide)

## Boathouse Show {#boathouse_show}

**Mara:** You found his key.

She holds it up to the lantern, and the spiral catches the light.

For a moment she looks like a child again, or like someone remembering one.

She turns it over in her palm, and her breath catches.

**Mara:** I thought I would be angrier. I mostly just want to know why he left it here.

She gives the key back to you, and this time her fingers linger.

::goto landing

## Boathouse Hide {#boathouse_hide}

You tell her the boathouse held nothing but rope and old paint.

Mara looks at you a moment too long, then nods.

**Mara:** Then we climb.

The lantern swings between you as you cross the yard.

::goto landing

## Landing {#landing}

::bg lamp-room 500
::sfx thunder

The lamp-room door is iron, and the storm has driven rain under its edge.

Mara lifts her lantern. Beyond the glass, the sea is a black field turning over.

**Mara:** He would not have gone out there. He hated boats.

**Mara:** Which means he is still inside.

The wind changes and the whole tower seems to lean with it. Somewhere above, glass ticks against glass.

Mara’s lantern throws your shadows together on the iron door.

You have the strange feeling that the lighthouse has been waiting for one of you to arrive.

::if hasKey == true
The brass key fits the lock as if it had been waiting for you.

Inside, something metal falls and rolls across the floor.
::else
You try the handle. The door does not move.

Mara puts her shoulder beside yours. Together, you force it open.
::endif

The lamp room opens around you, cold and enormous and wrong.

- [Use the brass key](lamp_room) if hasKey == true
- [Put your shoulder to the door](lamp_room)

## Lamp Room {#lamp_room}

::show mara hopeful right 300
::wait 200

The great lamp stands at the center of the room, its lens dull and its reservoir dry.

The brass fittings are cold. Dust hangs in the air, turning slowly in the light of Mara’s lantern.

The keeper’s coat is folded on the floor, and beside it sits a tin cup with a little water left in the bottom.

There is no note. No sign of a struggle. Only the enormous silence of a room built to hold light.

You check the shadows behind the lens, the hatch, and the narrow stair. Nothing.

**Mara:** He is not here.

She says it quietly, as if testing whether the words will hold.

::custom lantern { "label": "The lamp at Crumb Point" }

::if lanternLit == true
The lamp catches. Light pours through the lens and out across the water.

Far below, the waves flash white, then gold, then white again.
::else
The lamp stays dark, and the night presses close against the glass.
::endif

**Mara:** Three nights I stood on the shore and watched for a light that never came.

**Mara:** I thought I would feel relieved when I finally knew.

- [Tell Mara what you fear](lamp_confess)
  ::set trust += 1
- [Keep it to yourself](lamp_quiet)

## Lamp Confess {#lamp_confess}

You tell her that you fear the light will not be enough.

That the sea does not care how carefully a thing is kept.

**Mara:** No. It does not.

She looks at the lamp, then at you, and some of the hardness goes out of her.

The storm moves around the tower, and for a moment the two of you are the stillest things in it.

She puts her lantern down and stands beside you at the glass.

**Mara:** But we are here. That has to count for something.

::goto lamp_final

## Lamp Quiet {#lamp_quiet}

You keep the fear behind your teeth and watch the dark beyond the glass.

**Mara:** You can say it, you know. Whatever it is.

You shake your head, and she does not press.

The silence that follows is not comfortable, but it is not hostile either.

Outside, the sea goes on doing what it has always done.

::goto lamp_final

## Lamp Final {#lamp_final}

The storm begins to loosen its grip on the tower.

Mara stands beside the lamp with her lantern at her feet, waiting for you to speak first.

Below, the sea has worn itself out against the cliffs.

The flame in the lantern stands very still.

- [Ask Mara to stay](ending_together) if trust >= 2
- [Let her go](ending_alone)

## Ending Together {#ending_together}

::bg dawn 900
::stopMusic 600
::sfx bell
::music dawn-music loop 900

Mara stays.

You keep the light through the rest of the storm, taking turns at the wick and the reservoir.

Near dawn, the wind drops, and the sea goes the color of old pewter.

**Mara:** He would have liked this. The two of us, arguing about oil.

She laughs, and the sound surprises you both.

You talk about small things: the price of oil, the leak in the watch-room roof, the way the gulls steal bait.

The words are ordinary, and they hold the night together.

When the first fishing boat rounds the point, its horn answers the light.

You and Mara stand at the glass and watch it come home.

::end dawn-together

## Ending Alone {#ending_alone}

::bg dawn 900
::stopMusic 600

Mara takes her lantern and goes down the stairs without looking back.

You keep the light alone until the storm thins and the horizon turns gray.

At dawn, the gulls return to the cliffs, and the tower feels very tall.

You learn the rhythm of the wick, the reservoir, the long hours of watching.

The tower teaches you its own time. The hours between ships are long enough to think.

You write down the weather in the keeper’s log, and after a while the handwriting starts to look like his.

Some nights you see a lantern moving on the shore road, far below.

It never comes close enough to tell whether it is coming or going.

The light burns on.

::end dawn-alone
