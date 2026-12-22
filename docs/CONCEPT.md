# Why Nine Clouds

A controller in a tactical team game has limited cover. Which sightline is worth blocking, and when? Nine Clouds gives that decision to a visitor at a booth. The squad flies on its own. Each tap spends one of nine clouds to shelter five paper gliders from sweeping lighthouse beams.

The gliders keep moving while the pilot thinks. A cloud placed early may expire before the last glider passes. A second beam might cross the first a moment later, making one well-timed cloud worth two. The ninth cloud is the biggest and lasts longest. Saving it for dawn has a visible payoff.

## Choices behind the game

| Decision | Why it matters |
| --- | --- |
| Paper gliders over three skies, from night to dawn | People watching can follow the route and count the surviving squad. |
| A ring labelled **Tap here** at the first light | A newcomer gets a specific action. The [lesson](../src/sim/lesson.ts) checks that the cloud can protect the squad. |
| One glider grounded per hit, then 2.3<!--=rule.relight--> seconds before the lamp relights | A mistake leaves time to save the remaining squad. |
| Clouds burn away near lamps | With this rule disabled, a bot covering lamps in sequence brought 3.6<!--=cold.lamps--> gliders home on average, beating a more deliberate bot at 3.3<!--=cold.casual-->. With heat enabled the lamp strategy brought 0.7<!--=heat.lamps--> home. Run `node tools/rules.ts` to compare. |
| Points and a Cloud tier from 1 to 9 | Points separate close finishes. The tier gives a visible target for the next turn. |
| One daily sky with a crew override | Visitors can scout the route while waiting. Crew can rotate the sky for a new round. |
| Codes instead of a server | Whoever waits flies the same sky on a phone and shows the flight to a camera. The booth flies it again before it goes on the board, so it needs neither a network nor trust. |

## A race people can watch

A saved flight is a short list of taps on a specific sky. **Challenge a friend** gives the next pilot the same route. A score margin on both screens compares flights at the same simulation tick. The rival’s taps stay out of sight, so a new pilot still has to read the beams. The audience board lets the rest of the queue watch the race without looking over the pilot’s shoulder.

![The audience window follows the squad](images/second-screen.jpg)

If a single change could rescue another glider or improve a full-squad score, **Replay tip** can show the same moment twice. The original score stays on the board when the player saves. **Fly again** gives the player a chance to earn the improvement.

## What to learn at a booth

The [simulation results](../EVIDENCE.md) show that the rules reward planning. The [playtest guide](PLAYTEST.md) asks three questions the bots cannot answer. Can a first-time pilot read the second light? Can an observer tell who is ahead? Does either visitor ask for another turn without prompting?

[Play the game](../README.md#play-a-round) · [Try a race on your own](../README.md#try-a-race-on-your-own)
