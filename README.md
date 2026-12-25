# Open Chess Review

Free, unlimited game reviews with explanations for **finished** games on lichess.org and chess.com.
Chrome and Firefox. No AI, no server: Stockfish runs on your own computer, and every sentence comes from fixed rules.

On Lichess it also reviews every variant: **Chess960**, **Three-check**, **King of the Hill**, **Atomic**, **Crazyhouse**, **Antichess**, **Horde** and **Racing Kings**. Variants on Chess.com are not supported yet.

## Install for testing

**Chrome:** open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked*, choose `dist/chrome`.

**Firefox (140+):** open `about:debugging#/runtime/this-firefox`, click *Load Temporary Add-on*, choose
`dist/firefox/manifest.json`. Firefox removes temporary add-ons when it closes.

Reload any Lichess or Chess.com tabs that were already open. Then open a finished game and click **Review game** (bottom right, or bottom left in wide Chess.com windows).
Keys: `←` `→` `Home` `End`, `K` for the next key moment and `F` to review from the other player's side.
Key moments and the dots on the graph are those of the side being reviewed.
Depth sets how far the engine looks: Fast (14), Standard (18, the default), Deep (18, then 22 for the critical
positions) and, for standard chess only, Very deep (22 everywhere). Critical positions are those around costly, Brilliant, Great and
missed moves.
Variants that use Fairy-Stockfish have Fast and Standard. Until you choose a depth yourself, a review that would take more than
about a minute on your computer uses Fast, and looks at critical positions at Standard depth for the rest of that minute.
Click a move in one of the engine's lines to see it on the board; the evaluation bar follows the line.

## Fair play

- The button appears only when the site itself says the game is over.
- The engine starts only when no open tab holds a live game. An unclear answer, or none within 1.5 seconds, counts as live.
- If a live game appears during a review, the engine is stopped and the review is covered until that game ends.
- Free analysis boards and studies are not supported on purpose: a live position could be pasted there.
- Chess.com's pages for playing (`/play`, `/live`, variants and similar, in any language) always count as a live game, also against bots and coaches.
- Pages with a live or unclear game get no button at all; the toolbar popup says why.
- It cannot see games in another browser, a private window or another device.

## How moves are judged

- Winning chances, accuracy and the split into opening, middlegame and endgame: Lichess' published methods.
  Chess.com's accuracy formula is private.
- Best to Blunder: Chess.com's published bands (2, 5, 10 and 20 percent of winning chances lost).
- Brilliant, Great and Miss: our own approximation, checked against games with known Chess.com labels at Standard depth. Reviews at other depths can differ on a few moves. Chess.com does not publish its exact rules and also adjusts
  for rating, so labels will be similar to theirs, not identical.

## Variants

- Chess960 uses the normal Stockfish. Three-check, King of the Hill, Atomic, Crazyhouse, Antichess, Horde and Racing Kings use Fairy-Stockfish, which knows their rules.
- Winning chances use the same formula as normal chess, as Lichess does. In real Three-check and King of the Hill games an
  advantage is worth less than the formula says, so the labels there are on the strict side.
- Explanations know the extra ways to win: a second or third check, and a king that can reach the center.
- Atomic has its own explanations: they count everything an explosion destroys, and never talk about recapturing or
  protecting. A Brilliant move must give up clearly more than usual, because every capture costs the capturing piece.
- Crazyhouse shows the pieces in hand and explains drops: checkmates they threaten, checks they cannot block, and trades
  that hand the opponent a piece to drop. Brilliant is as strict there as in Atomic.
- Antichess explains compulsory captures: what a move makes the opponent take, and how many times in a row. It has no
  Brilliant, because giving pieces away is the goal there.
- Horde explains which pawns stand without protection and when a black piece gets behind them. Black often gives a piece
  for pawns there, so only bigger sacrifices can be Brilliant.
- Racing Kings explains the race: kings moving up, being held back, and Black's last move for a draw. Only a sacrifice that
  forces a win can be Brilliant there. The board always has
  White at the bottom, as on Lichess.
- Atomic opening moves count as Book when strong players on Lichess often play them and its analysis does not call them mistakes.
  `scripts/atomic-book.mjs` makes that list from the Lichess database.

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
npm run check-engines   # are the bundled engines the ones listed in engines/SHA256SUMS?
```

`src/sites.js` holds everything site-specific, `src/core/` the rules, `src/review-page.js` the interface.

## Where the engines come from

Never trust a binary you cannot check. `npm run build` refuses to run when an engine does not match `engines/SHA256SUMS`.

- **Stockfish 19** is an unchanged copy from the npm package `stockfish` 19.0.2 (`bin/stockfish-19-lite-single.*`).
- **Fairy-Stockfish** is modified by us, so its hash matches no official release. The normal version needs memory shared
  between threads, which Firefox does not allow in extensions. `engines/fairy-stockfish/no-threads.patch` makes it search
  without a second thread and lets the page send it commands. It does not touch the evaluation or the search rules.

To rebuild it yourself (needs Docker): `engines/fairy-stockfish/build.sh`, then `npm run check-engines`. It downloads the
official source at a fixed commit, applies the patch and compiles with a fixed compiler, so you get exactly the same file.

## Credits and license

GPL-3.0-or-later (see `LICENSE`), because it bundles:
[Stockfish.js 19](https://github.com/nmrugg/stockfish.js) (GPL-3.0),
[Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) (GPL-3.0),
[Chessground](https://github.com/lichess-org/chessground) with the Cburnett pieces (GPL-3.0-or-later),
[chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause) and
[chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
The Atomic opening list comes from the [Lichess open database](https://database.lichess.org) (CC0).

Chess.com games played as a guest cannot be reviewed, because Chess.com does not share them.

Not affiliated with Chess.com or Lichess.
