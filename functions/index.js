const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");
const { Chess } = require("chess.js");
const { defineString } = require("firebase-functions/params");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const {
  automaticResult,
  claimableDraw,
  createGame,
  loadPosition,
} = require("./game-logic");

const ownerUidParam = defineString("OWNER_UID");
const databaseUrlParam = defineString("DATABASE_URL");
initializeApp({ databaseURL: databaseUrlParam.value() });
const currentGameRef = () => getDatabase().ref("games/current");

function requireUser(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Masuk dengan GitHub terlebih dahulu.");
  return request.auth.uid;
}

function requireOwner(uid) {
  const ownerUid = ownerUidParam.value();
  if (!ownerUid) throw new HttpsError("failed-precondition", "OWNER_UID belum dikonfigurasi.");
  if (uid !== ownerUid) throw new HttpsError("permission-denied", "Aksi ini hanya untuk owner.");
  return ownerUid;
}

function playerColor(game, uid) {
  if (game.whiteUid === uid) return "w";
  if (game.blackUid === uid) return "b";
  return null;
}

async function playerName(uid) {
  const user = await getAuth().getUser(uid);
  return (user.displayName || user.email?.split("@")[0] || "Pemain GitHub").trim().slice(0, 48);
}

async function updateGame(change) {
  let rejection;
  const result = await currentGameRef().transaction((current) => {
    rejection = undefined;
    try {
      return change(current);
    } catch (error) {
      if (error instanceof HttpsError) {
        rejection = error;
        return;
      }
      throw error;
    }
  }, undefined, false);
  if (rejection) throw rejection;
  if (!result.committed) throw new HttpsError("aborted", "Pertandingan berubah. Muat ulang dan coba lagi.");
  return result.snapshot.val();
}

function requireActivePlayer(game, uid) {
  if (!game || game.status !== "active") {
    throw new HttpsError("failed-precondition", "Tidak ada pertandingan aktif.");
  }
  const color = playerColor(game, uid);
  if (!color) throw new HttpsError("permission-denied", "Penonton tidak dapat mengubah pertandingan.");
  return color;
}

function finishGame(game, result, resultText) {
  game.status = "finished";
  game.result = result;
  game.resultText = resultText;
  game.drawOfferUid = null;
  game.updatedAt = Date.now();
  return game;
}

exports.claimSeat = onCall(async (request) => {
  const uid = requireUser(request);
  const ownerUid = ownerUidParam.value();
  if (!ownerUid) throw new HttpsError("failed-precondition", "OWNER_UID belum dikonfigurasi.");
  const name = await playerName(uid);

  return updateGame((game) => {
    if (!game) {
      game = createGame(ownerUid, uid === ownerUid ? name : "Owner");
    }
    if (game.status === "finished") {
      throw new HttpsError("failed-precondition", "Pertandingan selesai. Owner dapat memulai game baru.");
    }
    if (uid === ownerUid) {
      game.whiteName = name;
      return { ...game, updatedAt: Date.now() };
    }
    if (game.blackUid === uid) return game;
    if (game.blackUid) {
      throw new HttpsError("resource-exhausted", "Kursi penantang sudah terisi. Kamu dapat menonton game.");
    }
    game.blackUid = uid;
    game.blackName = name;
    game.status = "active";
    game.updatedAt = Date.now();
    return game;
  });
});

exports.newGame = onCall(async (request) => {
  const uid = requireUser(request);
  const ownerUid = requireOwner(uid);
  const name = await playerName(uid);
  return updateGame((game) => {
    if (game && game.status !== "finished") {
      throw new HttpsError("failed-precondition", "Game baru hanya dapat dimulai setelah pertandingan selesai.");
    }
    return createGame(ownerUid, name);
  });
});

exports.makeMove = onCall(async (request) => {
  const uid = requireUser(request);
  const { from, to, promotion } = request.data || {};
  if (
    typeof from !== "string"
      || !/^[a-h][1-8]$/.test(from)
      || typeof to !== "string"
      || !/^[a-h][1-8]$/.test(to)
      || (promotion !== undefined && !["q", "r", "b", "n"].includes(promotion))
  ) {
    throw new HttpsError("invalid-argument", "Langkah catur tidak valid.");
  }

  return updateGame((game) => {
    const color = requireActivePlayer(game, uid);
    const chess = loadPosition(game);
    if (chess.turn() !== color) throw new HttpsError("failed-precondition", "Belum giliranmu.");
    let move;
    try {
      move = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
    } catch {
      throw new HttpsError("invalid-argument", "Langkah tidak legal menurut aturan catur.");
    }
    if (!move) throw new HttpsError("invalid-argument", "Langkah tidak legal menurut aturan catur.");
    game.fen = chess.fen();
    game.pgn = chess.pgn();
    game.drawOfferUid = null;
    game.updatedAt = Date.now();
    const result = automaticResult(chess);
    if (result) finishGame(game, result.result, result.resultText);
    return game;
  });
});

exports.resign = onCall(async (request) => {
  const uid = requireUser(request);
  return updateGame((game) => {
    const color = requireActivePlayer(game, uid);
    return finishGame(
      game,
      color === "w" ? "0-1" : "1-0",
      `${color === "w" ? "Putih" : "Hitam"} menyerah — ${color === "w" ? "hitam" : "putih"} menang.`,
    );
  });
});

exports.claimDraw = onCall(async (request) => {
  const uid = requireUser(request);
  return updateGame((game) => {
    const color = requireActivePlayer(game, uid);
    const chess = loadPosition(game);
    if (chess.turn() !== color) throw new HttpsError("failed-precondition", "Remis hanya dapat diklaim saat giliranmu.");
    const reason = claimableDraw(chess);
    if (!reason) throw new HttpsError("failed-precondition", "Belum ada kondisi untuk klaim remis.");
    return finishGame(game, "1/2-1/2", reason);
  });
});

exports.offerDraw = onCall(async (request) => {
  const uid = requireUser(request);
  return updateGame((game) => {
    const color = requireActivePlayer(game, uid);
    const chess = loadPosition(game);
    if (chess.turn() === color) throw new HttpsError("failed-precondition", "Tawarkan remis setelah melakukan langkah.");
    if (game.drawOfferUid) throw new HttpsError("failed-precondition", "Sudah ada tawaran remis.");
    game.drawOfferUid = uid;
    game.updatedAt = Date.now();
    return game;
  });
});

exports.respondDraw = onCall(async (request) => {
  const uid = requireUser(request);
  if (typeof request.data?.accept !== "boolean") {
    throw new HttpsError("invalid-argument", "Jawaban remis tidak valid.");
  }
  return updateGame((game) => {
    requireActivePlayer(game, uid);
    if (!game.drawOfferUid || game.drawOfferUid === uid) {
      throw new HttpsError("failed-precondition", "Tidak ada tawaran remis dari lawan.");
    }
    if (request.data.accept) return finishGame(game, "1/2-1/2", "Remis disepakati kedua pemain.");
    game.drawOfferUid = null;
    game.updatedAt = Date.now();
    return game;
  });
});
