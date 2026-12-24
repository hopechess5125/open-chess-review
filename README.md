# Open Chess Review

Free, unlimited game reviews with explanations for **finished** games on lichess.org and chess.com.
Chrome and Firefox. No AI, no server: Stockfish runs on your own computer, and every sentence comes from fixed rules.

## Install for testing

**Chrome:** open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked*, choose `dist/chrome`.

**Firefox (140+):** open `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on*, choose
`dist/firefox/manifest.json`. Firefox removes temporary add-ons when it closes.

Reload any Lichess or Chess.com tabs that were already open. Then open a finished game and click **Review game** (bottom right).
Keys: `←` `→` `Home` `End`, `K` for the next key moment and `F` to review from the other player's side.

## Fair play

- The button appears only when the site itself says the game is over.
- The engine starts only when no open tab holds a live game. An unclear answer counts as live.
- If a live game appears during a review, the engine is stopped and the review is covered until that game ends.
- Free analysis boards and studies are not supported on purpose: a live position could be pasted there.
- Pages with a live or unclear game get no button at all; the toolbar popup says why.
- It cannot see games in another browser, a private window or another device.

## How moves are judged

- Winning chances, accuracy and the split into opening, middlegame and endgame: Lichess' published methods.
  Chess.com's accuracy formula is private.
- Best to Blunder: Chess.com's published bands (2, 5, 10 and 20 percent of winning chances lost).
- Brilliant, Great and Miss: our own approximation, checked against games with known Chess.com labels at Standard depth. Chess.com does not publish its exact rules and also adjusts
  for rating, so labels will be similar to theirs, not identical.

## What you can improve

- Every Mistake, Miss and Blunder gets one cause, taken from the same rule that wrote its explanation.
  When no rule applies, the report says so instead of guessing.
- After 5 reviewed games it also shows what your last 30 have in common.
- For this, the game number and the number of mistakes per cause and phase are saved per player name, only in your browser.
  **Clear history** deletes all of it.

## Development

```
npm test         # needs Node 22+, nothing to install
npm run build    # writes dist/chrome and dist/firefox
```

`src/sites.js` holds everything site-specific, `src/core/` the rules, `src/review-page.js` the interface.

## Credits and license

GPL-3.0-or-later (see `LICENSE`), because it bundles:
[Stockfish.js 19](https://github.com/nmrugg/stockfish.js) (GPL-3.0),
[Chessground](https://github.com/lichess-org/chessground) with the Cburnett pieces (GPL-3.0-or-later),
[chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause) and
[chess-openings](https://github.com/lichess-org/chess-openings) (CC0).

Chess.com games played as a guest cannot be reviewed, because Chess.com does not share them.

Not affiliated with Chess.com or Lichess.
