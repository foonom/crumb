import {
  bg,
  choose,
  custom,
  defineStory,
  end,
  goto,
  ifThen,
  music,
  narrate,
  run,
  say,
  set,
  sfx,
  show,
  stopMusic,
  wait,
} from '@crumb/core';

import { components, handlers } from './extensions';

export default defineStory({
  id: 'lighthouse-js',
  title: 'The Lighthouse at Crumb Point',
  start: 'shore',
  version: '0.1.0',
  vars: {
    trust: 0,
    hasKey: false,
    lanternLit: false,
  },
  characters: {
    mara: { name: 'Mara', color: '#e6b86a' },
  },
  player: {
    presentation: 'vn',
    rewind: 'choices',
    textSpeed: 'normal',
    autoAdvance: false,
    showUnavailableChoices: false,
  },
  build: {
    targets: ['web', 'windows', 'android'],
    appId: 'com.example.crumb.lighthouse',
  },
  handlers,
  components,
  scenes: {
    shore: [
      bg('shore-night'),
      music('storm', true, 800),
      sfx('waves'),
      narrate('The lighthouse has been dark for three nights.'),
      narrate(
        'The cliff road is a ribbon of wet stone between black fields, and every few steps the wind leans in as if to test your balance.',
      ),
      narrate(
        'You have walked it before, in summer, when the tower was white and the gulls wheeled around its gallery.',
      ),
      narrate('Tonight the fog takes the light from your torch and gives back only shapes.'),
      narrate(
        'The letter in your pocket is soft from folding. Three lines in the keeper’s cramped hand, and no signature.',
      ),
      narrate('You have read it so often you can hear his voice in it.'),
      narrate(
        'You walk the last mile of cliff road with your collar turned up and the sea roaring somewhere below the fog.',
      ),
      narrate('At the gate, a woman waits with a storm lantern and no umbrella.'),
      narrate(
        'She is younger than you expected, and her lantern is the only warm thing in the world.',
      ),
      say('mara', 'You came. I was beginning to think I had imagined you.'),
      say(
        'mara',
        'My father kept the light. Three nights ago he climbed the tower and never came down.',
      ),
      narrate('She looks past you at the black shape of the lighthouse.'),
      say('mara', 'The door at the top is locked. The lamp is cold. And I cannot do this alone.'),
      narrate('Rain runs off the iron gate between you. Somewhere inside, a shutter bangs.'),
      choose([
        {
          text: 'Follow Mara up the stairs',
          to: 'stairs_landing',
          do: [set('trust', 1, '+=')],
        },
        {
          text: 'Search the boathouse first',
          to: 'boathouse_door',
        },
      ]),
    ],

    stairs_landing: [
      bg('stairs', 400),
      sfx('step'),
      narrate('The tower stairs spiral up through cold stone.'),
      narrate(
        'The wall is close on one side and open to a drop on the other, and the lantern light climbs ahead of you in nervous leaps.',
      ),
      narrate('Below, the door you came through is a square of gray no bigger than a stamp.'),
      narrate('Mara’s coat is dark with rain. She does not look down.'),
      narrate(
        'Mara climbs ahead of you, one hand on the rope rail, her lantern throwing long shapes.',
      ),
      narrate('On the twelfth step, the stair groans and shifts under your boot.'),
      say('mara', 'Careful. The sea takes the mortar a little more every winter.'),
      say('mara', 'My father used to say the tower is held together by stubbornness and salt.'),
      narrate('She pauses on the landing, breathing hard, and looks back at you.'),
      narrate('There is a question in the way she waits.'),
      choose([
        {
          text: 'Tell her why you came',
          to: 'stairs_truth',
          do: [set('trust', 1, '+='), run('rememberKindness')],
        },
        {
          text: 'Ask about the light',
          to: 'stairs_light',
        },
      ]),
    ],

    stairs_truth: [
      say('mara', 'You came because I asked. That is reason enough.'),
      narrate(
        'The lantern creaks on its wire. She waits with her hand on the rail, and you can see her deciding whether to believe you.',
      ),
      narrate('You tell her about the letter her father sent you last spring.'),
      narrate(
        'How he wrote that the light was failing, and that Mara would need someone who listened.',
      ),
      say('mara', 'He never told me he wrote to anyone.'),
      narrate('Her jaw tightens, but she does not turn away.'),
      narrate('For a moment the only sound is the sea working at the cliffs below.'),
      narrate('Then she lets out a breath and starts climbing again, slower than before.'),
      goto('stairs_watch'),
    ],

    stairs_light: [
      say('mara', 'The light has a name. Every keeper gives it one.'),
      say('mara', 'His was the Keeper. Not very imaginative, but he loved it.'),
      narrate('She touches the cold iron of the rail.'),
      narrate(
        'You do not ask the question she is waiting for, and after a moment she starts climbing again.',
      ),
      narrate(
        'Her answer stays with you on the next turn of the stairs, and the silence is not empty so much as careful.',
      ),
      narrate(
        'You think about names, and about what a person leaves behind when they stop tending a light.',
      ),
      goto('stairs_watch'),
    ],

    stairs_watch: [
      show('mara', 'worried', 'left', 250),
      narrate('At the watch room, the wind finds a gap in the glass and whistles through.'),
      narrate('The great lens hangs above you, dull as a dead eye.'),
      narrate('Mara sets her lantern on the chart table and folds her arms.'),
      narrate('The flame makes a small yellow room inside the dark.'),
      narrate('Beyond it, the watch room goes on and on, full of glass and shadow.'),
      say('mara', 'If he is up there, I want to be angry with him before I am afraid.'),
      narrate('The stair to the lamp room waits above, and she waits beside you.'),
      choose([
        {
          text: 'Take her hand',
          to: 'stairs_hand',
          when: (ctx) => Number(ctx.vars.trust) >= 2,
          do: [set('trust', 1, '+=')],
        },
        {
          text: 'Keep your hands in your pockets',
          to: 'stairs_pockets',
        },
      ]),
    ],

    stairs_hand: [
      say('mara', 'Thank you.'),
      narrate('Her hand is cold and steady, and she does not let go until the wind quiets.'),
      narrate('You climb the last stairs together, shoulders brushing the narrow walls.'),
      narrate('Whatever waits above, it will have to face both of you.'),
      say('mara', 'All right. Let us see what he left us.'),
      goto('landing'),
    ],

    stairs_pockets: [
      narrate(
        'You keep your hands where they are and pretend not to see her outstretched fingers.',
      ),
      narrate('Mara lets her hand fall and picks up the lantern.'),
      say('mara', 'Right. The lamp room, then.'),
      narrate('The silence between you is not unkind, but it is careful.'),
      narrate('You climb the last stairs a step apart.'),
      goto('landing'),
    ],

    boathouse_door: [
      bg('boathouse', 400),
      sfx('door'),
      narrate('The boathouse smells of tar, rope, and old rain.'),
      narrate(
        'Mara holds her lantern high. The flame bends and recovers, and the shadows of hooks and ropes swing across the walls.',
      ),
      narrate('Somewhere under the floor, water knocks softly against the pilings.'),
      narrate(
        'You remember the keeper’s boat, and how he would row out at dusk even when the sea was bad.',
      ),
      narrate('A rowboat hangs from its davits like a held breath.'),
      narrate(
        'On the bench, beside a coil of fishing line, something brass catches the lantern light.',
      ),
      say('mara', 'Find anything?'),
      narrate('Her voice comes from the doorway, half swallowed by the storm.'),
      choose([
        {
          text: 'Take the brass key',
          to: 'boathouse_key',
          do: [set('hasKey', true)],
        },
        {
          text: 'Leave the key on its hook',
          to: 'boathouse_empty',
        },
      ]),
    ],

    boathouse_key: [
      narrate('The key is small and warm, stamped with a spiral.'),
      narrate('The metal has gone smooth at the edges, worn by years of pockets and hands.'),
      narrate('You think of all the mornings he must have carried it up these stairs before dawn.'),
      narrate('A tag in faded ink reads: LAMP ROOM. DO NOT LOSE.'),
      narrate('You close your fist around it.'),
      say('mara', 'The lamp room key. He wore it on a chain for as long as I can remember.'),
      narrate('She does not ask how it came to be in the boathouse.'),
      goto('boathouse_leave'),
    ],

    boathouse_empty: [
      narrate('You leave the key where it lies and wipe your hands on your coat.'),
      narrate(
        'The dark smells of salt and old varnish. You stand there a moment longer than you need to, listening to the storm.',
      ),
      narrate('When you turn, Mara is watching you from the door.'),
      narrate('The brass glints once as you turn away.'),
      say('mara', 'Nothing useful?'),
      narrate('You shrug, and the lie settles between you like another shadow.'),
      goto('boathouse_leave'),
    ],

    boathouse_leave: [
      narrate('Outside, the storm leans against the boathouse door.'),
      say('mara', 'We should get inside before the path floods.'),
      narrate(
        'She waits under the eaves, lantern held low, and you have one more chance to choose your words.',
      ),
      choose([
        {
          text: 'Show Mara what you found',
          to: 'boathouse_show',
          when: (ctx) => ctx.vars.hasKey === true,
          do: [set('trust', 1, '+=')],
        },
        {
          text: 'Say you found nothing',
          to: 'boathouse_hide',
        },
      ]),
    ],

    boathouse_show: [
      say('mara', 'You found his key.'),
      narrate('She holds it up to the lantern, and the spiral catches the light.'),
      narrate('For a moment she looks like a child again, or like someone remembering one.'),
      narrate('She turns it over in her palm, and her breath catches.'),
      say('mara', 'I thought I would be angrier. I mostly just want to know why he left it here.'),
      narrate('She gives the key back to you, and this time her fingers linger.'),
      goto('landing'),
    ],

    boathouse_hide: [
      narrate('You tell her the boathouse held nothing but rope and old paint.'),
      narrate('Mara looks at you a moment too long, then nods.'),
      say('mara', 'Then we climb.'),
      narrate('The lantern swings between you as you cross the yard.'),
      goto('landing'),
    ],

    landing: [
      bg('lamp-room', 500),
      sfx('thunder'),
      narrate('The lamp-room door is iron, and the storm has driven rain under its edge.'),
      narrate('Mara lifts her lantern. Beyond the glass, the sea is a black field turning over.'),
      say('mara', 'He would not have gone out there. He hated boats.'),
      say('mara', 'Which means he is still inside.'),
      narrate(
        'The wind changes and the whole tower seems to lean with it. Somewhere above, glass ticks against glass.',
      ),
      narrate('Mara’s lantern throws your shadows together on the iron door.'),
      narrate(
        'You have the strange feeling that the lighthouse has been waiting for one of you to arrive.',
      ),
      ifThen(
        (ctx) => ctx.vars.hasKey === true,
        [
          narrate('The brass key fits the lock as if it had been waiting for you.'),
          narrate('Inside, something metal falls and rolls across the floor.'),
        ],
        [
          narrate('You try the handle. The door does not move.'),
          narrate('Mara puts her shoulder beside yours. Together, you force it open.'),
        ],
      ),
      narrate('The lamp room opens around you, cold and enormous and wrong.'),
      choose([
        {
          text: 'Use the brass key',
          to: 'lamp_room',
          when: (ctx) => ctx.vars.hasKey === true,
        },
        {
          text: 'Put your shoulder to the door',
          to: 'lamp_room',
        },
      ]),
    ],

    lamp_room: [
      show('mara', 'hopeful', 'right', 300),
      wait(200),
      narrate(
        'The great lamp stands at the center of the room, its lens dull and its reservoir dry.',
      ),
      narrate(
        'The brass fittings are cold. Dust hangs in the air, turning slowly in the light of Mara’s lantern.',
      ),
      narrate(
        'The keeper’s coat is folded on the floor, and beside it sits a tin cup with a little water left in the bottom.',
      ),
      narrate(
        'There is no note. No sign of a struggle. Only the enormous silence of a room built to hold light.',
      ),
      narrate('You check the shadows behind the lens, the hatch, and the narrow stair. Nothing.'),
      say('mara', 'He is not here.'),
      narrate('She says it quietly, as if testing whether the words will hold.'),
      custom('lantern', { label: 'The lamp at Crumb Point' }),
      ifThen(
        (ctx) => ctx.vars.lanternLit === true,
        [
          narrate('The lamp catches. Light pours through the lens and out across the water.'),
          narrate('Far below, the waves flash white, then gold, then white again.'),
        ],
        [narrate('The lamp stays dark, and the night presses close against the glass.')],
      ),
      say('mara', 'Three nights I stood on the shore and watched for a light that never came.'),
      say('mara', 'I thought I would feel relieved when I finally knew.'),
      choose([
        {
          text: 'Tell Mara what you fear',
          to: 'lamp_confess',
          do: [set('trust', 1, '+=')],
        },
        {
          text: 'Keep it to yourself',
          to: 'lamp_quiet',
        },
      ]),
    ],

    lamp_confess: [
      narrate('You tell her that you fear the light will not be enough.'),
      narrate('That the sea does not care how carefully a thing is kept.'),
      say('mara', 'No. It does not.'),
      narrate('She looks at the lamp, then at you, and some of the hardness goes out of her.'),
      narrate(
        'The storm moves around the tower, and for a moment the two of you are the stillest things in it.',
      ),
      narrate('She puts her lantern down and stands beside you at the glass.'),
      say('mara', 'But we are here. That has to count for something.'),
      goto('lamp_final'),
    ],

    lamp_quiet: [
      narrate('You keep the fear behind your teeth and watch the dark beyond the glass.'),
      say('mara', 'You can say it, you know. Whatever it is.'),
      narrate('You shake your head, and she does not press.'),
      narrate('The silence that follows is not comfortable, but it is not hostile either.'),
      narrate('Outside, the sea goes on doing what it has always done.'),
      goto('lamp_final'),
    ],

    lamp_final: [
      narrate('The storm begins to loosen its grip on the tower.'),
      narrate(
        'Mara stands beside the lamp with her lantern at her feet, waiting for you to speak first.',
      ),
      narrate('Below, the sea has worn itself out against the cliffs.'),
      narrate('The flame in the lantern stands very still.'),
      choose([
        {
          text: 'Ask Mara to stay',
          to: 'ending_together',
          when: (ctx) => Number(ctx.vars.trust) >= 2,
        },
        {
          text: 'Let her go',
          to: 'ending_alone',
        },
      ]),
    ],

    ending_together: [
      bg('dawn', 900),
      stopMusic(600),
      sfx('bell'),
      music('dawn-music', true, 900),
      narrate('Mara stays.'),
      narrate(
        'You keep the light through the rest of the storm, taking turns at the wick and the reservoir.',
      ),
      narrate('Near dawn, the wind drops, and the sea goes the color of old pewter.'),
      say('mara', 'He would have liked this. The two of us, arguing about oil.'),
      narrate('She laughs, and the sound surprises you both.'),
      narrate(
        'You talk about small things: the price of oil, the leak in the watch-room roof, the way the gulls steal bait.',
      ),
      narrate('The words are ordinary, and they hold the night together.'),
      narrate('When the first fishing boat rounds the point, its horn answers the light.'),
      narrate('You and Mara stand at the glass and watch it come home.'),
      end('dawn-together'),
    ],

    ending_alone: [
      bg('dawn', 900),
      stopMusic(600),
      narrate('Mara takes her lantern and goes down the stairs without looking back.'),
      narrate('You keep the light alone until the storm thins and the horizon turns gray.'),
      narrate('At dawn, the gulls return to the cliffs, and the tower feels very tall.'),
      narrate('You learn the rhythm of the wick, the reservoir, the long hours of watching.'),
      narrate(
        'The tower teaches you its own time. The hours between ships are long enough to think.',
      ),
      narrate(
        'You write down the weather in the keeper’s log, and after a while the handwriting starts to look like his.',
      ),
      narrate('Some nights you see a lantern moving on the shore road, far below.'),
      narrate('It never comes close enough to tell whether it is coming or going.'),
      narrate('The light burns on.'),
      end('dawn-alone'),
    ],
  },
});
