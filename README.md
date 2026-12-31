# Open Chess Review

Free, unlimited game reviews with explanations for **finished** games on lichess.org and chess.com.
Chrome and Firefox. No AI, no server: Stockfish runs on your own computer, and every sentence comes from fixed rules.

On both sites it also reviews **Chess960**, **Three-check**, **King of the Hill**, **Atomic**, **Crazyhouse**, **Antichess** (Giveaway on Chess.com), **Horde** and **Racing Kings**. Chess.com's other variants are not supported yet.

Not affiliated with, endorsed by or sponsored by Chess.com or Lichess.

## Install without a store

You need [Node.js](https://nodejs.org) 22 or newer. There is nothing else to install.

1. **Get the code:** download this repository as a ZIP file and unpack it, or clone it with git.
2. **Build it:** open a terminal in that folder and run `npm run build`. This creates `dist/chrome` and `dist/firefox`.
3. **Add it to your browser**, as described below.

**Chrome, 125 or newer** (also Edge, Brave and other Chromium browsers)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `dist/chrome` folder.

It stays installed. Keep the folder, because the browser loads the extension from there.

**Firefox, 140 or newer**

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `dist/firefox/manifest.json`.

Normal Firefox removes such add-ons when it closes, so you have to repeat this after a restart. It only keeps add-ons that
Mozilla has signed. Firefox Developer Edition, Nightly and ESR can keep it without a signature:

1. Open `about:config` and set `xpinstall.signatures.required` to `false`. This lowers Firefox's protection against bad add-ons.
2. Pack the add-on: `cd dist/firefox && zip -r ../open-chess-review.xpi .`
3. Open `about:addons`, click the gear, choose **Install Add-on From File** and pick `dist/open-chess-review.xpi`.

**To update:** get the new code, run `npm run build` again and reload the extension on the same browser page.

## Use

If Firefox asks for it, click the extension's icon and then **Allow access**. Reload any Lichess or Chess.com tabs that were already open. Then open a finished game and click **Review game** (bottom right, or bottom left in wide Chess.com windows).

**Chess.com variants only:** if you don't see the button 5 seconds after the game ends, refresh the page. If the button asks for it, open
the game's **PGN** tab and click again.

Keys: `←` `→` `Home` `End`, `K` for the next key moment and `F` to review from the other player's side.
Key moments and the dots on the graph are those of the side being reviewed.
Depth sets how far the engine looks: Fast (14), Standard (18, the default), Deep (18, then 22 for the critical
positions) and, for standard chess only, Very deep (22 everywhere). Critical positions are those around costly, Brilliant, Great and
missed moves.
Variants that use Fairy-Stockfish have Fast and Standard. Until you choose a depth yourself, a review that would take more than
about a minute on your computer uses Fast, and looks at critical positions at Standard depth for the rest of that minute.
Click a move in one of the engine's lines to see it on the board; the evaluation bar follows the line.

**Try your own moves:** move any piece, by dragging or clicking, in any position of the game or of a line. Your moves get a score, a
label and an explanation like the game's moves, and **Show the answer** plays the engine's best reply. In Crazyhouse, click a
piece in hand and then a square; in Chess960, castle by moving the king onto the rook. **Back to game** returns. Your own lines
change nothing in the report or in what is saved.

## Fair play

- The button appears only when the site itself says the game is over. For Chess.com variants, the sign is the move number that
  Chess.com adds to the address after the game, and the review opens only if the game's PGN also says it is over.
- The engine starts only when no open tab holds a live game. An unclear answer, or none within 1.5 seconds, counts as live.
- If a live game appears during a review, the engine is stopped and the review is covered until that game ends.
- Free analysis boards and studies are not supported on purpose: a live position could be pasted there.
- Your own moves can only start from a finished game. That still lets you try out an opening, so it pauses for live games like everything else.
- Chess.com's pages for playing (`/play`, `/live`, variants and similar, in any language) always count as a live game, also against bots and coaches.
  The only exception is a finished variant game, with that move number in its address.
- Pages with a live or unclear game get no button at all; the toolbar popup says why.
- It cannot see games in another browser, a private window or another device.

## How moves are judged

- Winning chances, accuracy and the split into opening, middlegame and endgame: Lichess' published methods.
  Chess.com's accuracy formula is private.
- **Excellent, Good, Inaccuracy, Mistake, Blunder** depend only on how many points a move loses, in percent of winning
  chances: up to 2, 5, 8, 25, and more than 25. Chess.com publishes 2, 5, 10 and 20; ours agree better with the labels
  it really gives in games of players rated around 1900.
- **Best** is the engine's choice, or another move that loses nothing. **Forced** is the only legal move.
- **Miss**: the opponent's last move gave you an equal or winning position, and yours lost more than 8 points.
- **Book** is a known opening move, unless it loses more than 25 points.
- **Brilliant** (a good sacrifice) and **Great** (the one move that works) follow our own rules, compared with games
  whose Chess.com labels are known.

Chess.com does not publish its exact rules and also adjusts for rating, so labels will be similar to theirs, not
identical. Reviews at other depths than Standard can differ on a few moves.

## Jokes

Some moves get a joke, such as a rook sacrifice, en passant or a queen given away. Each has its own rule, is told once per game and
changes no label. It goes below the explanation, or takes its place when the joke already says what happened; the engine's lines
always stay.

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

- On Chess.com, variant games with a custom starting position and Giveaway games with castling are not reviewed.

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

The tests include our labels in famous games. When you change the rules on purpose, run `node scripts/save-games.mjs`
and check what changed in `test/fixtures/famous-games.json`.

`src/sites.js` holds everything site-specific, `src/core/` the rules, `src/review-page.js` the interface.

## Where the engines come from

Never trust a binary you cannot check. `npm run build` refuses to run when an engine does not match `engines/SHA256SUMS`.

- **Stockfish 19** is an unchanged copy from the npm package `stockfish` 19.0.2 (`bin/stockfish-19-lite-single.*`).
- **Fairy-Stockfish** is modified by us, so its hash matches no official release. The normal version needs memory shared
  between threads, which Firefox does not allow in extensions. `engines/fairy-stockfish/no-threads.patch` makes it search
  without a second thread and lets the page send it commands. It does not touch the evaluation or the search rules.

To rebuild it yourself (needs Docker): `engines/fairy-stockfish/build.sh`, then `npm run check-engines`. It downloads the
official source at a fixed commit, applies the patch and compiles with a fixed compiler, so you get exactly the same file.

## Lichess only

`npm run build:lichess-only` writes a version to `dist/lichess-only` that has no access to Chess.com at all. It cannot
see a live game on Chess.com either, so close the review yourself before you play there.

## Privacy

No server and no tracking: everything stays in your browser. See [PRIVACY.md](PRIVACY.md).

## Credits and license

Our own code is under the **MIT license** (see [LICENSE](LICENSE)). The finished extension also contains Stockfish.js,
Fairy-Stockfish and Chessground, so **as a whole it is under the GPL, version 3**.
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists every part with its author, license and source.

The names Chess.com and Lichess are used only to say which sites the extension works with.

Chess.com games played as a guest cannot be reviewed, because Chess.com does not share them.
