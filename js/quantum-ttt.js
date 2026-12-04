/*
  Tic-Tac-Toe <-> Quantum Tic-Tac-Toe (Goff 2006 / Nagy 2012, arXiv:1906.05836 §2.1)
  - Classical mode: 3x3 deterministic board + Minimax AI or 2P
  - Quantum mode: spooky subscripted pairs (X_k, O_k), entanglement graph edges,
    cycle detection, Goff opponent-choice collapse OR Nagy 50/50 Born collapse,
    and Goff tie-break scoring (1.0 / 0.5).
*/

(function () {
    const LINES = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6],
    ];

    const coords = (idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        return { x: 60 + col * 120, y: 60 + row * 120 };
    };

    const $ = (id) => document.getElementById(id);

    const state = {
        realm: "classical",
        opponent: "ai",
        collapseLaw: "goff",
        turn: 1,
        player: "X",
        scores: { X: 0, O: 0 },
        over: false,
        winLines: [],
        // Classical state
        cBoard: Array(9).fill(null),
        // Quantum state
        collapsed: Array(9).fill(null), // null or { player, moveNum }
        moves: [], // { moveNum, player, sq: [a, b], resolved: null | 0 | 1 }
        pickA: null,
        pendingCollapse: null, // { closingMoveIdx, chooser, cycleMoves: Set, cycleSquares: Set, options: [sqA, sqB] }
    };

    function resetBoard(keepScores = true) {
        if (!keepScores) state.scores = { X: 0, O: 0 };
        state.turn = 1;
        state.player = "X";
        state.over = false;
        state.winLines = [];
        state.cBoard = Array(9).fill(null);
        state.collapsed = Array(9).fill(null);
        state.moves = [];
        state.pickA = null;
        state.pendingCollapse = null;
        render();
    }

    /* ---------- Classical Engine & Minimax AI ---------- */

    function checkClassicalWinner(b) {
        for (const line of LINES) {
            const [a, c, d] = line;
            if (b[a] && b[a] === b[c] && b[a] === b[d]) return { winner: b[a], line };
        }
        if (b.every((v) => v !== null)) return { winner: "Draw", line: null };
        return null;
    }

    function minimax(b, player, depth) {
        const res = checkClassicalWinner(b);
        if (res) {
            if (res.winner === "O") return { score: 10 - depth };
            if (res.winner === "X") return { score: depth - 10 };
            return { score: 0 };
        }
        let best = { score: player === "O" ? -999 : 999, idx: -1 };
        for (let i = 0; i < 9; i++) {
            if (b[i] !== null) continue;
            b[i] = player;
            const out = minimax(b, player === "O" ? "X" : "O", depth + 1);
            b[i] = null;
            if (player === "O" ? out.score > best.score : out.score < best.score) {
                best = { score: out.score, idx: i };
            }
        }
        return best;
    }

    function playClassical(idx) {
        if (state.over || state.cBoard[idx] !== null) return;
        state.cBoard[idx] = state.player;
        QGameFX.sfx("move");
        const res = checkClassicalWinner(state.cBoard);
        if (res) {
            state.over = true;
            if (res.winner === "X" || res.winner === "O") {
                state.scores[res.winner] += 1;
                state.winLines = [{ line: res.line, player: res.winner }];
                QGameFX.sfx("win");
            }
            render();
            return;
        }
        state.player = state.player === "X" ? "O" : "X";
        state.turn++;
        render();

        if (!state.over && state.opponent === "ai" && state.player === "O") {
            setTimeout(() => {
                if (state.realm !== "classical" || state.over || state.player !== "O") return;
                const mv = minimax([...state.cBoard], "O", 0);
                if (mv.idx >= 0) playClassical(mv.idx);
            }, 320);
        }
    }

    /* ---------- Quantum Tic-Tac-Toe Engine (§2.1) ---------- */

    function uncollapsedSquares() {
        const res = [];
        for (let i = 0; i < 9; i++) if (!state.collapsed[i]) res.push(i);
        return res;
    }

    // BFS/DFS path check between sqA and sqB over active unresolved moves
    function findCycleIfConnected(sqA, sqB, extraEdgeIdx) {
        // Active unresolved moves build an entanglement multigraph.
        // Finding any cycle containing the newly added edge sqA <-> sqB returns the cycle edges & squares.
        const adj = Array.from({ length: 9 }, () => []);
        state.moves.forEach((m, idx) => {
            if (idx === extraEdgeIdx || m.resolved !== null) return;
            const [u, v] = m.sq;
            adj[u].push({ to: v, edgeIdx: idx });
            adj[v].push({ to: u, edgeIdx: idx });
        });

        const visited = new Set([sqA]);
        const parent = new Map();
        const queue = [sqA];
        while (queue.length) {
            const cur = queue.shift();
            if (cur === sqB) {
                const cycleSquares = new Set([sqA, sqB]);
                const cycleMoves = new Set([extraEdgeIdx]);
                let trace = sqB;
                while (trace !== sqA) {
                    const p = parent.get(trace);
                    cycleMoves.add(p.edgeIdx);
                    cycleSquares.add(p.from);
                    trace = p.from;
                }
                // Include any stem/connected component attached moves as eligible visually,
                // while highlighting the exact loop.
                return { cycleSquares, cycleMoves };
            }
            for (const nxt of adj[cur]) {
                if (!visited.has(nxt.to)) {
                    visited.add(nxt.to);
                    parent.set(nxt.to, { from: cur, edgeIdx: nxt.edgeIdx });
                    queue.push(nxt.to);
                }
            }
        }
        return null;
    }

    function executeCollapse(closingMoveIdx, chosenSquare) {
        const m = state.moves[closingMoveIdx];
        m.resolved = chosenSquare === m.sq[0] ? 0 : 1;
        state.collapsed[chosenSquare] = { player: m.player, moveNum: m.moveNum };
        state.pendingCollapse = null;
        QGameFX.sfx("collapse");

        // Propagate collapse cascade through all unresolved entangled moves sharing a collapsed square
        let changed = true;
        while (changed) {
            changed = false;
            for (let i = 0; i < state.moves.length; i++) {
                const mv = state.moves[i];
                if (mv.resolved !== null) continue;
                const [s0, s1] = mv.sq;
                if (state.collapsed[s0] && !state.collapsed[s1]) {
                    mv.resolved = 1;
                    state.collapsed[s1] = { player: mv.player, moveNum: mv.moveNum };
                    changed = true;
                } else if (state.collapsed[s1] && !state.collapsed[s0]) {
                    mv.resolved = 0;
                    state.collapsed[s0] = { player: mv.player, moveNum: mv.moveNum };
                    changed = true;
                } else if (state.collapsed[s0] && state.collapsed[s1]) {
                    mv.resolved = 0;
                }
            }
        }

        evaluateQuantumOutcome();
    }

    function evaluateQuantumOutcome() {
        const winners = [];
        for (const line of LINES) {
            const cells = line.map((i) => state.collapsed[i]);
            if (cells.every((c) => c && c.player === cells[0].player)) {
                const maxSub = Math.max(...cells.map((c) => c.moveNum));
                winners.push({ player: cells[0].player, line, maxSub });
            }
        }

        if (winners.length) {
            state.over = true;
            const xBest = winners.filter((w) => w.player === "X").sort((a, b) => a.maxSub - b.maxSub)[0];
            const oBest = winners.filter((w) => w.player === "O").sort((a, b) => a.maxSub - b.maxSub)[0];
            if (xBest && oBest) {
                if (xBest.maxSub < oBest.maxSub) {
                    state.scores.X += 1;
                    state.scores.O += 0.5;
                } else {
                    state.scores.O += 1;
                    state.scores.X += 0.5;
                }
                state.winLines = [xBest, oBest];
            } else {
                const win = xBest || oBest;
                state.scores[win.player] += 1;
                state.winLines = [win];
            }
            QGameFX.sfx("win");
            render();
            return;
        }

        // Check full board / 1 left auto-end check
        if (uncollapsedSquares().length === 0) {
            state.over = true;
            render();
            return;
        }

        advanceQuantumTurn();
    }

    function advanceQuantumTurn() {
        state.player = state.player === "X" ? "O" : "X";
        state.turn++;
        render();

        if (!state.over && state.opponent === "ai" && state.player === "O" && !state.pendingCollapse) {
            setTimeout(aiQuantumMove, 380);
        }
    }

    function playQuantumSquare(idx) {
        if (state.over || state.collapsed[idx]) return;

        // Handling active collapse selection by player clicking one of the cycle choices
        if (state.pendingCollapse) {
            if (state.pendingCollapse.options.includes(idx)) {
                executeCollapse(state.pendingCollapse.closingMoveIdx, idx);
            }
            return;
        }

        const open = uncollapsedSquares();
        // Last remaining open square collapses directly
        if (open.length === 1 && idx === open[0]) {
            state.collapsed[idx] = { player: state.player, moveNum: state.turn };
            state.moves.push({ moveNum: state.turn, player: state.player, sq: [idx, idx], resolved: 0 });
            QGameFX.sfx("collapse");
            evaluateQuantumOutcome();
            return;
        }

        if (state.pickA === null) {
            state.pickA = idx;
            QGameFX.sfx("move");
            render();
            return;
        }

        if (state.pickA === idx) {
            // Deselect if same square clicked
            state.pickA = null;
            render();
            return;
        }

        // Commit spooky pair on [pickA, idx]
        const sqA = state.pickA;
        const sqB = idx;
        state.pickA = null;
        const mvIdx = state.moves.length;
        state.moves.push({ moveNum: state.turn, player: state.player, sq: [sqA, sqB], resolved: null });
        QGameFX.sfx("split");

        const cyc = findCycleIfConnected(sqA, sqB, mvIdx);
        if (cyc) {
            const chooser = state.player === "X" ? "O" : "X";
            if (state.collapseLaw === "nagy") {
                // Born-rule probabilistic collapse: 50/50 choice between sqA and sqB
                const picked = Math.random() < 0.5 ? sqA : sqB;
                state.pendingCollapse = { closingMoveIdx: mvIdx, chooser: "BORN", ...cyc, options: [sqA, sqB] };
                render();
                setTimeout(() => {
                    if (state.pendingCollapse && state.pendingCollapse.closingMoveIdx === mvIdx) {
                        executeCollapse(mvIdx, picked);
                    }
                }, 460);
                return;
            }
            state.pendingCollapse = {
                closingMoveIdx: mvIdx,
                chooser,
                ...cyc,
                options: [sqA, sqB],
            };
            render();
            if (state.opponent === "ai" && chooser === "O") {
                setTimeout(() => aiChooseCollapse(mvIdx, sqA, sqB), 520);
            }
            return;
        }

        advanceQuantumTurn();
    }

    function aiChooseCollapse(mvIdx, sqA, sqB) {
        if (!state.pendingCollapse || state.pendingCollapse.closingMoveIdx !== mvIdx) return;
        // Pick whichever option leaves X weaker or gives O stronger line
        const testOutcome = (choice) => {
            const snapC = state.collapsed.map((c) => (c ? { ...c } : null));
            const m = state.moves[mvIdx];
            snapC[choice] = { player: m.player, moveNum: m.moveNum };
            let score = 0;
            for (const line of LINES) {
                const marks = line.map((i) => snapC[i]);
                if (marks.every((c) => c && c.player === "O")) score += 40;
                if (marks.every((c) => c && c.player === "X")) score -= 45;
            }
            return score;
        };
        const chosen = testOutcome(sqA) >= testOutcome(sqB) ? sqA : sqB;
        executeCollapse(mvIdx, chosen);
    }

    function aiQuantumMove() {
        if (state.realm !== "quantum" || state.over || state.player !== "O" || state.pendingCollapse) return;
        const open = uncollapsedSquares();
        if (open.length === 1) {
            playQuantumSquare(open[0]);
            return;
        }
        // Score open squares prioritizing center & empty squares without creating bad X collapse cycles
        const spookyDeg = Array(9).fill(0);
        state.moves.forEach((m) => {
            if (m.resolved === null) {
                spookyDeg[m.sq[0]]++;
                spookyDeg[m.sq[1]]++;
            }
        });
        const ranked = [...open].sort((a, b) => {
            const sa = (a === 4 ? 3 : a % 2 === 0 ? 2 : 1) - spookyDeg[a] * 0.6;
            const sb = (b === 4 ? 3 : b % 2 === 0 ? 2 : 1) - spookyDeg[b] * 0.6;
            return sb - sa + (Math.random() - 0.5) * 0.8;
        });
        playQuantumSquare(ranked[0]);
        setTimeout(() => {
            if (state.realm === "quantum" && !state.over && state.player === "O") {
                playQuantumSquare(ranked[1]);
            }
        }, 220);
    }

    /* ---------- Rendering ---------- */

    function render() {
        const isQ = state.realm === "quantum";
        const h2 = document.querySelector(".info h2");
        if (h2) h2.textContent = isQ ? "Quantum Tic-Tac-Toe" : "Tic-Tac-Toe";
        document.title = isQ ? "Quantum Tic-Tac-Toe — arXiv:1906.05836 §2.1" : "Tic-Tac-Toe — Standard 3×3";
        $("collapse-rule-wrap").hidden = !isQ;

        $("mode-blurb").innerHTML = isQ
            ? "Quantum Tic-Tac-Toe (Goff 2006 / Nagy 2012): place spooky marks <strong>X_k, O_k</strong> across two entangled squares until closing a cycle triggers measurement collapse."
            : "Standard 3×3 grid. Flip to <strong>Quantum Regime</strong> to place spooky subscripted pairs X_k, O_k and trigger entanglement-cycle collapse.";

        $("mode-eq").textContent = isQ
            ? "|ψ_k⟩ = (|s_a⟩ + |s_b⟩)/√2  ·  Cycle Closure ⇒ Collapse Cascade"
            : "Classical: s_i ∈ {∅, X, O}  ·  Deterministic single-square placement";

        $("board-badge").textContent = isQ ? "QUANTUM |ψ⟩ · ENTANGLED" : "STANDARD 3×3";

        let prompt = "";
        if (state.over) {
            if (!isQ) {
                prompt = state.winLines.length ? `${state.winLines[0].player} wins the round!` : "Classical Draw";
            } else {
                prompt = state.winLines.length
                    ? state.winLines.length > 1
                        ? `Simultaneous! ${state.winLines[0].maxSub < state.winLines[1].maxSub ? state.winLines[0].player : state.winLines[1].player} leads (+1 / +0.5)`
                        : `${state.winLines[0].player} collapsed 3-in-a-row!`
                    : "All squares collapsed — Draw";
            }
        } else if (!isQ) {
            prompt = `Turn ${state.turn} · ${state.player} to place`;
        } else if (state.pendingCollapse) {
            prompt =
                state.collapseLaw === "nagy"
                    ? "Sampling Born probability P = 1/2…"
                    : `Cycle closed! ${state.pendingCollapse.chooser} chooses collapse square`;
        } else {
            const openCnt = uncollapsedSquares().length;
            if (openCnt === 1) prompt = `Turn ${state.turn} · ${state.player} places final mark`;
            else prompt = state.pickA === null ? `Turn ${state.turn} · ${state.player} pick Square A` : `Turn ${state.turn} · ${state.player} pick Square B`;
        }
        $("board-prompt").textContent = prompt;
        $("turn-status").textContent = prompt;

        const spookyCount = state.moves.filter((m) => m.resolved === null).length;
        $("score-box").innerHTML = `
          <strong>Score:</strong> X ${state.scores.X.toFixed(1)} · O ${state.scores.O.toFixed(1)}<br />
          <strong>${isQ ? "Entangled pairs:" : "Round:"}</strong> ${isQ ? spookyCount : state.turn + " · Marks " + state.cBoard.filter(Boolean).length}
        `;

        // Collapse banner for Goff manual selection
        const colBanner = $("collapse-banner");
        if (isQ && state.pendingCollapse && state.collapseLaw === "goff") {
            const pc = state.pendingCollapse;
            const mv = state.moves[pc.closingMoveIdx];
            colBanner.hidden = false;
            $("collapse-msg").textContent = `${mv.player}_${mv.moveNum} closed an entanglement cycle! ${pc.chooser} chooses where ${mv.player}_${mv.moveNum} collapses:`;
            const choicesEl = $("collapse-choices");
            choicesEl.innerHTML = pc.options
                .map((sq) => `<button type="button" data-col-sq="${sq}">Collapse to Cell ${sq + 1}</button>`)
                .join("");
            choicesEl.querySelectorAll("button").forEach((b) => {
                b.addEventListener("click", () => executeCollapse(pc.closingMoveIdx, Number(b.dataset.colSq)));
            });
        } else {
            colBanner.hidden = true;
        }

        // Grid cells
        const gridEl = $("ttt-grid");
        gridEl.innerHTML = "";
        for (let i = 0; i < 9; i++) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "ttt-cell";
            btn.dataset.idx = i;

            const idxTag = document.createElement("span");
            idxTag.className = "cell-idx";
            idxTag.textContent = i + 1;
            btn.appendChild(idxTag);

            if (!isQ) {
                const m = state.cBoard[i];
                if (m) {
                    btn.classList.add("locked");
                    const span = document.createElement("span");
                    span.className = `classic-mark mark-${m}`;
                    span.textContent = m;
                    btn.appendChild(span);
                }
                btn.addEventListener("click", () => playClassical(i));
            } else {
                const col = state.collapsed[i];
                if (col) {
                    btn.classList.add("locked");
                    const span = document.createElement("span");
                    span.className = `classic-mark mark-${col.player}`;
                    span.innerHTML = `${col.player}<sub>${col.moveNum}</sub>`;
                    btn.appendChild(span);
                } else {
                    const spookies = state.moves.filter((m) => m.resolved === null && (m.sq[0] === i || m.sq[1] === i));
                    if (spookies.length) {
                        const list = document.createElement("div");
                        list.className = "spooky-list";
                        spookies.forEach((m) => {
                            const chip = document.createElement("span");
                            chip.className = `spooky-chip mark-${m.player}`;
                            chip.innerHTML = `${m.player}<sub>${m.moveNum}</sub>`;
                            list.appendChild(chip);
                        });
                        btn.appendChild(list);
                    }
                    if (state.pickA === i) btn.classList.add("selected-a");
                    if (state.pendingCollapse) {
                        if (state.pendingCollapse.cycleSquares.has(i)) btn.classList.add("cycle-cell");
                        if (state.pendingCollapse.options.includes(i) && state.collapseLaw === "goff") {
                            btn.classList.add("cycle-choice");
                        }
                    }
                }
                btn.addEventListener("click", () => playQuantumSquare(i));
            }
            gridEl.appendChild(btn);
        }

        // Entanglement edges SVG
        const arcsEl = $("ttt-arcs");
        arcsEl.innerHTML = "";
        if (isQ) {
            state.moves.forEach((m, idx) => {
                if (m.resolved !== null || m.sq[0] === m.sq[1]) return;
                const p1 = coords(m.sq[0]);
                const p2 = coords(m.sq[1]);
                const mx = (p1.x + p2.x) / 2;
                const my = (p1.y + p2.y) / 2;
                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                const len = Math.hypot(dx, dy) || 1;
                const bend = ((idx % 2 === 0 ? 1 : -1) * (18 + (idx % 3) * 10));
                const cx = mx - (dy / len) * bend;
                const cy = my + (dx / len) * bend;
                const isCyc = state.pendingCollapse && state.pendingCollapse.cycleMoves.has(idx);

                const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                path.setAttribute("d", `M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`);
                path.setAttribute("fill", "none");
                path.setAttribute("stroke", isCyc ? "#ffd166" : m.player === "X" ? "rgba(42, 232, 255, 0.55)" : "rgba(255, 71, 111, 0.55)");
                path.setAttribute("stroke-width", isCyc ? "3.2" : "1.8");
                path.setAttribute("stroke-dasharray", isCyc ? "none" : "5 4");
                arcsEl.appendChild(path);
            });
        }

        // Winning strike SVG
        const strikeEl = $("ttt-strike");
        strikeEl.innerHTML = "";
        state.winLines.forEach((w) => {
            if (!w.line) return;
            const a = coords(w.line[0]);
            const c = coords(w.line[2]);
            const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
            line.setAttribute("x1", a.x);
            line.setAttribute("y1", a.y);
            line.setAttribute("x2", c.x);
            line.setAttribute("y2", c.y);
            line.setAttribute("stroke", isQ ? (w.player === "X" ? "#2ae8ff" : "#ff476f") : w.player === "X" ? "#14202b" : "#d63a22");
            line.setAttribute("stroke-width", "6");
            line.setAttribute("stroke-linecap", "round");
            strikeEl.appendChild(line);
        });
    }

    /* ---------- Init & Events ---------- */

    $("opp-sel").addEventListener("change", (e) => {
        state.opponent = e.target.value;
        resetBoard(true);
    });
    $("collapse-sel").addEventListener("change", (e) => {
        state.collapseLaw = e.target.value;
    });
    $("new-btn").addEventListener("click", () => resetBoard(true));
    $("swap-first-btn").addEventListener("click", () => resetBoard(false));

    const isEmbed = new URLSearchParams(location.search).has("embed");

    QGameFX.init({
        stageSelector: "#ttt-stage",
        title: "Quantum Tic-Tac-Toe",
        citation: "Allan Goff (2006) & M. Nagy / N. Nagy (2012) · Cited in Cantwell arXiv:1906.05836 §2.1",
        initialRealm: "classical",
        embedRealm: "quantum",
        classicalTitle: "Standard 3×3 Tic-Tac-Toe",
        classicalRules: [
            "Players alternate placing single deterministic marks X and O onto empty squares.",
            "Every move immediately occupies a basis square with probability 1.",
            "First player to complete a row, column, or diagonal wins the round.",
        ],
        quantumTitle: "Goff / Nagy Quantum Tic-Tac-Toe",
        quantumRules: [
            "Each turn k, place a spooky subscripted mark (X_k or O_k) split across two non-collapsed squares — creating an entanglement edge.",
            "Closing an entanglement cycle triggers immediate measurement collapse across all connected squares.",
            "Under Goff (2006), the player who did NOT close the cycle chooses which branch collapses; under Nagy (2012), Born probabilities decide stochastically.",
            "If collapse produces simultaneous 3-in-a-row lines for both sides, lowest max-subscript scores 1.0 pt and the opponent scores 0.5 pt.",
        ],
        fxNote: "Cantwell §2.1 notes Goff's Tic-Tac-Toe clearly demonstrates superposition & entanglement, while deterministic collapse highlights why genuine probabilistic measurement & interference are added in Quantum Chess.",
        onFlip: (nextRealm) => {
            state.realm = nextRealm;
            resetBoard(true);
        },
    });

    state.realm = QGameFX.realm;

    if (isEmbed) {
        if (state.realm === "classical") {
            state.cBoard = ["X", null, "O", null, "X", null, "O", null, null];
            state.turn = 5;
            state.player = "X";
        } else {
            state.realm = "quantum";
        state.turn = 6;
        state.player = "O";
        state.moves = [
            { moveNum: 1, player: "X", sq: [4, 0], resolved: null },
            { moveNum: 2, player: "O", sq: [4, 2], resolved: null },
            { moveNum: 3, player: "X", sq: [2, 6], resolved: null },
            { moveNum: 4, player: "O", sq: [6, 8], resolved: null },
            { moveNum: 5, player: "X", sq: [1, 7], resolved: null },
        ];
        }
    }

    render();
})();
