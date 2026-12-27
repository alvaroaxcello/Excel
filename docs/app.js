import { Chess } from "https://esm.sh/chess.js@1.4.0";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  GithubAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getDatabase,
  onValue,
  ref,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import {
  getFunctions,
  httpsCallable,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-functions.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (id) => document.getElementById(id);
const boardElement = $("board");
const statusElement = $("game-status");
const turnElement = $("turn-status");
const errorElement = $("error-message");
const joinButton = $("join-game");
const newGameButton = $("new-game");
const resignButton = $("resign");
const claimDrawButton = $("claim-draw");
const offerDrawButton = $("offer-draw");
const drawResponse = $("draw-response");
const movesElement = $("moves");
const promotionDialog = $("promotion-dialog");
const chess = new Chess();
const squareNames = [];
const pieceGlyphs = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟",
};

let app;
let auth;
let functions;
let currentUser = null;
let gameData = null;
let selectedSquare = null;
let legalTargets = [];
let pendingPromotion = null;
let stopGameListener = null;

function configured() {
  return Object.values(firebaseConfig).every(
    (value) => typeof value === "string" && value.length > 0 && !value.startsWith("PASTE_"),
  );
}

function setError(message = "") {
  errorElement.textContent = message;
}

function runAction(actionName, payload = {}) {
  setError("");
  return httpsCallable(functions, actionName)(payload).catch((error) => {
    setError(error.message || "Aksi gagal. Coba lagi.");
    throw error;
  });
}

function setVisible(element, visible) {
  element.classList.toggle("hidden", !visible);
}

function buildBoard() {
  const files = "abcdefgh";
  for (let rank = 8; rank >= 1; rank -= 1) {
    for (let fileIndex = 0; fileIndex < 8; fileIndex += 1) {
      const squareName = `${files[fileIndex]}${rank}`;
      const square = document.createElement("button");
      square.type = "button";
      square.className = `square ${(rank + fileIndex) % 2 === 0 ? "light" : "dark"}`;
      square.dataset.square = squareName;
      square.setAttribute("role", "gridcell");
      square.setAttribute("aria-label", squareName);
      square.addEventListener("click", () => handleSquareClick(squareName));
      boardElement.append(square);
      squareNames.push(squareName);
    }
  }
}

function playerColor() {
  if (!currentUser || !gameData) return null;
  if (gameData.whiteUid === currentUser.uid) return "w";
  if (gameData.blackUid === currentUser.uid) return "b";
  return null;
}

function paintBoard() {
  for (const squareName of squareNames) {
    const squareElement = boardElement.querySelector(`[data-square="${squareName}"]`);
    const piece = chess.get(squareName);
    const targetMove = legalTargets.find((move) => move.to === squareName);
    squareElement.textContent = piece ? pieceGlyphs[`${piece.color}${piece.type}`] : "";
    squareElement.classList.toggle("selected", selectedSquare === squareName);
    squareElement.classList.toggle("legal", Boolean(targetMove && !chess.get(squareName)));
    squareElement.classList.toggle("capture", Boolean(targetMove && chess.get(squareName)));
    squareElement.classList.toggle("piece-white", piece?.color === "w");
    squareElement.classList.toggle("piece-black", piece?.color === "b");
    const colorName = piece ? (piece.color === "w" ? "putih" : "hitam") : "kosong";
    squareElement.setAttribute("aria-label", `${squareName}, ${colorName}`);
  }
}

function replayGame(data) {
  chess.reset();
  if (data?.pgn) chess.loadPgn(data.pgn);
  selectedSquare = null;
  legalTargets = [];
  paintBoard();
}

function drawMoveList() {
  movesElement.replaceChildren();
  const history = chess.history();
  for (let index = 0; index < history.length; index += 2) {
    const item = document.createElement("li");
    const whiteMove = history[index];
    const blackMove = history[index + 1];
    item.textContent = blackMove ? `${whiteMove}  ${blackMove}` : whiteMove;
    movesElement.append(item);
  }
}

function updateGameView() {
  replayGame(gameData);
  drawMoveList();
  const color = playerColor();
  const ownerName = gameData?.whiteName || "Owner";
  const challengerName = gameData?.blackName || "menunggu penantang";
  $("white-player").textContent = `Putih · ${ownerName}`;
  $("black-player").textContent = `Hitam · ${challengerName}`;

  if (!gameData) {
    statusElement.textContent = "Belum ada pertandingan. Masuk dengan GitHub untuk membuka meja.";
    turnElement.textContent = "";
  } else if (gameData.status === "waiting") {
    statusElement.textContent = "Menunggu penantang mengambil kursi hitam.";
    turnElement.textContent = "";
  } else if (gameData.status === "finished") {
    statusElement.textContent = gameData.resultText || "Pertandingan selesai.";
    turnElement.textContent = "";
  } else {
    const sideToMove = chess.turn() === "w" ? "Putih" : "Hitam";
    const checkText = chess.isCheck() ? " · skak!" : "";
    statusElement.textContent = `${sideToMove} jalan${checkText}`;
    turnElement.textContent = color
      ? (color === chess.turn() ? "Giliranmu." : "Menunggu langkah lawan.")
      : "Kamu menonton pertandingan.";
  }

  const isOwner = Boolean(currentUser && gameData?.ownerUid === currentUser.uid);
  const canJoin = Boolean(currentUser && gameData?.status !== "finished" && !gameData?.blackUid && !isOwner);
  joinButton.disabled = !currentUser || (!canJoin && !(isOwner && !gameData));
  joinButton.textContent = gameData ? "Ambil kursi penantang" : "Buka meja / ambil kursi";
  setVisible(joinButton, !gameData || gameData.status !== "finished");
  setVisible(newGameButton, isOwner && gameData?.status === "finished");
  setVisible(resignButton, Boolean(color && gameData?.status === "active"));

  const canClaimDraw = Boolean(
    color === chess.turn()
      && gameData?.status === "active"
      && (chess.isThreefoldRepetition() || chess.isDrawByFiftyMoves()),
  );
  setVisible(claimDrawButton, canClaimDraw);

  const drawOfferFromOpponent = Boolean(gameData?.drawOfferUid && gameData.drawOfferUid !== currentUser?.uid);
  setVisible(drawResponse, Boolean(drawOfferFromOpponent && color && gameData?.status === "active"));
  const canOfferDraw = Boolean(
    color
      && gameData?.status === "active"
      && !gameData.drawOfferUid
      && color !== chess.turn(),
  );
  setVisible(offerDrawButton, canOfferDraw);
  paintBoard();
}

function handleSquareClick(squareName) {
  const color = playerColor();
  if (!color || gameData?.status !== "active" || chess.turn() !== color) return;

  const piece = chess.get(squareName);
  if (!selectedSquare) {
    if (piece?.color === color) selectSquare(squareName);
    return;
  }

  if (piece?.color === color) {
    selectSquare(squareName);
    return;
  }

  const matchingMoves = legalTargets.filter((move) => move.to === squareName);
  if (matchingMoves.length === 0) {
    selectedSquare = null;
    legalTargets = [];
    paintBoard();
    return;
  }

  const promotionMove = matchingMoves.find((move) => move.promotion);
  if (promotionMove) {
    pendingPromotion = { from: selectedSquare, to: squareName };
    promotionDialog.showModal();
    return;
  }
  submitMove(selectedSquare, squareName);
}

function selectSquare(squareName) {
  selectedSquare = squareName;
  legalTargets = chess.moves({ square: squareName, verbose: true });
  paintBoard();
}

async function submitMove(from, to, promotion) {
  selectedSquare = null;
  legalTargets = [];
  paintBoard();
  try {
    await runAction("makeMove", { from, to, promotion });
  } catch {
    // The error is shown beside the game controls.
  }
}

function subscribeToGame() {
  if (stopGameListener) stopGameListener();
  stopGameListener = null;
  if (!currentUser) {
    gameData = null;
    updateGameView();
    return;
  }
  stopGameListener = onValue(
    ref(getDatabase(app), "games/current"),
    (snapshot) => {
      gameData = snapshot.val();
      setError("");
      updateGameView();
    },
    (error) => setError(`Tidak dapat memuat pertandingan: ${error.message}`),
  );
}

buildBoard();
paintBoard();

if (!configured()) {
  $("auth-status").textContent = "Atur Firebase Web config di docs/firebase-config.js untuk mengaktifkan game.";
  $("sign-in").disabled = true;
  updateGameView();
} else {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  functions = getFunctions(app, "us-central1");
  $("auth-status").textContent = "Masuk untuk bermain atau menonton pertandingan live.";

  $("sign-in").addEventListener("click", async () => {
    setError("");
    try {
      await signInWithPopup(auth, new GithubAuthProvider());
    } catch (error) {
      setError(error.message || "Login GitHub gagal.");
    }
  });

  $("sign-out").addEventListener("click", () => {
    signOut(auth).catch((error) => setError(error.message || "Tidak dapat keluar."));
  });

  onAuthStateChanged(auth, (user) => {
    currentUser = user;
    $("auth-status").textContent = user ? `Masuk sebagai ${user.displayName || "pengguna GitHub"}.` : "Masuk untuk bermain atau menonton.";
    $("user-uid").textContent = user ? `Firebase UID (owner): ${user.uid}` : "";
    setVisible($("user-uid"), Boolean(user));
    setVisible($("sign-in"), !user);
    setVisible($("sign-out"), Boolean(user));
    subscribeToGame();
  });

  joinButton.addEventListener("click", async () => {
    try {
      await runAction("claimSeat");
    } catch {
      // The error is shown beside the game controls.
    }
  });

  newGameButton.addEventListener("click", async () => {
    try {
      await runAction("newGame");
    } catch {
      // The error is shown beside the game controls.
    }
  });

  resignButton.addEventListener("click", async () => {
    if (!window.confirm("Yakin ingin menyerah?")) return;
    try {
      await runAction("resign");
    } catch {
      // The error is shown beside the game controls.
    }
  });

  claimDrawButton.addEventListener("click", async () => {
    try {
      await runAction("claimDraw");
    } catch {
      // The error is shown beside the game controls.
    }
  });

  offerDrawButton.addEventListener("click", async () => {
    try {
      await runAction("offerDraw");
    } catch {
      // The error is shown beside the game controls.
    }
  });

  $("accept-draw").addEventListener("click", async () => {
    try {
      await runAction("respondDraw", { accept: true });
    } catch {
      // The error is shown beside the game controls.
    }
  });

  $("decline-draw").addEventListener("click", async () => {
    try {
      await runAction("respondDraw", { accept: false });
    } catch {
      // The error is shown beside the game controls.
    }
  });

  promotionDialog.addEventListener("close", () => {
    if (promotionDialog.returnValue && pendingPromotion) {
      submitMove(pendingPromotion.from, pendingPromotion.to, promotionDialog.returnValue);
    }
    pendingPromotion = null;
  });
}
