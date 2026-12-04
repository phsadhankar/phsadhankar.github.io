/*
  Chess <-> Quantum Chess (Christopher Cantwell 2019, arXiv:1906.05836 §§3-11 & Selim Akl §2.4)
  - Classical Chess: 8x8 standard rules (castling, en passant, promotion, check/checkmate, Tactical AI)
  - Cantwell Quantum Chess: complex-amplitude ensemble over bitboards with:
      * Standard Jump / Slide (iSwap + controlled-by-path)
      * Split Jump / Slide (s ^ t1 t2) via exact Eqs (7, 9) sqrt(iSwap) & iSwap
      * Merge Jump / Slide (s1 s2 ^ t) via Hermitian conjugate U_split^\dagger Eqs (10, 12)
      * Blocked & Capture projective measurements M_0, M_1 enforcing No Double Occupancy (Def 1)
      * No Check restriction; game ends when a King's probability hits 0
  - Selim Akl (§2.4) variant preset + §11.1 Bell State & §11.2 Interference presets!
*/

(function () {
    const GLYPHS = {
        K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
        k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟",
    };

    const PIECE_VAL = { P: 1, N: 3, B: 3.2, R: 5, Q: 9, K: 100, p: 1, n: 3, b: 3.2, r: 5, q: 9, k: 100 };
    const START_FEN_BOARD = "rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR";
    const $ = (id) => document.getElementById(id);

    const sqRC = (sq) => ({ r: Math.floor(sq / 8), c: sq % 8 });
    const rcSq = (r, c) => r * 8 + c;
    const alg = (sq) => String.fromCharCode(97 + (sq % 8)) + (8 - Math.floor(sq / 8));
    const isWhitePc = (ch) => ch >= "A" && ch <= "Z";
    const colorOf = (ch) => (ch === "." ? null : isWhitePc(ch) ? "w" : "b");

    const state = {
        realm: "classical",
        opp: "ai",
        qPreset: "full", // 'full' | 'bell' | 'interf' | 'akl'
        op: "std", // 'std' | 'split' | 'merge'
        turn: "w",
        over: false,
        winner: null,
        // Classical state
        cBoard: START_FEN_BOARD.split(""),
        cMoved: new Set(), // track moved rooks/kings
        cEpSq: -1,
        // Quantum state: Map<boardString, { re, im }>
        qBranches: new Map(),
        // Selim Akl piece-type superposition map: sq -> Set<'Q'|'R'|'B'|'N'> (or lowercase)
        aklSuper: new Map(),
        // Selection
        selS1: null,
        selS2: null,
        selT1: null,
        lastAlg: "—",
        lastMeas: "FIDE Rules · Standard 8×8",
        demoStep: 0,
    };

    function cMul(a, b) {
        return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
    }

    function normalizeBranches(map) {
        let sum = 0;
        const clean = new Map();
        for (const [b, amp] of map.entries()) {
            const p = amp.re * amp.re + amp.im * amp.im;
            if (p > 1e-8) {
                clean.set(b, amp);
                sum += p;
            }
        }
        if (sum > 0) {
            const inv = 1 / Math.sqrt(sum);
            for (const amp of clean.values()) {
                amp.re *= inv;
                amp.im *= inv;
            }
        }
        return clean;
    }

    function marginalInfo() {
        // Compute probability & dominant piece char + avg complex phase per square
        const info = Array.from({ length: 64 }, () => ({ prob: 0, pieces: new Map(), phaseRe: 0, phaseIm: 0 }));
        for (const [b, amp] of state.qBranches.entries()) {
            const p = amp.re * amp.re + amp.im * amp.im;
            for (let i = 0; i < 64; i++) {
                const ch = b[i];
                if (ch !== ".") {
                    info[i].prob += p;
                    info[i].pieces.set(ch, (info[i].pieces.get(ch) || 0) + p);
                    info[i].phaseRe += amp.re * p;
                    info[i].phaseIm += amp.im * p;
                }
            }
        }
        return info;
    }

    function resetBoard() {
        state.turn = "w";
        state.over = false;
        state.winner = null;
        state.selS1 = null;
        state.selS2 = null;
        state.selT1 = null;
        state.demoStep = 0;
        state.aklSuper.clear();

        if (state.realm === "classical") {
            state.cBoard = START_FEN_BOARD.split("");
            state.cMoved.clear();
            state.cEpSq = -1;
            state.lastAlg = "—";
            state.lastMeas = "FIDE Rules · Standard 8×8";
        } else {
            state.op = "std";
            if (state.qPreset === "bell" || state.qPreset === "interf") {
                const b = Array(64).fill(".");
                b[rcSq(7, 0)] = "K"; // White King at a1
                if (state.qPreset === "bell") b[rcSq(0, 7)] = "k";
                state.qBranches = new Map([[b.join(""), { re: 1, im: 0 }]]);
                state.lastAlg = state.qPreset === "bell" ? "Prep |a1⟩=K" : "Prep |a1⟩=K (No-Op Check)";
                state.lastMeas = state.qPreset === "bell" ? "§11.1 Bell State Lab" : "§11.2 Self-Interference Lab";
            } else {
                state.qBranches = new Map([[START_FEN_BOARD, { re: 1, im: 0 }]]);
                if (state.qPreset === "akl") {
                    for (let sq = 0; sq < 64; sq++) {
                        const ch = START_FEN_BOARD[sq];
                        if (ch !== "." && ch.toUpperCase() !== "K" && ch.toUpperCase() !== "P") {
                            state.aklSuper.set(sq, true);
                        }
                    }
                    state.lastMeas = "Selim Akl: type superposition";
                } else {
                    state.lastMeas = "64-qubit coherent state |ψ_B⟩";
                }
                state.lastAlg = "Init |ψ₀⟩";
            }
        }
        render();
    }

    /* ---------- Chess Geometry Helpers ---------- */

    function pathBetween(s, t) {
        const a = sqRC(s);
        const b = sqRC(t);
        const dr = Math.sign(b.r - a.r);
        const dc = Math.sign(b.c - a.c);
        if (Math.abs(b.r - a.r) !== Math.abs(b.c - a.c) && a.r !== b.r && a.c !== b.c) return [];
        const pts = [];
        let cr = a.r + dr;
        let cc = a.c + dc;
        while (cr !== b.r || cc !== b.c) {
            pts.push(rcSq(cr, cc));
            cr += dr;
            cc += dc;
        }
        return pts;
    }

    function pseudoTargetsForPiece(piece, s, boardArr, epSq = -1, checkCastle = false) {
        const { r, c } = sqRC(s);
        const w = isWhitePc(piece);
        const type = piece.toUpperCase();
        const own = (sq) => boardArr[sq] !== "." && isWhitePc(boardArr[sq]) === w;
        const opp = (sq) => boardArr[sq] !== "." && isWhitePc(boardArr[sq]) !== w;
        const out = [];

        if (type === "P") {
            const dir = w ? -1 : 1;
            const startR = w ? 6 : 1;
            if (r + dir >= 0 && r + dir < 8) {
                const f1 = rcSq(r + dir, c);
                if (boardArr[f1] === ".") {
                    out.push(f1);
                    if (r === startR) {
                        const f2 = rcSq(r + dir * 2, c);
                        if (boardArr[f2] === ".") out.push(f2);
                    }
                }
                for (const dc of [-1, 1]) {
                    if (c + dc >= 0 && c + dc < 8) {
                        const diag = rcSq(r + dir, c + dc);
                        if (opp(diag) || diag === epSq) out.push(diag);
                    }
                }
            }
        } else if (type === "N") {
            for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
                const nr = r + dr, nc = c + dc;
                if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !own(rcSq(nr, nc))) out.push(rcSq(nr, nc));
            }
        } else if (type === "K") {
            for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const nr = r + dr, nc = c + dc;
                if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !own(rcSq(nr, nc))) out.push(rcSq(nr, nc));
            }
            if (checkCastle && c === 4 && (w ? r === 7 : r === 0) && !state.cMoved.has(s)) {
                // Kingside
                const kr = rcSq(r, 7);
                if (!state.cMoved.has(kr) && boardArr[kr].toUpperCase() === "R" && boardArr[rcSq(r, 5)] === "." && boardArr[rcSq(r, 6)] === ".") {
                    out.push(rcSq(r, 6));
                }
                // Queenside
                const qr = rcSq(r, 0);
                if (!state.cMoved.has(qr) && boardArr[qr].toUpperCase() === "R" && boardArr[rcSq(r, 3)] === "." && boardArr[rcSq(r, 2)] === "." && boardArr[rcSq(r, 1)] === ".") {
                    out.push(rcSq(r, 2));
                }
            }
        } else {
            const dirs = [];
            if (type === "R" || type === "Q") dirs.push([-1,0],[1,0],[0,-1],[0,1]);
            if (type === "B" || type === "Q") dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
            for (const [dr, dc] of dirs) {
                let nr = r + dr, nc = c + dc;
                while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                    const sq = rcSq(nr, nc);
                    if (own(sq)) break;
                    out.push(sq);
                    if (opp(sq)) break;
                    nr += dr;
                    nc += dc;
                }
            }
        }
        return out;
    }

    /* ---------- Classical Chess Engine ---------- */

    function isSquareAttacked(b, targetSq, byColor) {
        for (let sq = 0; sq < 64; sq++) {
            const pc = b[sq];
            if (pc === "." || colorOf(pc) !== byColor) continue;
            const { r, c } = sqRC(sq);
            const tr = Math.floor(targetSq / 8), tc = targetSq % 8;
            if (pc.toUpperCase() === "P") {
                const dir = byColor === "w" ? -1 : 1;
                if (tr === r + dir && Math.abs(tc - c) === 1) return true;
            } else {
                const targets = pseudoTargetsForPiece(pc, sq, b, -1, false);
                if (targets.includes(targetSq)) return true;
            }
        }
        return false;
    }

    function legalClassicalMoves(fromSq) {
        const pc = state.cBoard[fromSq];
        if (pc === "." || colorOf(pc) !== state.turn) return [];
        const candidates = pseudoTargetsForPiece(pc, fromSq, state.cBoard, state.cEpSq, true);
        const oppCol = state.turn === "w" ? "b" : "w";
        const kingChar = state.turn === "w" ? "K" : "k";

        return candidates.filter((toSq) => {
            const copy = [...state.cBoard];
            // Castling cannot pass through check
            if (pc.toUpperCase() === "K" && Math.abs((toSq % 8) - (fromSq % 8)) === 2) {
                const mid = (fromSq + toSq) >> 1;
                if (isSquareAttacked(copy, fromSq, oppCol) || isSquareAttacked(copy, mid, oppCol)) return false;
            }
            if (pc.toUpperCase() === "P" && toSq === state.cEpSq) {
                const capPawn = rcSq(Math.floor(fromSq / 8), toSq % 8);
                copy[capPawn] = ".";
            }
            copy[toSq] = pc;
            copy[fromSq] = ".";
            const kSq = copy.indexOf(kingChar);
            return kSq >= 0 && !isSquareAttacked(copy, kSq, oppCol);
        });
    }

    function executeClassicalMove(s, t) {
        const pc = state.cBoard[s];
        const cap = state.cBoard[t];
        let nextEp = -1;
        if (pc.toUpperCase() === "P") {
            if (Math.abs(Math.floor(t / 8) - Math.floor(s / 8)) === 2) {
                nextEp = (s + t) >> 1;
            } else if (t === state.cEpSq) {
                state.cBoard[rcSq(Math.floor(s / 8), t % 8)] = ".";
            }
        }
        if (pc.toUpperCase() === "K" && Math.abs((t % 8) - (s % 8)) === 2) {
            const r = Math.floor(s / 8);
            if (t % 8 === 6) { state.cBoard[rcSq(r, 5)] = state.cBoard[rcSq(r, 7)]; state.cBoard[rcSq(r, 7)] = "."; }
            else { state.cBoard[rcSq(r, 3)] = state.cBoard[rcSq(r, 0)]; state.cBoard[rcSq(r, 0)] = "."; }
        }
        state.cBoard[t] = pc;
        state.cBoard[s] = ".";
        if (pc === "P" && Math.floor(t / 8) === 0) state.cBoard[t] = "Q";
        if (pc === "p" && Math.floor(t / 8) === 7) state.cBoard[t] = "q";
        state.cMoved.add(s);
        state.cEpSq = nextEp;
        state.selS1 = null;
        state.lastAlg = `${alg(s)}${cap !== "." ? "×" : ""}${alg(t)}`;
        QGameFX.sfx(cap !== "." ? "collapse" : "move");

        state.turn = state.turn === "w" ? "b" : "w";
        let anyLegal = false;
        for (let i = 0; i < 64; i++) if (legalClassicalMoves(i).length) { anyLegal = true; break; }
        const kSq = state.cBoard.indexOf(state.turn === "w" ? "K" : "k");
        const inCheck = isSquareAttacked(state.cBoard, kSq, state.turn === "w" ? "b" : "w");
        if (!anyLegal) {
            state.over = true;
            state.winner = inCheck ? (state.turn === "w" ? "Black" : "White") : "Draw";
            state.lastMeas = inCheck ? `Checkmate! ${state.winner} wins` : "Stalemate";
            QGameFX.sfx("win");
        } else {
            state.lastMeas = inCheck ? "CHECK!" : "FIDE Standard";
        }
        render();

        if (!state.over && state.opp === "ai" && state.turn === "b") {
            setTimeout(aiMoveClassical, 360);
        }
    }

    function aiMoveClassical() {
        if (state.realm !== "classical" || state.over || state.turn !== "b") return;
        const cands = [];
        for (let s = 0; s < 64; s++) {
            const pc = state.cBoard[s];
            if (pc === "." || isWhitePc(pc)) continue;
            for (const t of legalClassicalMoves(s)) {
                const cap = state.cBoard[t];
                let score = cap !== "." ? (PIECE_VAL[cap] || 1) * 10 : 0;
                const tr = Math.floor(t / 8), tc = t % 8;
                score += (3.5 - Math.abs(3.5 - tc)) * 0.4 + tr * 0.15 + Math.random() * 0.5;
                cands.push({ s, t, score });
            }
        }
        if (!cands.length) return;
        cands.sort((a, b) => b.score - a.score);
        executeClassicalMove(cands[0].s, cands[0].t);
    }

    /* ---------- Cantwell Quantum Chess Unitary Engine (§§6-11) ---------- */

    function quantumTargetsFrom(s, boardInfo) {
        const pcMap = boardInfo[s].pieces;
        if (!pcMap.size) return [];
        const domPiece = [...pcMap.entries()].sort((a, b) => b[1] - a[1])[0][0];
        if (colorOf(domPiece) !== state.turn) return [];

        const { r, c } = sqRC(s);
        const w = isWhitePc(domPiece);
        const type = domPiece.toUpperCase();
        const out = new Set();

        const isPureOwnDifferent = (sq) => {
            if (boardInfo[sq].prob < 0.999) return false;
            const d = [...boardInfo[sq].pieces.keys()][0];
            return d && colorOf(d) === state.turn && d !== domPiece;
        };

        if (type === "P") {
            const dir = w ? -1 : 1;
            const startR = w ? 6 : 1;
            if (r + dir >= 0 && r + dir < 8) {
                const f1 = rcSq(r + dir, c);
                if (!isPureOwnDifferent(f1)) out.add(f1);
                if (r === startR && !isPureOwnDifferent(rcSq(r + dir * 2, c))) out.add(rcSq(r + dir * 2, c));
                for (const dc of [-1, 1]) {
                    if (c + dc >= 0 && c + dc < 8) {
                        const diag = rcSq(r + dir, c + dc);
                        const hasOpp = [...boardInfo[diag].pieces.keys()].some((ch) => colorOf(ch) !== state.turn);
                        if (hasOpp) out.add(diag);
                    }
                }
            }
        } else if (type === "N") {
            for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
                const nr = r + dr, nc = c + dc;
                if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !isPureOwnDifferent(rcSq(nr, nc))) out.add(rcSq(nr, nc));
            }
        } else if (type === "K") {
            for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const nr = r + dr, nc = c + dc;
                if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !isPureOwnDifferent(rcSq(nr, nc))) out.add(rcSq(nr, nc));
            }
        } else {
            const dirs = [];
            if (type === "R" || type === "Q") dirs.push([-1,0],[1,0],[0,-1],[0,1]);
            if (type === "B" || type === "Q") dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
            for (const [dr, dc] of dirs) {
                let nr = r + dr, nc = c + dc;
                while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                    const sq = rcSq(nr, nc);
                    if (isPureOwnDifferent(sq)) break;
                    out.add(sq);
                    // Only stop sliding if sq is 100% deterministically occupied!
                    if (boardInfo[sq].prob > 0.999) break;
                    nr += dr;
                    nc += dc;
                }
            }
        }
        return [...out];
    }

    function runProjectiveMeasurement(pred) {
        let p1 = 0;
        for (const [b, amp] of state.qBranches.entries()) {
            if (pred(b)) p1 += amp.re * amp.re + amp.im * amp.im;
        }
        const m1 = Math.random() < p1;
        const next = new Map();
        for (const [b, amp] of state.qBranches.entries()) {
            if (Boolean(pred(b)) === m1) next.set(b, { ...amp });
        }
        state.qBranches = normalizeBranches(next);
        return { outcome: m1 ? 1 : 0, p1 };
    }

    function executeQuantumStandardMove(s, t) {
        const marg = marginalInfo();
        const srcPiece = [...marg[s].pieces.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (!srcPiece) return;
        const isJump = srcPiece.toUpperCase() === "N" || srcPiece.toUpperCase() === "K";
        const isPawn = srcPiece.toUpperCase() === "P";
        const path = isJump ? [] : pathBetween(s, t);

        const targetPieces = [...marg[t].pieces.keys()];
        const hasOpp = targetPieces.some((ch) => colorOf(ch) !== state.turn);
        const hasOtherOwn = targetPieces.some((ch) => colorOf(ch) === state.turn && ch !== srcPiece);

        let measTag = "";
        let measInfo = "Unitary U_swap evolution";

        // Enforce No Double Occupancy via Cantwell §8 projective measurements!
        if (hasOpp) {
            if (isPawn && s % 8 !== t % 8) {
                // Pawn Diagonal Capture (§8.11.5): M_1 = source occupied & target occupied
                const res = runProjectiveMeasurement((b) => b[s] !== "." && b[t] !== "." && colorOf(b[t]) !== state.turn);
                measTag = `.c${res.outcome}`;
                measInfo = `Measured Capture ${res.outcome} (P(hit)=${Math.round(res.p1 * 100)}%)`;
                QGameFX.sfx("collapse");
                if (res.outcome === 0) { finishQuantumTurn(alg(s) + alg(t) + measTag, measInfo); return; }
            } else if (isJump) {
                // Capture Jump (Eq 18b): measure source square
                const res = runProjectiveMeasurement((b) => b[s] !== ".");
                measTag = `.m${res.outcome}`;
                measInfo = `Capture Jump M${res.outcome} (P(src)=${Math.round(res.p1 * 100)}%)`;
                QGameFX.sfx("collapse");
                if (res.outcome === 0) { finishQuantumTurn(alg(s) + alg(t) + measTag, measInfo); return; }
            } else {
                // Capture Slide (§8.6): M_1 = pathClear && source occupied && target opp
                const res = runProjectiveMeasurement((b) => path.every((sq) => b[sq] === ".") && b[s] !== "." && b[t] !== ".");
                measTag = `.c${res.outcome}`;
                measInfo = `Capture Slide M${res.outcome} (P=${Math.round(res.p1 * 100)}%)`;
                QGameFX.sfx("collapse");
                if (res.outcome === 0) { finishQuantumTurn(alg(s) + alg(t) + measTag, measInfo); return; }
            }
            // Execute capture across remaining projected branches
            const next = new Map();
            for (const [b, amp] of state.qBranches.entries()) {
                const arr = b.split("");
                if (arr[s] !== "." && path.every((sq) => arr[sq] === ".")) {
                    let movedPc = arr[s];
                    if (movedPc === "P" && Math.floor(t / 8) === 0) movedPc = "Q";
                    if (movedPc === "p" && Math.floor(t / 8) === 7) movedPc = "q";
                    arr[t] = movedPc;
                    arr[s] = ".";
                    const nb = arr.join("");
                    const prev = next.get(nb) || { re: 0, im: 0 };
                    const rot = cMul(amp, { re: 0, im: 1 });
                    next.set(nb, { re: prev.re + rot.re, im: prev.im + rot.im });
                } else {
                    const prev = next.get(b) || { re: 0, im: 0 };
                    next.set(b, { re: prev.re + amp.re, im: prev.im + amp.im });
                }
            }
            state.qBranches = normalizeBranches(next);
            finishQuantumTurn(alg(s) + alg(t) + measTag, measInfo);
            return;
        }

        if (hasOtherOwn || (isPawn && marg[t].prob > 0)) {
            // Blocked Jump/Slide (§8.2 / §8.5): measure target square empty (Eq 16b)
            const res = runProjectiveMeasurement((b) => b[t] === ".");
            measTag = `.b${res.outcome}`;
            measInfo = `Blocked Measure ${res.outcome} (P(open)=${Math.round(res.p1 * 100)}%)`;
            QGameFX.sfx("collapse");
            if (res.outcome === 0) { finishQuantumTurn(alg(s) + alg(t) + measTag, measInfo); return; }
        } else {
            QGameFX.sfx("move");
        }

        // Pure Standard Jump or Controlled Standard Slide (§6.1 / §6.2)
        const next = new Map();
        for (const [b, amp] of state.qBranches.entries()) {
            const pClear = path.every((sq) => b[sq] === ".");
            const occS = b[s] !== ".";
            const occT = b[t] !== ".";
            if (!pClear || (occS === occT)) {
                const prev = next.get(b) || { re: 0, im: 0 };
                next.set(b, { re: prev.re + amp.re, im: prev.im + amp.im });
            } else {
                const arr = b.split("");
                if (occS) {
                    let movedPc = arr[s];
                    if (movedPc === "P" && Math.floor(t / 8) === 0) movedPc = "Q";
                    if (movedPc === "p" && Math.floor(t / 8) === 7) movedPc = "q";
                    arr[t] = movedPc;
                    arr[s] = ".";
                } else {
                    arr[s] = arr[t];
                    arr[t] = ".";
                }
                const nb = arr.join("");
                const prev = next.get(nb) || { re: 0, im: 0 };
                const rot = cMul(amp, { re: 0, im: 1 });
                next.set(nb, { re: prev.re + rot.re, im: prev.im + rot.im });
            }
        }
        state.qBranches = normalizeBranches(next);

        // Selim Akl (§2.4): Landing on a dark square re-enters type superposition!
        if (state.qPreset === "akl") {
            const dark = (Math.floor(t / 8) + (t % 8)) % 2 === 1;
            if (dark && srcPiece.toUpperCase() !== "K" && srcPiece.toUpperCase() !== "P") {
                state.aklSuper.set(t, true);
                measInfo = "Landed on dark square → type superposed (§2.4)";
            }
            state.aklSuper.delete(s);
        }

        finishQuantumTurn(alg(s) + alg(t) + measTag, measInfo);
    }

    function executeQuantumSplit(s, t1, t2) {
        const marg = marginalInfo();
        const srcPiece = [...marg[s].pieces.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (!srcPiece || srcPiece.toUpperCase() === "P") return;
        const isJump = srcPiece.toUpperCase() === "N" || srcPiece.toUpperCase() === "K";
        const p1Sq = isJump ? [] : pathBetween(s, t1);
        const p2Sq = isJump ? [] : pathBetween(s, t2);
        const invR2 = Math.SQRT1_2;

        const next = new Map();
        const pushBranch = (arr, factor, amp) => {
            const nb = arr.join("");
            const contrib = cMul(amp, factor);
            const prev = next.get(nb) || { re: 0, im: 0 };
            next.set(nb, { re: prev.re + contrib.re, im: prev.im + contrib.im });
        };

        for (const [b, amp] of state.qBranches.entries()) {
            const c1 = p1Sq.every((sq) => b[sq] === ".");
            const c2 = p2Sq.every((sq) => b[sq] === ".");
            const occS = b[s] !== ".";
            const occ1 = b[t1] !== ".";
            const occ2 = b[t2] !== ".";
            const pcChar = b[s] !== "." ? b[s] : b[t1] !== "." ? b[t1] : b[t2];

            // Ensure no foreign piece values collide (Cantwell Def 1)
            const compatible = [s, t1, t2].every((sq) => b[sq] === "." || b[sq] === pcChar);
            if (!compatible || (!c1 && !c2)) {
                pushBranch(b.split(""), { re: 1, im: 0 }, amp);
                continue;
            }

            if (c1 && c2) {
                // Full 3-qubit Split Unitary (Eq 7) on |t2, t1, s>
                const bits = (occ2 ? 4 : 0) | (occ1 ? 2 : 0) | (occS ? 1 : 0);
                const emit = (newBits, factor) => {
                    const arr = b.split("");
                    arr[s] = newBits & 1 ? pcChar : ".";
                    arr[t1] = newBits & 2 ? pcChar : ".";
                    arr[t2] = newBits & 4 ? pcChar : ".";
                    pushBranch(arr, factor, amp);
                };
                if (bits === 1) { // |001> -> i/sqrt(2)(|010> + |100>)
                    emit(2, { re: 0, im: invR2 });
                    emit(4, { re: 0, im: invR2 });
                } else if (bits === 2) { // |010> -> 1/sqrt(2)(|010> - |100>)
                    emit(2, { re: invR2, im: 0 });
                    emit(4, { re: -invR2, im: 0 });
                } else if (bits === 4) { // |100> -> i|001>
                    emit(1, { re: 0, im: 1 });
                } else if (bits === 3) { // |011> -> i|110>
                    emit(6, { re: 0, im: 1 });
                } else if (bits === 5) { // |101> -> 1/sqrt(2)(-|011> + |101>)
                    emit(3, { re: -invR2, im: 0 });
                    emit(5, { re: invR2, im: 0 });
                } else if (bits === 6) { // |110> -> i/sqrt(2)(|011> + |101>)
                    emit(3, { re: 0, im: invR2 });
                    emit(5, { re: 0, im: invR2 });
                } else {
                    emit(bits, { re: 1, im: 0 });
                }
            } else {
                // One path blocked (§6.4): full iSwap on clear path!
                const targetClear = c1 ? t1 : t2;
                const occTC = b[targetClear] !== ".";
                if (occS !== occTC) {
                    const arr = b.split("");
                    arr[targetClear] = occS ? pcChar : ".";
                    arr[s] = occTC ? pcChar : ".";
                    pushBranch(arr, { re: 0, im: 1 }, amp);
                } else {
                    pushBranch(b.split(""), { re: 1, im: 0 }, amp);
                }
            }
        }

        state.qBranches = normalizeBranches(next);
        QGameFX.sfx("split");
        finishQuantumTurn(`${alg(s)}∧${alg(t1)}${alg(t2)}`, `Split U_split → ${state.qBranches.size} coherent states`);
    }

    function executeQuantumMerge(s1, s2, t) {
        const marg = marginalInfo();
        const pc1 = [...marg[s1].pieces.keys()][0];
        const pc2 = [...marg[s2].pieces.keys()][0];
        const pcChar = pc1 || pc2;
        if (!pcChar || pcChar.toUpperCase() === "P") return;
        const isJump = pcChar.toUpperCase() === "N" || pcChar.toUpperCase() === "K";
        const p1Sq = isJump ? [] : pathBetween(s1, t);
        const p2Sq = isJump ? [] : pathBetween(s2, t);
        const invR2 = Math.SQRT1_2;

        const next = new Map();
        const pushBranch = (arr, factor, amp) => {
            const nb = arr.join("");
            const contrib = cMul(amp, factor);
            const prev = next.get(nb) || { re: 0, im: 0 };
            next.set(nb, { re: prev.re + contrib.re, im: prev.im + contrib.im });
        };

        for (const [b, amp] of state.qBranches.entries()) {
            const c1 = p1Sq.every((sq) => b[sq] === ".");
            const c2 = p2Sq.every((sq) => b[sq] === ".");
            const compatible = [s1, s2, t].every((sq) => b[sq] === "." || b[sq] === pcChar);
            if (!compatible || !c1 || !c2) {
                pushBranch(b.split(""), { re: 1, im: 0 }, amp);
                continue;
            }
            // Exact Hermitian conjugate U_merge = U_split^\dagger on |s1, s2, t> (Eqs 10, 12)!
            const occ1 = b[s1] !== ".";
            const occ2 = b[s2] !== ".";
            const occT = b[t] !== ".";
            const bits = (occ1 ? 4 : 0) | (occ2 ? 2 : 0) | (occT ? 1 : 0);
            const emit = (newBits, factor) => {
                const arr = b.split("");
                arr[t] = newBits & 1 ? pcChar : ".";
                arr[s2] = newBits & 2 ? pcChar : ".";
                arr[s1] = newBits & 4 ? pcChar : ".";
                pushBranch(arr, factor, amp);
            };
            if (bits === 1) { // |001> -> -i|100>
                emit(4, { re: 0, im: -1 });
            } else if (bits === 2) { // |010> -> 1/sqrt(2)(|010> - i|001>)
                emit(2, { re: invR2, im: 0 });
                emit(1, { re: 0, im: -invR2 });
            } else if (bits === 4) { // |100> -> -1/sqrt(2)(i|001> + |010>)
                emit(1, { re: 0, im: -invR2 });
                emit(2, { re: -invR2, im: 0 });
            } else if (bits === 3) { // |011> -> -1/sqrt(2)(|101> + i|110>)
                emit(5, { re: -invR2, im: 0 });
                emit(6, { re: 0, im: -invR2 });
            } else if (bits === 5) { // |101> -> 1/sqrt(2)(|101> - i|110>)
                emit(5, { re: invR2, im: 0 });
                emit(6, { re: 0, im: -invR2 });
            } else if (bits === 6) { // |110> -> -i|011>
                emit(3, { re: 0, im: -1 });
            } else {
                emit(bits, { re: 1, im: 0 });
            }
        }
        state.qBranches = normalizeBranches(next);
        QGameFX.sfx("split");
        finishQuantumTurn(`${alg(s1)}${alg(s2)}∧${alg(t)}`, `Merge U† → ${state.qBranches.size} branches (Interference!)`);
    }

    function kingProbabilities() {
        let pW = 0, pB = 0;
        for (const [b, amp] of state.qBranches.entries()) {
            const p = amp.re * amp.re + amp.im * amp.im;
            if (b.includes("K")) pW += p;
            if (b.includes("k")) pB += p;
        }
        return { pW, pB };
    }

    function finishQuantumTurn(algStr, measMsg) {
        state.selS1 = null;
        state.selS2 = null;
        state.selT1 = null;
        state.lastAlg = algStr;
        state.lastMeas = measMsg;

        const { pW, pB } = kingProbabilities();
        if (state.qPreset === "full" || state.qPreset === "akl") {
            if (pW < 1e-4 && pB < 1e-4) {
                state.over = true;
                state.winner = "Draw";
                QGameFX.sfx("win");
            } else if (pB < 1e-4) {
                state.over = true;
                state.winner = "White";
                state.lastMeas = "Black King probability = 0%! White wins!";
                QGameFX.sfx("win");
            } else if (pW < 1e-4) {
                state.over = true;
                state.winner = "Black";
                state.lastMeas = "White King probability = 0%! Black wins!";
                QGameFX.sfx("win");
            }
        }

        if (!state.over) {
            if (state.qPreset !== "bell" && state.qPreset !== "interf") {
                state.turn = state.turn === "w" ? "b" : "w";
            }
        }
        render();
        if (!state.over && state.opp === "ai" && state.turn === "b" && (state.qPreset === "full" || state.qPreset === "akl")) {
            setTimeout(aiMoveQuantum, 380);
        }
    }

    function aiMoveQuantum() {
        if (state.realm !== "quantum" || state.over || state.turn !== "b") return;
        const marg = marginalInfo();
        const cands = [];
        for (let s = 0; s < 64; s++) {
            const pcs = [...marg[s].pieces.entries()];
            if (!pcs.length) continue;
            const dom = pcs.sort((a, b) => b[1] - a[1])[0][0];
            if (colorOf(dom) !== "b") continue;
            const targets = quantumTargetsFrom(s, marg);
            if (!targets.length) continue;

            // Occasional Split move on Knights/Bishops/Queens if superposition size < 16!
            if (state.qBranches.size < 16 && dom.toUpperCase() !== "p" && dom.toUpperCase() !== "P" && targets.length >= 2 && Math.random() < 0.35) {
                const empties = targets.filter((t) => marg[t].prob === 0);
                if (empties.length >= 2) {
                    executeQuantumSplit(s, empties[0], empties[1]);
                    return;
                }
            }

            for (const t of targets) {
                const capVal = [...marg[t].pieces.entries()].reduce((acc, [ch, pr]) => acc + (isWhitePc(ch) ? (PIECE_VAL[ch] || 1) * pr : 0), 0);
                const sc = capVal * 12 + (Math.floor(t / 8) - Math.floor(s / 8)) * 0.4 + Math.random() * 0.8;
                cands.push({ s, t, sc });
            }
        }
        if (!cands.length) return;
        cands.sort((a, b) => b.sc - a.sc);
        executeQuantumStandardMove(cands[0].s, cands[0].t);
    }

    /* ---------- Paper §11 Preset One-Click Script Runner ---------- */

    function runNextDemoStep() {
        if (state.qPreset === "bell") {
            const seq = [
                () => executeQuantumSplit(rcSq(7, 0), rcSq(6, 0), rcSq(7, 1)), // a1 ^ a2 b1
                () => executeQuantumStandardMove(rcSq(7, 1), rcSq(7, 0)),       // b1 a1
                () => executeQuantumStandardMove(rcSq(7, 1), rcSq(6, 0)),       // b1 a2 -> Bell |Ψ+⟩!
            ];
            if (state.demoStep < seq.length) { seq[state.demoStep++](); }
        } else if (state.qPreset === "interf") {
            const seq = [
                () => executeQuantumSplit(rcSq(7, 0), rcSq(6, 0), rcSq(7, 1)), // a1 ^ a2 b1
                () => executeQuantumSplit(rcSq(6, 0), rcSq(7, 0), rcSq(6, 1)), // a2 ^ a1 b2
                () => executeQuantumSplit(rcSq(7, 1), rcSq(7, 0), rcSq(6, 1)), // b1 ^ a1 b2 -> Interference 73%/2%/25%!
            ];
            if (state.demoStep < seq.length) { seq[state.demoStep++](); }
        }
    }

    /* ---------- Click Handling ---------- */

    function onSquareClick(sq) {
        if (state.over) return;
        if (state.realm === "classical") {
            if (state.opp === "ai" && state.turn === "b") return;
            if (state.selS1 !== null && legalClassicalMoves(state.selS1).includes(sq)) {
                executeClassicalMove(state.selS1, sq);
                return;
            }
            const pc = state.cBoard[sq];
            if (pc !== "." && colorOf(pc) === state.turn) {
                state.selS1 = state.selS1 === sq ? null : sq;
                render();
            } else {
                state.selS1 = null;
                render();
            }
            return;
        }

        // Quantum Realm Click Handler
        if (state.opp === "ai" && state.turn === "b" && (state.qPreset === "full" || state.qPreset === "akl")) return;
        const marg = marginalInfo();

        if (state.op === "std") {
            if (state.selS1 !== null) {
                const targets = quantumTargetsFrom(state.selS1, marg);
                if (targets.includes(sq)) {
                    executeQuantumStandardMove(state.selS1, sq);
                    return;
                }
            }
            const hasOwn = [...marg[sq].pieces.keys()].some((ch) => colorOf(ch) === state.turn);
            if (hasOwn) {
                // Selim Akl collapse-on-select (§2.4)
                if (state.qPreset === "akl" && state.aklSuper.has(sq)) {
                    const pool = state.turn === "w" ? ["Q", "R", "B", "N"] : ["q", "r", "b", "n"];
                    const chosen = pool[Math.floor(Math.random() * pool.length)];
                    const next = new Map();
                    for (const [b, amp] of state.qBranches.entries()) {
                        const arr = b.split("");
                        if (arr[sq] !== ".") arr[sq] = chosen;
                        next.set(arr.join(""), amp);
                    }
                    state.qBranches = normalizeBranches(next);
                    state.aklSuper.delete(sq);
                    state.lastMeas = `Selim Akl measured → ${chosen}`;
                    QGameFX.sfx("collapse");
                }
                state.selS1 = state.selS1 === sq ? null : sq;
                render();
            } else {
                state.selS1 = null;
                render();
            }
        } else if (state.op === "split") {
            if (state.selS1 === null) {
                const hasOwn = [...marg[sq].pieces.keys()].some((ch) => colorOf(ch) === state.turn && ch.toUpperCase() !== "P");
                if (hasOwn) { state.selS1 = sq; state.selT1 = null; render(); }
                return;
            }
            if (sq === state.selS1 && !state.selT1) { state.selS1 = null; render(); return; }
            const targets = quantumTargetsFrom(state.selS1, marg);
            if (!targets.includes(sq)) return;
            if (state.selT1 === null) {
                state.selT1 = sq;
                render();
            } else if (sq !== state.selT1) {
                executeQuantumSplit(state.selS1, state.selT1, sq);
            }
        } else if (state.op === "merge") {
            if (state.selS1 === null) {
                const hasOwn = [...marg[sq].pieces.keys()].some((ch) => colorOf(ch) === state.turn && ch.toUpperCase() !== "P");
                if (hasOwn) { state.selS1 = sq; render(); }
                return;
            }
            if (state.selS2 === null) {
                if (sq === state.selS1) { state.selS1 = null; render(); return; }
                const p1 = [...marg[state.selS1].pieces.keys()][0];
                if (marg[sq].pieces.has(p1)) {
                    state.selS2 = sq;
                    render();
                }
                return;
            }
            const t1Set = new Set(quantumTargetsFrom(state.selS1, marg));
            const t2List = quantumTargetsFrom(state.selS2, marg);
            if (t1Set.has(sq) && t2List.includes(sq)) {
                executeQuantumMerge(state.selS1, state.selS2, sq);
            }
        }
    }

    /* ---------- Render ---------- */

    function classicalMaterialDiff() {
        let diff = 0;
        for (const ch of state.cBoard) {
            if (ch === "." || ch.toUpperCase() === "K") continue;
            diff += isWhitePc(ch) ? PIECE_VAL[ch] : -PIECE_VAL[ch];
        }
        const r = Math.round(diff * 10) / 10;
        return r === 0 ? "Even" : r > 0 ? `White +${r}` : `Black +${Math.abs(r)}`;
    }

    function render() {
        const isQ = state.realm === "quantum";
        const h2 = document.querySelector(".info h2");
        if (h2) h2.textContent = isQ ? "Quantum Chess" : "Chess · 8×8 FIDE";
        document.title = isQ ? "Quantum Chess — arXiv:1906.05836 (Cantwell 2019)" : "Chess — Standard 8×8 FIDE";
        $("qc-mode-wrap").hidden = !isQ;
        $("qc-preset-wrap").hidden = !isQ;
        const isDemo = isQ && (state.qPreset === "bell" || state.qPreset === "interf");
        $("qc-demo-step-btn").hidden = !isDemo;
        if (isDemo) $("qc-demo-step-btn").textContent = state.demoStep >= 3 ? "Preset Complete" : `Run Paper Step ${state.demoStep + 1}/3`;

        $("qc-blurb").innerHTML = isQ
            ? "Cantwell Quantum Chess (2019): 64-qubit occupancy superposition with <strong>√iSwap Split</strong>, Hermitian-conjugate <strong>Merge interference</strong>, and projective measurement."
            : "Standard 8×8 Chess. Flip to <strong>Quantum Regime</strong> for Cantwell's 64-qubit superposition, Split/Merge unitaries, and Bell/Interference labs.";

        $("qc-eq").textContent = isQ
            ? "U_split = (I⊗iSwap)(√iSwap⊗I)  ·  U_merge = U_split†  ·  No Check"
            : "Classical: Basis state |B⟩ ∈ {0,1}⁶⁴  ·  Check & Checkmate rules";

        $("qc-badge").textContent = isQ
            ? state.qPreset === "akl" ? "SELIM AKL QUANTUM CHESS (§2.4)" : "CANTWELL QUANTUM CHESS |ψ_B⟩"
            : "STANDARD CHESS · FIDE 8×8";

        $("qc-status").textContent = state.over ? `${state.winner} Wins!` : `${state.turn === "w" ? "White" : "Black"} to move`;
        $("qc-meta").textContent = state.over ? `${state.winner} Victory` : isQ ? `Op: ${state.op.toUpperCase()}` : `${state.turn === "w" ? "White" : "Black"}'s turn`;
        $("qc-last-alg").textContent = state.lastAlg;
        $("qc-meas-note").textContent = state.lastMeas;

        document.querySelectorAll("#qc-op-grid button").forEach((b) => b.classList.toggle("active", b.dataset.op === state.op));

        const marg = isQ ? marginalInfo() : null;
        if (isQ) {
            const { pW, pB } = kingProbabilities();
            $("qc-telemetry").innerHTML = `
              <strong>K_W:</strong> ${Math.round(pW * 100)}% · <strong>K_B:</strong> ${Math.round(pB * 100)}%<br />
              <strong>Hilbert |𝒮|:</strong> ${state.qBranches.size} · Turn: ${state.turn === "w" ? "White" : "Black"}
            `;
        } else {
            const kSqCheck = state.cBoard.indexOf(state.turn === "w" ? "K" : "k");
            const chk = kSqCheck >= 0 && isSquareAttacked(state.cBoard, kSqCheck, state.turn === "w" ? "b" : "w");
            $("qc-telemetry").innerHTML = `
              <strong>Material:</strong> ${classicalMaterialDiff()} · <strong>Turn:</strong> ${state.turn === "w" ? "White" : "Black"}<br />
              <strong>Board State:</strong> ${state.over ? state.lastMeas : chk ? "CHECK!" : "Normal FIDE Play"}
            `;
        }

        // Legal highlight targets
        const legal = new Set();
        if (!state.over) {
            if (!isQ && state.selS1 !== null) {
                legalClassicalMoves(state.selS1).forEach((x) => legal.add(x));
            } else if (isQ && state.selS1 !== null) {
                if (state.op === "std" || state.op === "split") {
                    quantumTargetsFrom(state.selS1, marg).forEach((x) => legal.add(x));
                } else if (state.op === "merge" && state.selS2 !== null) {
                    const t1 = new Set(quantumTargetsFrom(state.selS1, marg));
                    quantumTargetsFrom(state.selS2, marg).forEach((x) => { if (t1.has(x)) legal.add(x); });
                }
            }
        }

        const gridEl = $("qc-grid");
        gridEl.innerHTML = "";
        for (let sq = 0; sq < 64; sq++) {
            const { r, c } = sqRC(sq);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "qc-sq " + ((r + c) % 2 === 0 ? "light" : "dark");
            btn.dataset.sq = sq;
            btn.dataset.alg = alg(sq);

            if (state.selS1 === sq) btn.classList.add("sel-src");
            if (state.selS2 === sq) btn.classList.add("sel-s2");
            if (state.selT1 === sq) btn.classList.add("sel-t1");
            if (legal.has(sq)) btn.classList.add("legal");
            if (!isQ && state.cBoard[sq] === (state.turn === "w" ? "K" : "k") && isSquareAttacked(state.cBoard, sq, state.turn === "w" ? "b" : "w")) btn.classList.add("in-check");

            if (r === 7 || c === 0) {
                const coord = document.createElement("span");
                coord.className = "sq-coord";
                coord.textContent = r === 7 && c === 0 ? "a1" : r === 7 ? alg(sq)[0] : String(8 - r);
                btn.appendChild(coord);
            }

            if (!isQ) {
                const pc = state.cBoard[sq];
                if (pc !== ".") {
                    if (legal.has(sq)) btn.classList.add("capture-hint");
                    const g = document.createElement("span");
                    g.className = "chess-glyph " + (isWhitePc(pc) ? "white-pc" : "black-pc");
                    g.textContent = GLYPHS[pc];
                    btn.appendChild(g);
                }
            } else {
                const inf = marg[sq];
                if (inf.prob > 0.001) {
                    const dom = [...inf.pieces.entries()].sort((a, b) => b[1] - a[1])[0][0];
                    if (legal.has(sq) && colorOf(dom) !== state.turn) btn.classList.add("capture-hint");
                    const g = document.createElement("span");
                    g.className = "chess-glyph " + (isWhitePc(dom) ? "white-pc" : "black-pc");
                    g.style.opacity = String(0.38 + 0.62 * Math.min(1, inf.prob));
                    g.textContent = GLYPHS[dom];
                    btn.appendChild(g);

                    if (state.aklSuper.has(sq)) {
                        const badge = document.createElement("span");
                        badge.className = "q-prob-badge akl";
                        badge.textContent = "?|ψ⟩";
                        btn.appendChild(badge);
                    } else if (inf.prob < 0.995) {
                        const badge = document.createElement("span");
                        badge.className = "q-prob-badge";
                        badge.textContent = `${Math.round(inf.prob * 100)}%`;
                        btn.appendChild(badge);
                    }
                }
            }

            btn.addEventListener("click", () => onSquareClick(sq));
            gridEl.appendChild(btn);
        }

        // Render SVG entanglement arcs connecting fractional occupancy squares
        const svg = $("qc-links");
        svg.innerHTML = "";
        if (isQ) {
            const fracWhite = [];
            const fracBlack = [];
            for (let sq = 0; sq < 64; sq++) {
                if (marg[sq].prob > 0.01 && marg[sq].prob < 0.995) {
                    const dom = [...marg[sq].pieces.keys()][0];
                    if (isWhitePc(dom)) fracWhite.push(sq);
                    else fracBlack.push(sq);
                }
            }
            const drawGroup = (list, stroke) => {
                for (let i = 0; i < list.length - 1; i++) {
                    const a = sqRC(list[i]), b = sqRC(list[i + 1]);
                    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
                    line.setAttribute("x1", a.c * 50 + 25);
                    line.setAttribute("y1", a.r * 50 + 25);
                    line.setAttribute("x2", b.c * 50 + 25);
                    line.setAttribute("y2", b.r * 50 + 25);
                    line.setAttribute("stroke", stroke);
                    line.setAttribute("stroke-width", "1.8");
                    line.setAttribute("stroke-dasharray", "4 4");
                    svg.appendChild(line);
                }
            };
            drawGroup(fracWhite, "rgba(42, 232, 255, 0.5)");
            drawGroup(fracBlack, "rgba(255, 71, 111, 0.5)");
        }
    }

    $("qc-opp-sel").addEventListener("change", (e) => {
        state.opp = e.target.value;
    });
    $("qc-preset-sel").addEventListener("change", (e) => {
        state.qPreset = e.target.value;
        resetBoard();
    });
    document.querySelectorAll("#qc-op-grid button").forEach((b) => {
        b.addEventListener("click", () => {
            state.op = b.dataset.op;
            state.selS1 = null;
            state.selS2 = null;
            state.selT1 = null;
            render();
        });
    });
    $("qc-new-btn").addEventListener("click", resetBoard);
    $("qc-demo-step-btn").addEventListener("click", runNextDemoStep);

    const isEmbed = new URLSearchParams(location.search).has("embed");

    QGameFX.init({
        stageSelector: "#qc-stage",
        title: "Quantum Chess",
        citation: "Christopher Cantwell (2019, arXiv:1906.05836) & Selim Akl (2010, §2.4)",
        initialRealm: "classical",
        embedRealm: "quantum",
        classicalTitle: "Standard 8×8 Chess",
        classicalRules: [
            "Every piece occupies a single square with probability 1.",
            "Pieces follow FIDE rules including castling, en passant, and promotion.",
            "Check & Checkmate govern legality and victory.",
        ],
        quantumTitle: "Cantwell Quantum Chess",
        quantumRules: [
            "64-qubit occupancy superposition |ψ_B⟩ governed by the No Double Occupancy Rule.",
            "Move / Capture performs iSwap Jumps/Slides with projective measurements M₀/M₁ whenever a blocker or opponent piece creates conflict.",
            "Split (s∧t₁t₂) applies √iSwap followed by iSwap to split any non-pawn into two superposed targets; Merge (s₁s₂∧t) runs U† to interfere branches!",
            "No concept of check — Kings can enter superposition; win by reducing the opponent King's total probability to 0%.",
        ],
        fxNote: "Use the preset dropdown in Quantum mode to step directly through Cantwell §11.1 Bell States, §11.2 Interference (0.73 / 0.02 / 0.25), or Selim Akl's §2.4 piece-type superposition!",
        onFlip: (nextRealm) => {
            state.realm = nextRealm;
            resetBoard();
        },
    });

    state.realm = QGameFX.realm;

    if (isEmbed) {
        state.opp = "2p";
        if (state.realm === "classical") {
            // Seed crisp classical Italian Game opening: 1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5
            executeClassicalMove(rcSq(6, 4), rcSq(4, 4));
            executeClassicalMove(rcSq(1, 4), rcSq(3, 4));
            executeClassicalMove(rcSq(7, 6), rcSq(5, 5));
            executeClassicalMove(rcSq(0, 1), rcSq(2, 2));
            executeClassicalMove(rcSq(7, 5), rcSq(4, 2));
            executeClassicalMove(rcSq(0, 5), rcSq(3, 2));
        } else {
            state.realm = "quantum";
        state.opp = "2p";
        // Seed crisp live superposition showcasing split Knights, Rook & King!
        state.qBranches = new Map([[START_FEN_BOARD, { re: 1, im: 0 }]]);
        executeQuantumSplit(rcSq(7, 6), rcSq(5, 5), rcSq(5, 7)); // Ng1 ^ f3 h3
        executeQuantumStandardMove(rcSq(1, 4), rcSq(3, 4));     // e7 -> e5
        executeQuantumSplit(rcSq(7, 1), rcSq(5, 0), rcSq(5, 2)); // Nb1 ^ a3 c3
        }
    }

    render();
})();
