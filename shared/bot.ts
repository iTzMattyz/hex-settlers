/**
 * The computer player, used by `npm run simulate` and by games against bots.
 *
 * It is deliberately ordinary: it wants high-probability corners, upgrades to
 * cities when it can, and trades away surpluses.
 */
import type { EdgeId, HexId, VertexId } from './layout';
import { graphOf } from './scenario';
import { bankRate, legalMoves, playerById, publicVictoryPoints, type LegalMoves } from './rules';
import {
  BUILD_COSTS,
  RESOURCES,
  TERRAIN_YIELD,
  emptyResources,
  type Action,
  type GameState,
  type PlayerId,
  type Resource,
  type ResourceCounts,
} from './types';

/** How many of the 36 dice combinations hit this token. 6 and 8 are the best. */
function pips(token: number | null): number {
  return token === null ? 0 : 6 - Math.abs(7 - token);
}

function hexPips(state: GameState, hex: HexId): number {
  const h = state.board.hexes[hex];
  return TERRAIN_YIELD[h.terrain] ? pips(h.token) : 0;
}

/** What a corner is worth: total probability, plus a nudge toward variety. */
function vertexScore(state: GameState, vertex: VertexId, owner: PlayerId): number {
  const hexes = graphOf(state.board).vertexHexes[vertex];
  let score = 0;
  const kinds = new Set<Resource>();
  for (const h of hexes) {
    const resource = TERRAIN_YIELD[state.board.hexes[h].terrain];
    if (!resource) continue;
    score += hexPips(state, h);
    kinds.add(resource);
  }
  score += kinds.size * 1.5;

  const owned = new Set<Resource>();
  for (const [v, b] of Object.entries(state.board.buildings)) {
    if (b.owner !== owner) continue;
    for (const h of graphOf(state.board).vertexHexes[v]) {
      const r = TERRAIN_YIELD[state.board.hexes[h].terrain];
      if (r) owned.add(r);
    }
  }
  for (const k of kinds) if (!owned.has(k)) score += 2;

  if (state.board.ports.some((p) => p.vertices.includes(vertex))) score += 1.5;
  return score;
}

function best<T>(items: readonly T[], score: (item: T) => number): T | undefined {
  let winner: T | undefined;
  let top = -Infinity;
  for (const item of items) {
    const s = score(item);
    if (s > top) {
      top = s;
      winner = item;
    }
  }
  return winner;
}

/** What this player is saving up for. */
function nextBuild(state: GameState, id: PlayerId): ResourceCounts {
  const canUpgrade = Object.values(state.board.buildings).some((b) => b.owner === id && b.type === 'settlement');
  return playerById(state, id)!.pieces.city > 0 && canUpgrade ? BUILD_COSTS.city : BUILD_COSTS.settlement;
}

/** Which resources this player is short of for the thing they want next. */
function shortfall(state: GameState, id: PlayerId): ResourceCounts {
  const me = playerById(state, id)!;
  const goal = nextBuild(state, id);
  const need = emptyResources();
  for (const r of RESOURCES) need[r] = Math.max(0, goal[r] - me.resources[r]);
  return need;
}

/** Dump a surplus into something the player actually needs. */
function bankSwap(state: GameState, id: PlayerId, moves: LegalMoves): Action | null {
  const me = playerById(state, id)!;
  const need = shortfall(state, id);
  const wanted = RESOURCES.find((r) => need[r] > 0 && state.bank[r] > 0);
  if (!wanted) return null;
  const give = best(
    RESOURCES.filter((r) => r !== wanted && me.resources[r] >= moves.bankRates[r] + need[r]),
    (r) => me.resources[r] - bankRate(state, id, r),
  );
  return give ? { type: 'bankTrade', give, want: wanted } : null;
}

/** Park the robber where it hurts the leader most, and never on your own hex. */
function robberTarget(state: GameState, id: PlayerId, moves: LegalMoves): HexId {
  const scored = moves.robberSpots.map((h) => {
    let score = 0;
    for (const v of graphOf(state.board).hexVertices[h]) {
      const b = state.board.buildings[v];
      if (!b) continue;
      if (b.owner === id) return { h, score: -100 }; // never block yourself
      const weight = b.type === 'city' ? 2 : 1;
      score += hexPips(state, h) * weight * (1 + publicVictoryPoints(state, b.owner) / 10);
    }
    return { h, score };
  });
  return (best(scored, (s) => s.score) ?? { h: moves.robberSpots[0] }).h;
}

function discardChoice(state: GameState, id: PlayerId): ResourceCounts {
  const me = playerById(state, id)!;
  const need = shortfall(state, id);
  const out = emptyResources();
  let left = state.pendingDiscards[id];
  // Give up whatever is furthest from what the next build needs.
  const order = [...RESOURCES].sort((a, b) => me.resources[b] - need[b] - (me.resources[a] - need[a]));
  for (const r of order) {
    const take = Math.min(left, me.resources[r]);
    out[r] = take;
    left -= take;
    if (left === 0) break;
  }
  return out;
}

/** The road that opens up the most valuable new corner. */
function roadTowardValue(state: GameState, id: PlayerId, spots: EdgeId[]): EdgeId {
  return (
    best(spots, (e) => {
      let score = 0;
      for (const v of graphOf(state.board).edges[e].vertices) {
        if (state.board.buildings[v]) continue;
        const blocked = graphOf(state.board).vertexNeighbours[v].some((n) => state.board.buildings[n]);
        if (!blocked) score = Math.max(score, vertexScore(state, v, id));
        for (const n of graphOf(state.board).vertexNeighbours[v]) {
          if (!state.board.buildings[n] && !graphOf(state.board).vertexNeighbours[n].some((x) => state.board.buildings[x])) {
            score = Math.max(score, vertexScore(state, n, id) * 0.6);
          }
        }
      }
      return score;
    }) ?? spots[0]
  );
}

/** Pick the one move the bot wants to make, or null to end the turn. */
function decide(state: GameState, id: PlayerId): Action | null {
  const moves = legalMoves(state, id);
  const me = playerById(state, id)!;

  if (state.phase === 'setup') {
    return moves.settlementSpots.length
      ? { type: 'placeSetupSettlement', vertex: best(moves.settlementSpots, (v) => vertexScore(state, v, id))! }
      : { type: 'placeSetupRoad', edge: roadTowardValue(state, id, moves.roadSpots) };
  }
  if (state.phase === 'movingRobber') return { type: 'moveRobber', hex: robberTarget(state, id, moves) };
  if (state.phase === 'stealing') {
    return {
      type: 'steal',
      target: best(moves.stealTargets, (t) => playerById(state, t)!.pieces.road + publicVictoryPoints(state, t))!,
    };
  }
  if (moves.canRoll) {
    // A knight before the roll is free value when the robber is on your land.
    const robbed = graphOf(state.board).hexVertices[state.board.robber].some((v) => state.board.buildings[v]?.owner === id);
    if (robbed && moves.playableDevCards.includes('knight')) return { type: 'playKnight' };
    return { type: 'rollDice' };
  }

  if (state.phase !== 'main') return null;

  if (moves.citySpots.length) {
    return { type: 'buildCity', vertex: best(moves.citySpots, (v) => vertexScore(state, v, id))! };
  }
  if (moves.settlementSpots.length) {
    return { type: 'buildSettlement', vertex: best(moves.settlementSpots, (v) => vertexScore(state, v, id))! };
  }
  if (moves.playableDevCards.includes('knight') && me.knightsPlayed >= state.largestArmy.size) {
    return { type: 'playKnight' };
  }
  if (moves.playableDevCards.includes('levy')) {
    // Hands are hidden from people, so the bot may not peek at them either.
    const need = shortfall(state, id);
    const take = best(RESOURCES, (r) => need[r])!;
    return { type: 'playLevy', resource: take };
  }
  if (moves.playableDevCards.includes('yearOfPlenty')) {
    const need = shortfall(state, id);
    const picks = RESOURCES.filter((r) => need[r] > 0 && state.bank[r] > 0);
    if (picks.length) return { type: 'playYearOfPlenty', resources: [picks[0], picks[1] ?? picks[0]] };
  }
  if (moves.playableDevCards.includes('roadBuilding') && moves.roadSpots.length) {
    return { type: 'playRoadBuilding' };
  }
  if (moves.roadSpots.length && (state.freeRoads > 0 || me.pieces.road > 3)) {
    return { type: 'buildRoad', edge: roadTowardValue(state, id, moves.roadSpots) };
  }
  if (moves.canBuyDevCard) return { type: 'buyDevCard' };

  const swap = bankSwap(state, id, moves);
  if (swap) return swap;

  return moves.canEndTurn ? { type: 'endTurn' } : null;
}

/** Take a trade only if it brings the next build closer, and never from someone about to win. */
function wantsTrade(state: GameState, id: PlayerId): boolean {
  const { from, give, want } = state.trade!;
  if (publicVictoryPoints(state, from) >= 8) return false;
  const me = playerById(state, id)!;
  const need = shortfall(state, id);
  const gained = RESOURCES.reduce((n, r) => n + Math.min(need[r], give[r]), 0);
  // Cards beyond what the next build costs are free to give away.
  const spare = RESOURCES.every((r) => want[r] === 0 || (need[r] === 0 && me.resources[r] - want[r] >= nextBuild(state, id)[r]));
  return gained > 0 && spare;
}

/** The next thing one of `ids` should do, or null while the game waits on somebody else. */
export function botMove(state: GameState, ids: readonly PlayerId[]): { id: PlayerId; action: Action } | null {
  // A pending discard blocks everyone until it is paid.
  const debtor = ids.find((id) => state.pendingDiscards[id]);
  if (debtor) return { id: debtor, action: { type: 'discard', resources: discardChoice(state, debtor) } };

  const asked = ids.find((id) => state.trade?.responses[id] === 'pending');
  if (asked) {
    const accept = legalMoves(state, asked).canAcceptTrade && wantsTrade(state, asked);
    return { id: asked, action: { type: 'respondTrade', accept } };
  }

  const current = state.players[state.current].id;
  if (state.winner || !ids.includes(current) || Object.keys(state.pendingDiscards).length > 0) return null;
  const action = decide(state, current);
  return action && { id: current, action };
}
