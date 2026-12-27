const test = require("node:test");
const assert = require("node:assert/strict");
const { Chess } = require("chess.js");
const { automaticResult, claimableDraw, createGame, loadPosition } = require("./game-logic");

test("initial game assigns white to owner and waits for a challenger", () => {
  const game = createGame("owner-uid", "Excel", 123);
  assert.equal(game.whiteUid, "owner-uid");
  assert.equal(game.status, "waiting");
  assert.equal(game.fen, new Chess().fen());
  assert.equal(game.updatedAt, 123);
});

test("PGN replay preserves special legal moves such as castling and promotion", () => {
  const chess = new Chess();
  for (const move of ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "O-O"]) chess.move(move);
  const restored = loadPosition({ pgn: chess.pgn() });
  assert.equal(restored.fen(), chess.fen());

  const enPassant = new Chess();
  for (const move of ["e4", "a6", "e5", "d5"]) enPassant.move(move);
  assert.equal(enPassant.move({ from: "e5", to: "d6" }).flags.includes("e"), true);

  const promotion = new Chess("8/P7/8/8/8/8/7k/7K w - - 0 1");
  promotion.move({ from: "a7", to: "a8", promotion: "q" });
  assert.equal(promotion.get("a8").type, "q");
});

test("checkmate ends the game and illegal moves are rejected by chess.js", () => {
  const chess = new Chess();
  chess.move("f3");
  chess.move("e5");
  chess.move("g4");
  chess.move("Qh4#");
  assert.equal(automaticResult(chess).result, "0-1");
  assert.throws(() => chess.move({ from: "e2", to: "e5" }));
});

test("threefold and fifty-move draws are claimable rather than automatic", () => {
  const repetition = new Chess();
  for (const move of ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"]) repetition.move(move);
  assert.match(claimableDraw(repetition), /tiga kali/);

  const fiftyMoves = new Chess("8/8/8/8/8/2k5/8/4K2R w - - 100 51");
  assert.match(claimableDraw(fiftyMoves), /50 langkah/);
});

test("75-move and fivefold repetition rules produce automatic draws", () => {
  const seventyFiveMoves = new Chess("8/8/8/8/8/2k5/8/4K2R w - - 150 76");
  assert.match(automaticResult(seventyFiveMoves).resultText, /75 langkah/);

  const fivefold = new Chess();
  for (const move of ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"]) {
    fivefold.move(move);
  }
  assert.match(automaticResult(fivefold).resultText, /lima kali/);
});

test("stalemate and insufficient material are automatic draws", () => {
  const stalemate = new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.match(automaticResult(stalemate).resultText, /stalemate/);

  const insufficient = new Chess("8/8/8/8/8/2k5/8/4K3 w - - 0 1");
  assert.match(automaticResult(insufficient).resultText, /tidak cukup/);
});
