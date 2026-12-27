const { Chess } = require("chess.js");

function createGame(ownerUid, ownerName, now = Date.now()) {
  const chess = new Chess();
  return {
    ownerUid,
    whiteUid: ownerUid,
    whiteName: ownerName,
    blackUid: null,
    blackName: null,
    fen: chess.fen(),
    pgn: "",
    status: "waiting",
    result: null,
    resultText: null,
    drawOfferUid: null,
    updatedAt: now,
  };
}

function loadPosition(gameData) {
  const chess = new Chess();
  if (gameData.pgn) chess.loadPgn(gameData.pgn);
  return chess;
}

function repetitionKey(fen) {
  const fields = fen.split(" ");
  const candidate = new Chess(fen);
  const hasLegalEnPassant = candidate.moves({ verbose: true }).some((move) => move.flags.includes("e"));
  return `${fields[0]} ${fields[1]} ${fields[2]} ${hasLegalEnPassant ? fields[3] : "-"}`;
}

function positionOccurrences(chess) {
  const history = chess.history({ verbose: true });
  if (history.length === 0) return 1;
  const positions = [history[0].before, ...history.map((move) => move.after)];
  const currentPosition = repetitionKey(chess.fen());
  return positions.reduce(
    (count, fen) => count + (repetitionKey(fen) === currentPosition ? 1 : 0),
    0,
  );
}

function automaticResult(chess) {
  if (chess.isCheckmate()) {
    return chess.turn() === "w"
      ? { result: "0-1", resultText: "Skakmat — hitam menang." }
      : { result: "1-0", resultText: "Skakmat — putih menang." };
  }
  if (chess.isStalemate()) return { result: "1/2-1/2", resultText: "Remis — stalemate." };
  if (chess.isInsufficientMaterial()) return { result: "1/2-1/2", resultText: "Remis — materi tidak cukup." };
  const halfMoveClock = Number(chess.fen().split(" ")[4]);
  if (halfMoveClock >= 150) return { result: "1/2-1/2", resultText: "Remis otomatis — aturan 75 langkah." };
  if (positionOccurrences(chess) >= 5) return { result: "1/2-1/2", resultText: "Remis otomatis — posisi terulang lima kali." };
  return null;
}

function claimableDraw(chess) {
  if (chess.isThreefoldRepetition()) return "Remis diklaim — posisi terulang tiga kali.";
  if (chess.isDrawByFiftyMoves()) return "Remis diklaim — aturan 50 langkah.";
  return null;
}

module.exports = {
  automaticResult,
  claimableDraw,
  createGame,
  loadPosition,
};
