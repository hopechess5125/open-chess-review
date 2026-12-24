// What differs between the kinds of chess: the board rules and the engine that judges them.
import { Chess } from '../vendor/chess.js';
import { Chess960, KingOfTheHill, ThreeCheck } from './boards.js';

const STOCKFISH = { name: 'Stockfish 19', script: 'vendor/stockfish/stockfish-19-lite-single.js' };
const FAIRY = { name: 'Fairy-Stockfish', script: 'vendor/fairy-stockfish/fairy-stockfish.js' };

// Keys are Lichess' own names. options = UCI options set once per engine.
export const VARIANTS = {
  standard: { name: 'Standard', Board: Chess, engine: STOCKFISH, options: {} },
  chess960: { name: 'Chess960', Board: Chess960, engine: STOCKFISH, options: { UCI_Chess960: true } },
  threeCheck: { name: 'Three-check', Board: ThreeCheck, engine: FAIRY, options: { UCI_Variant: '3check' } },
  kingOfTheHill: { name: 'King of the Hill', Board: KingOfTheHill, engine: FAIRY, options: { UCI_Variant: 'kingofthehill' } },
};

export const variantOf = ({ variant = 'standard' }) => VARIANTS[variant];
