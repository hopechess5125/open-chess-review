// Fairy-Stockfish without threads, as a plain Web Worker: post UCI commands, receive output lines.
var waiting = [];
var Module = {
  print: function (line) { postMessage(line); },
  printErr: function (line) { postMessage('info string ' + line); },
  onRuntimeInitialized: function () { setTimeout(function () { var q = waiting; waiting = null; q.forEach(sendCommand); }, 0); },
};
function sendCommand(command) { Module.ccall('uci_command', null, ['string'], [command]); }
onmessage = function (e) { if (waiting) waiting.push(e.data); else sendCommand(e.data); };
