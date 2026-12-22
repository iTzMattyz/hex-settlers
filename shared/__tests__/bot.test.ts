import { describe, expect, it } from 'vitest';
import { botMove } from '../bot';
import { applyAction, createGame, legalMoves } from '../rules';
import { MAPS } from '../scenario';
import { emptyResources, type GameState } from '../types';

const SEATS = ['p1', 'p2', 'p3'].map((id) => ({ id, name: id }));
const IDS = SEATS.map((s) => s.id);

/** Let the bots play until `done`, failing on any move the rules refuse. */
function play(state: GameState, done: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 20000 && !done(state); i++) {
    const move = botMove(state, IDS);
    if (!move) throw new Error(`stuck in phase ${state.phase}`);
    const result = applyAction(state, move.id, move.action);
    if (!result.ok) throw new Error(`${move.action.type} rejected: ${result.error}`);
    state = result.state;
  }
  return state;
}

describe('the bot', () => {
  it.each(Object.values(MAPS).map((m) => [m.id, m] as const))('finishes whole games on the %s map with legal moves only', (_, map) => {
    for (let seed = 1; seed <= 12; seed++) {
      expect(play(createGame(SEATS, seed, map), (s) => s.winner !== null).winner).not.toBeNull();
    }
  });

  it('waits while it is a person’s turn', () => {
    const state = createGame(SEATS, 1);
    expect(botMove(state, IDS.filter((id) => id !== state.players[state.current].id))).toBeNull();
  });

  it('answers a trade: yes when it helps, no when it does not', () => {
    const state = play(createGame(SEATS, 3), (s) => s.phase === 'main');
    const [me, other] = [state.players[state.current], state.players[(state.current + 1) % 3]];
    me.resources = { ...emptyResources(), ore: 1, wool: 1 };
    // Saving for a city (2 grain, 3 ore), so ore helps and spare lumber costs nothing.
    other.resources = { ...emptyResources(), lumber: 1, grain: 2 };
    const offer = (give: 'ore' | 'wool') => {
      const r = applyAction(state, me.id, { type: 'offerTrade', give: { ...emptyResources(), [give]: 1 }, want: { ...emptyResources(), lumber: 1 } });
      if (!r.ok) throw new Error(r.error);
      expect(legalMoves(r.state, other.id).canAcceptTrade).toBe(true);
      return botMove(r.state, [other.id]);
    };
    expect(offer('ore')).toEqual({ id: other.id, action: { type: 'respondTrade', accept: true } });
    expect(offer('wool')).toEqual({ id: other.id, action: { type: 'respondTrade', accept: false } });
  });
});
