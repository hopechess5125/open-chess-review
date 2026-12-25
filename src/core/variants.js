// What differs between the kinds of chess: the board rules and the engine that judges them.
import { Chess } from '../vendor/chess.js';
import { Antichess, Atomic, Chess960, Crazyhouse, Horde, KingOfTheHill, RacingKings, ThreeCheck } from './boards.js';

const STOCKFISH = { name: 'Stockfish 19', script: 'vendor/stockfish/stockfish-19-lite-single.js' };
const FAIRY = { name: 'Fairy-Stockfish', script: 'vendor/fairy-stockfish/fairy-stockfish.js' };

// How far the engine looks ahead; critical = the second search of the critical positions.
// id = what is saved as the user's choice; a higher one is a slower, better review.
// Fairy-Stockfish hits the node limit before depth 20, and a higher limit costs a lot of time for
// little, so its variants stop at Standard.
const VERY_DEEP = { id: 22, name: 'Very deep', depth: 22, nodes: 8000000 };
const STANDARD = { id: 18, name: 'Standard', depth: 18 };
const DEEP = { ...STANDARD, id: 20, name: 'Deep', critical: { depth: VERY_DEEP.depth, nodes: VERY_DEEP.nodes } };
const FAST = { id: 14, name: 'Fast', depth: 14 };
export const DEFAULT_LEVEL = STANDARD.id;
/** For computers too slow for Standard: Fast, then critical positions at Standard depth while time allows. */
export const SLOW_COMPUTER = { ...FAST, critical: { depth: STANDARD.depth }, hurry: true };

// Keys are Lichess' own names. options = UCI options set once per engine;
// book = the file with known opening positions, when there is one;
// whiteBelow = the board is never turned around.
export const VARIANTS = {
  standard: { name: 'Standard', Board: Chess, engine: STOCKFISH, options: {}, book: 'data/openings.json' },
  chess960: { name: 'Chess960', Board: Chess960, engine: STOCKFISH, options: { UCI_Chess960: true } },
  threeCheck: { name: 'Three-check', Board: ThreeCheck, engine: FAIRY, options: { UCI_Variant: '3check' } },
  kingOfTheHill: { name: 'King of the Hill', Board: KingOfTheHill, engine: FAIRY, options: { UCI_Variant: 'kingofthehill' } },
  racingKings: { name: 'Racing Kings', Board: RacingKings, engine: FAIRY, options: { UCI_Variant: 'racingkings' }, whiteBelow: true },
  horde: { name: 'Horde', Board: Horde, engine: FAIRY, options: { UCI_Variant: 'horde' } },
  crazyhouse: { name: 'Crazyhouse', Board: Crazyhouse, engine: FAIRY, options: { UCI_Variant: 'crazyhouse' } },
  antichess: { name: 'Antichess', Board: Antichess, engine: FAIRY, options: { UCI_Variant: 'antichess' } },
  atomic: { name: 'Atomic', Board: Atomic, engine: FAIRY, options: { UCI_Variant: 'atomic' }, book: 'data/atomic-openings.json' },
};

/** The depth levels a kind of chess offers. */
export const levelsOf = variant => (variant.engine === FAIRY ? [FAST, STANDARD]
  : [FAST, STANDARD, DEEP, ...(variant === VARIANTS.standard ? [VERY_DEEP] : [])]);

/** The level the user chose, or the deepest one below it when this variant does not go that far. */
export const levelFor = (variant, id) => levelsOf(variant).findLast(l => l.id <= id) ?? FAST;

export const variantOf = ({ variant = 'standard' }) => VARIANTS[variant];
