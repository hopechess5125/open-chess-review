# Licenses

The code written for Open Chess Review is under the MIT license (see the file LICENSE).

The extension also contains work by others. Because some of it is under the GNU General Public License,
**the extension as a whole is distributed under the GPL, version 3** (see LICENSES/GPL-3.0.txt).
The complete source, including the build scripts, is in this project's public repository.

## GPL parts

**Stockfish.js 19** (vendor/stockfish), GPL-3.0
Copyright 2026 Chess.com, LLC. Based on Stockfish by T. Romstad, M. Costalba, J. Kiiski, G. Linscott and
other contributors. Networks by Chris Bao (sscg13).
Unchanged copy from the npm package "stockfish" 19.0.2.
Source: https://github.com/nmrugg/stockfish.js and https://github.com/official-stockfish/Stockfish

**Fairy-Stockfish** (vendor/fairy-stockfish), GPL-3.0
By Fabian Fichter and the Stockfish and Fairy-Stockfish contributors.
MODIFIED for this project in December 2026: it searches without a second thread and takes its commands from the page.
Source: https://github.com/fairy-stockfish/Fairy-Stockfish at commit 4779441312a5ddfbee5e340ce46a6b95d23cd421,
plus engines/fairy-stockfish in our repository, which holds the patch and the script that rebuilds the exact same file.
Everything in engines/fairy-stockfish is under GPL-3.0 as well.

**Chessground 10.5.0** (vendor/chessground.*), GPL-3.0-or-later
By the Lichess contributors. The program is an unchanged copy from the npm package "@lichess-org/chessground" 10.5.0.
Source: https://github.com/lichess-org/chessground
It includes the chess pieces by Colin M.L. Burnett (Cburnett). The extension's icon is made from his white knight,
so the icon is under the same license.

## Parts under other licenses

**chess.js** (vendor/chess.js), BSD-2-Clause
Source: https://github.com/jhlywa/chess.js

```
Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

**scalachess**, MIT
core/phases.js follows its way of splitting a game into opening, middlegame and endgame.
Source: https://github.com/lichess-org/scalachess

```
Copyright (c) 2012-2014 Thibault Duplessis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished
to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

**Emscripten**, MIT
Its runtime code is part of both engines.
Source: https://github.com/emscripten-core/emscripten

```
Copyright (c) 2010-2014 Emscripten authors, see AUTHORS file.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished
to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

**chess-openings**, CC0 (data/openings.json)
Source: https://github.com/lichess-org/chess-openings

**Lichess open database**, CC0 (data/atomic-openings.json was made from it)
Source: https://database.lichess.org

## Names

Open Chess Review is not affiliated with, endorsed by or sponsored by Chess.com or Lichess.
Their names are used only to say which sites the extension works with.
