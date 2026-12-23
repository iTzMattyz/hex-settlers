# Hex Settlers

A board game about building settlements and trading, for 2 to 4 players. You play
in the browser, against two bots or with friends.

Play it here: [hex-settlers-xdca.onrender.com](https://hex-settlers-xdca.onrender.com/).
It is on a free server, so the first load can take a minute.

![A game in progress on the 3D board](docs/screenshot.jpg)

To play with friends, one person picks **Play with friends** and shares the
four-letter code. If you refresh or lose the connection, you get your seat and
your cards back.

There is a 3D board and a 2D one, and you can switch between them during the game.

## Running it

You need Node.js 22.12 or later.

```bash
npm install
npm run dev          # client on :5173, server on :3001
```

`npm run dev` also makes the game reachable from other devices on your network. If
you don't want that, remove `--host` from `dev:client` in `package.json`.

```bash
npm test             # 74 tests: rules, board, rooms, sockets, rendering
npm run simulate     # bots play a whole game and the moves are printed
npm run build        # type-check and bundle the client
npm start            # serves the built client and the sockets
```

`npm run simulate -- <seed> <players>` plays the same game every time for the same
seed. It also checks that no resource or development card appears or disappears,
so it is a quick way to test a change to the rules.

## Rules covered

- Setup in snake order, with resources from the second settlement
- Production, including what happens when the bank runs out
- The robber: discarding above seven cards, and stealing
- Roads, settlements and cities, with a limited number of pieces
- All five development cards, one per turn and never on the turn you buy them
- Harbours at 2:1 and 3:1, and trading with the bank and other players
- Longest road and largest army, which you can also lose
- Ten points to win, with victory point cards kept hidden

## How it works

The server decides everything. The rules are in one place, `shared/rules.ts`. The
server sends each player only what they are allowed to see, plus the list of moves
they can make. The browser shows that list, and the server checks every move again
when it arrives.

```
shared/       the game itself, plain TypeScript
  layout.ts   the hexes, corners and edges
  scenario.ts terrain, number tokens and harbours
  setup.ts    shuffling and board generation
  rules.ts    applyAction() and legalMoves()
  redact.ts   hides what a player should not see
  rng.ts      seeded random numbers
  bot.ts      the bots
server/       rooms, seats and reconnecting
src/          the React client
  board/      the 2D board, drawn as SVG
  board3d/    the 3D board, with three.js
  fx/         works out what just happened, for the animations
  ui/         lobby, hand, trades and the rest of the interface
  net/        connection to the server
```

**Board.** A corner is identified by the three hexes that touch it, and an edge by
its two corners. That gives 19 hexes, 54 corners and 72 edges with no duplicates.
It also keeps the rules simple. You can't build next to an occupied corner, and the
longest road is a search that stops at another player's building.

**2D and 3D.** Both boards get the same data. The 2D one is also used when the
browser has no WebGL. Animations come from comparing the new state with the previous
one, and they are turned off if your system asks for reduced motion.

**Reconnecting.** Each seat has a secret token, saved in `sessionStorage`. That way
a second tab gets its own seat instead of taking the first one, which helps when you
try the game alone. The tokens are also kept in `localStorage`, so you can resume a
game after closing the tab.

**Rooms.** Rooms are saved to `data/rooms.json`, or to the path in `$ROOMS_FILE`, and
loaded again when the server starts. A room is deleted when the last player leaves
the lobby, or a week after everyone has disconnected.

## Disclaimer

A personal, non-commercial project, not affiliated with or endorsed by any
board game publisher.
