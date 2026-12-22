/**
 * Plays a complete game against itself and narrates it.
 *
 *   npm run simulate            -- random seed, 4 players
 *   npm run simulate -- 8 3     -- seed 8, 3 players
 *   npm run simulate -- 8 3 large  -- same, on the large island
 *
 * It exists to exercise the engine end to end.
 */
import { botMove } from '../shared/bot';
import { MAPS, isMapId } from '../shared/scenario';
import { applyAction, createGame, playerById, publicVictoryPoints, totalVictoryPoints } from '../shared/rules';
import { RESOURCES, type PlayerId } from '../shared/types';

const NAMES = ['Ann', 'Bob', 'Cid', 'Dee'];

const seed = Number(process.argv[2] ?? Math.floor(Math.random() * 100000));
const playerCount = Math.min(4, Math.max(2, Number(process.argv[3] ?? 4)));
const map = isMapId(process.argv[4]) ? process.argv[4] : 'classic';

// --- run -------------------------------------------------------------------

const seats = NAMES.slice(0, playerCount).map((name, i) => ({ id: `p${i + 1}`, name }));
let state = createGame(seats, seed, MAPS[map]);

const nameOf = (id: PlayerId | null) => (id ? (playerById(state, id)?.name ?? id) : '');
const pad = (s: string, n: number) => s.padEnd(n);

console.log(`\nHEX SETTLERS — ${playerCount} players, seed ${seed}\n${'='.repeat(46)}\n`);

let lastLogId = 0;
function flushLog(indent = '  ') {
  for (const entry of state.log.filter((e) => e.id > lastLogId)) {
    lastLogId = entry.id;
    const who = entry.player ? `${nameOf(entry.player)} ` : '';
    console.log(`${indent}${who}${entry.text}`);
  }
}

function standings(): string {
  return state.players
    .map((p) => `${p.name} ${publicVictoryPoints(state, p.id)}`)
    .join('   ');
}

let steps = 0;
let turnShown = 0;
const STEP_LIMIT = 20000;

while (!state.winner && steps++ < STEP_LIMIT) {
  const move = botMove(state, seats.map((s) => s.id));
  if (!move) {
    console.log(`\n!! ${nameOf(state.players[state.current].id)} has no legal move in phase ${state.phase}`);
    break;
  }
  const { id: actor, action } = move;

  if (state.phase !== 'setup' && state.turn > turnShown) {
    turnShown = state.turn;
    console.log(`\nTurn ${state.turn} — ${nameOf(state.players[state.current].id)}`);
  }

  const result = applyAction(state, actor, action);
  if (!result.ok) {
    console.log(`\n!! ${nameOf(actor)} ${action.type} rejected: ${result.error}`);
    break;
  }
  state = result.state;
  flushLog();

  if (state.setup === null && state.phase === 'rolling' && state.turn % 20 === 0 && state.current === 0) {
    console.log(`  -- ${standings()}`);
  }
}

console.log(`\n${'='.repeat(46)}`);
if (!state.winner) {
  console.log(`No winner after ${steps} actions (phase ${state.phase}).`);
} else {
  console.log(`${nameOf(state.winner)} wins on turn ${state.turn}.\n`);
  console.log(`  ${pad('player', 8)}${pad('vp', 5)}${pad('towns', 7)}${pad('cities', 8)}${pad('roads', 7)}knights`);
  for (const p of [...state.players].sort((a, b) => totalVictoryPoints(state, b.id) - totalVictoryPoints(state, a.id))) {
    const own = Object.values(state.board.buildings).filter((b) => b.owner === p.id);
    const towns = own.filter((b) => b.type === 'settlement').length;
    const cities = own.filter((b) => b.type === 'city').length;
    const roads = Object.values(state.board.roads).filter((r) => r.owner === p.id).length;
    const vpCards = p.devCards.filter((c) => c.type === 'victoryPoint').length;
    const badges = [
      state.longestRoad.owner === p.id ? `road ${state.longestRoad.length}` : '',
      state.largestArmy.owner === p.id ? `army ${state.largestArmy.size}` : '',
      vpCards ? `${vpCards} hidden` : '',
    ]
      .filter(Boolean)
      .join(', ');
    console.log(
      `  ${pad(p.name, 8)}${pad(String(totalVictoryPoints(state, p.id)), 5)}${pad(String(towns), 7)}${pad(String(cities), 8)}${pad(String(roads), 7)}${pad(String(p.knightsPlayed), 8)}${badges}`,
    );
  }
}

// Nothing should have leaked or been conjured over a whole game.
for (const r of RESOURCES) {
  const held = state.players.reduce((n, p) => n + p.resources[r], 0);
  if (state.bank[r] + held !== 19) console.log(`!! ${r} conservation broken: ${state.bank[r]} + ${held}`);
}
const cards = state.devDeck.length + state.players.reduce((n, p) => n + p.devCards.length, 0);
if (cards !== 25) console.log(`!! development deck conservation broken: ${cards}`);
console.log('');
