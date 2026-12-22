# Nine Clouds booth rehearsal

**All 7 automated drills passed.**

Each drill used a fresh offline browser profile and scripted taps. The pilot ran on a stepped clock. The audience window used live messages. Each passing drill required zero network requests and zero page errors.

| Drill | Observation | Test duration |
| --- | --- | ---: |
| Open a shared flight | Mika scored 5,776. The opening tap left all nine clouds available. | 9515 ms |
| Reconnect the audience mid-race | The reopened window recovered both earlier taps. Both screens finished 1,739 ahead. | 31373 ms |
| Restore both graphics contexts | Two forced WebGL resets. Final flight fingerprints and margins matched. | 35333 ms |
| Review a rescue and pass the screen | Nova handed off the earned 7,515. The coach’s 9,851 stayed off the board. Mika remained pinned. | 9995 ms |
| Re-aim a cloud after all nine stopped light | All nine clouds stopped a light. Re-aiming tap nine brought five home instead of four. The earned 6,195 stayed put. | 10139 ms |
| Take in a flight from the queue | A phone scanned the board, flew the same sky and showed its code to the camera. The booth flew it again: 5,938, the same as on the phone, and it is on the board once. When the crew takes the name off, it leaves the big picture, too. | 64180 ms |
| Export scores after a reload | Two saved records survived a page reload and appeared in the CSV in score order. | 15117 ms |

Chromium engine 158.0.8127.107. Durations include browser work and depend on the machine. They do not measure player reaction time.

Portable HTML SHA-256 `fa3c9c89867f7a325be7f8d6f99713f7835ac69d9cd658d2453944072037f807`

## At the venue

Use the actual station before opening the queue. These manual checks remain separate from the automated results.

- [ ] Disconnect Wi-Fi and open the portable file. Tap with a real finger, listen for sound and block the first beam.
- [ ] Press O, open the board, drag it to the audience display and press F. Check visibility from the queue.
- [ ] Save a practice flight and challenge the next pilot. Check that both displays agree at the finish.
- [ ] Confirm the prize threshold and choose a fresh sky before the first visitor.
- [ ] With a camera for the queue: scan the code on the board with a phone from where people wait, fly, and hold the phone up. Check the light.

![The audience window after reconnecting during the race](audience.jpg)

![The coach shows a single extra cloud](rescue.jpg)

![The ninth tap moves without changing its timing](reaim.jpg)

![A flight from the queue on the audience window, next to the phone that brought it](queue.jpg)
