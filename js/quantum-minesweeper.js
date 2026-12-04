/*
  Minesweeper <-> Quantum Minesweeper (Gordon & Gordon 2010, arXiv:1906.05836 §2.2)
  - Classical: single fixed 9x9 bitboard with flood-fill & chording
  - Quantum: superposition |Ψ⟩ = ∑ |B_k⟩ over K correlated mine configurations,
    with Classical Probe (Born collapse), Elitzur-Vaidman Interaction-Free Test (EV),
    and Entanglement Correlation Probe (Bell parity).
*/

(function () {
    const N = 9;
    const TOTAL = N * N;
    const MINES = 10;
    const $ = (id) => document.getElementById(id);

    const state = {
        realm: "classical",
        tool: "reveal",
        branchCount: 4,
        over: false,
        won: false,
        // Classical board
        cMines: new Set(),
        cOpen: new Set(),
        cFlags: new Set(),
        cCounts: Array(TOTAL).fill(0),
        cInitialized: false,
        boomCell: -1,
        // Quantum superposition ensemble
        qBoards: [], // Array<{ id, mines: Set<number>, alive: boolean }>
        qOpen: new Map(), // cellIdx -> { text, mineProb }
        qFlags: new Set(),
        qEVMarks: new Map(), // cellIdx -> { status: 'ev-mine'|'ev-safe'|'ev-super', prob: number }
        qBonds: [], // { a, b, type: 'ANTI'|'SYNC'|'INDEP' }
        entPickA: null,
        qInitialized: false,
    };

    function neighbors(idx) {
        const r = Math.floor(idx / N);
        const c = idx % N;
        const out = [];
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < N && nc >= 0 && nc < N) out.push(nr * N + nc);
            }
        }
        return out;
    }

    function countNeighbors(minesSet, idx) {
        return neighbors(idx).reduce((acc, nb) => acc + (minesSet.has(nb) ? 1 : 0), 0);
    }

    /* ---------- Classical Generator & Play ---------- */

    function initClassical(safeIdx) {
        const forbidden = new Set([safeIdx, ...neighbors(safeIdx)]);
        const pool = [];
        for (let i = 0; i < TOTAL; i++) if (!forbidden.has(i)) pool.push(i);
        state.cMines.clear();
        while (state.cMines.size < MINES && pool.length) {
            const k = Math.floor(Math.random() * pool.length);
            state.cMines.add(pool.splice(k, 1)[0]);
        }
        for (let i = 0; i < TOTAL; i++) state.cCounts[i] = countNeighbors(state.cMines, i);
        state.cInitialized = true;
    }

    function revealClassical(idx) {
        if (state.over || state.cFlags.has(idx)) return;
        if (!state.cInitialized) initClassical(idx);

        // Regular Minesweeper chording on already-opened numbered square
        if (state.cOpen.has(idx) && state.cCounts[idx] > 0) {
            const nbs = neighbors(idx);
            const flagged = nbs.filter((n) => state.cFlags.has(n)).length;
            if (flagged === state.cCounts[idx]) {
                for (const nb of nbs) {
                    if (!state.cOpen.has(nb) && !state.cFlags.has(nb)) {
                        revealClassical(nb);
                        if (state.over) return;
                    }
                }
            }
            return;
        }

        if (state.cMines.has(idx)) {
            state.over = true;
            state.won = false;
            state.boomCell = idx;
            for (const m of state.cMines) state.cOpen.add(m);
            QGameFX.sfx("collapse");
            render();
            return;
        }

        const q = [idx];
        while (q.length) {
            const cur = q.shift();
            if (state.cOpen.has(cur) || state.cFlags.has(cur)) continue;
            state.cOpen.add(cur);
            if (state.cCounts[cur] === 0) {
                for (const nb of neighbors(cur)) {
                    if (!state.cOpen.has(nb) && !state.cMines.has(nb)) q.push(nb);
                }
            }
        }
        QGameFX.sfx("move");

        if (state.cOpen.size >= TOTAL - MINES) {
            state.over = true;
            state.won = true;
            QGameFX.sfx("win");
        }
        render();
    }

    /* ---------- Quantum Ensemble Generator & Measurement ---------- */

    function initQuantum(safeIdx = -1) {
        const forbidden = safeIdx >= 0 ? new Set([safeIdx, ...neighbors(safeIdx)]) : new Set([40]);
        const pool = [];
        for (let i = 0; i < TOTAL; i++) if (!forbidden.has(i)) pool.push(i);

        // Shared core mines (4 mines common across worlds) + shifted correlated pairs creating true superposition
        const shuffled = [...pool].sort(() => Math.random() - 0.5);
        const core = shuffled.slice(0, 4);
        const flex = shuffled.slice(4, 24);

        state.qBoards = [];
        for (let b = 0; b < state.branchCount; b++) {
            const mines = new Set(core);
            // Place 6 additional mines correlated systematically per branch b
            for (let s = 0; s < 6; s++) {
                const candidateA = flex[(s * 2) % flex.length];
                const candidateB = flex[(s * 2 + 1) % flex.length];
                // Alternate parity bits by branch index so squares are genuinely entangled!
                const pick = ((b >> (s % 3)) & 1) === 0 ? candidateA : candidateB;
                mines.add(pick);
            }
            // Top up to MINES if needed
            let fi = 0;
            while (mines.size < MINES && fi < pool.length) {
                if (!mines.has(pool[fi])) mines.add(pool[fi]);
                fi++;
            }
            state.qBoards.push({ id: b + 1, mines, alive: true });
        }
        state.qInitialized = true;
    }

    function aliveBoards() {
        return state.qBoards.filter((b) => b.alive);
    }

    function mineProbAt(idx) {
        const alive = aliveBoards();
        if (!alive.length) return 0;
        const hits = alive.filter((b) => b.mines.has(idx)).length;
        return hits / alive.length;
    }

    function measureClassicalProbe(idx) {
        if (state.over || state.qFlags.has(idx)) return;
        if (!state.qInitialized) initQuantum(idx);

        const alive = aliveBoards();
        // Born-sample one outcome from surviving superposition at square idx!
        const pickedBranch = alive[Math.floor(Math.random() * alive.length)];
        const isMine = pickedBranch.mines.has(idx);

        if (isMine) {
            // Collapse wavepacket onto branches holding a mine at idx -> DETONATION
            state.qBoards.forEach((b) => {
                if (!b.mines.has(idx)) b.alive = false;
            });
            state.over = true;
            state.won = false;
            state.boomCell = idx;
            QGameFX.sfx("collapse");
            render();
            return;
        }

        // Safe measurement: collapse out any branch containing a mine at idx!
        state.qBoards.forEach((b) => {
            if (b.mines.has(idx)) b.alive = false;
        });

        const rem = aliveBoards();
        const counts = new Set(rem.map((b) => countNeighbors(b.mines, idx)));
        const sorted = [...counts].sort((a, b) => a - b);
        const txt = sorted.length === 1 ? String(sorted[0]) : `${sorted[0]}|${sorted[sorted.length - 1]}`;
        state.qOpen.set(idx, { text: txt, exact: sorted.length === 1, num: sorted[0] });
        state.qEVMarks.delete(idx);

        // If exact 0 across all surviving branches, cascade safely on unambiguous zeros
        if (sorted.length === 1 && sorted[0] === 0) {
            for (const nb of neighbors(idx)) {
                if (!state.qOpen.has(nb) && mineProbAt(nb) === 0) {
                    const nbC = new Set(rem.map((b) => countNeighbors(b.mines, nb)));
                    const nbS = [...nbC].sort((a, b) => a - b);
                    state.qOpen.set(nb, { text: nbS.length === 1 ? String(nbS[0]) : `${nbS[0]}|${nbS[nbS.length - 1]}`, exact: nbS.length === 1, num: nbS[0] });
                }
            }
        }
        QGameFX.sfx("move");
        checkQuantumWin();
        render();
    }

    function measureEVProbe(idx) {
        if (state.over || state.qOpen.has(idx)) return;
        if (!state.qInitialized) initQuantum(idx);

        const p = mineProbAt(idx);
        if (p === 0) {
            // Null result: zero mine amplitude across all surviving branches -> safely reveal!
            state.qEVMarks.set(idx, { status: "ev-safe", prob: 0 });
            const rem = aliveBoards();
            const counts = [...new Set(rem.map((b) => countNeighbors(b.mines, idx)))].sort((a, b) => a - b);
            state.qOpen.set(idx, { text: counts.length === 1 ? String(counts[0]) : `${counts[0]}|${counts[counts.length - 1]}`, exact: counts.length === 1, num: counts[0] });
            QGameFX.sfx("move");
        } else {
            // Elitzur-Vaidman Dark Detector detects presence of mine WITHOUT triggering detonation!
            // Collapses superposition onto branches where square idx contains a mine if P < 1, or confirms 100% EV flag
            if (p < 1) {
                state.qBoards.forEach((b) => {
                    if (!b.mines.has(idx)) b.alive = false;
                });
            }
            state.qEVMarks.set(idx, { status: "ev-mine", prob: mineProbAt(idx) });
            state.qFlags.add(idx);
            QGameFX.sfx("split");
        }
        refreshOpenRanges();
        checkQuantumWin();
        render();
    }

    function measureEntangleProbe(idx) {
        if (state.over || state.qOpen.has(idx)) return;
        if (!state.qInitialized) initQuantum(idx);

        if (state.entPickA === null) {
            state.entPickA = idx;
            QGameFX.sfx("move");
            render();
            return;
        }
        if (state.entPickA === idx) {
            state.entPickA = null;
            render();
            return;
        }
        const a = state.entPickA;
        const b = idx;
        state.entPickA = null;

        const alive = aliveBoards();
        let allSame = true;
        let allDiff = true;
        for (const br of alive) {
            const hasA = br.mines.has(a);
            const hasB = br.mines.has(b);
            if (hasA !== hasB) allSame = false;
            if (hasA === hasB) allDiff = false;
        }
        const type = allDiff ? "ANTI" : allSame ? "SYNC" : "INDEP";
        state.qBonds = state.qBonds.filter((x) => !((x.a === a && x.b === b) || (x.a === b && x.b === a)));
        state.qBonds.push({ a, b, type });
        QGameFX.sfx("split");
        render();
    }

    function refreshOpenRanges() {
        const rem = aliveBoards();
        for (const [cell, info] of state.qOpen.entries()) {
            const counts = [...new Set(rem.map((b) => countNeighbors(b.mines, cell)))].sort((a, b) => a - b);
            info.text = counts.length === 1 ? String(counts[0]) : `${counts[0]}|${counts[counts.length - 1]}`;
            info.exact = counts.length === 1;
            info.num = counts[0];
        }
    }

    function checkQuantumWin() {
        if (state.over) return;
        const alive = aliveBoards();
        if (!alive.length) return;
        // Win if every mine in ALL surviving branches is flagged OR only certain-mine cells remain unopened
        let allCertainSafeOpened = true;
        for (let i = 0; i < TOTAL; i++) {
            const p = mineProbAt(i);
            if (p === 0 && !state.qOpen.has(i)) allCertainSafeOpened = false;
        }
        const refMines = alive[0].mines;
        const allSame = alive.every((b) => refMines.size === b.mines.size && [...refMines].every((m) => b.mines.has(m)));
        const flagsMatch = state.qFlags.size === refMines.size && [...refMines].every((m) => state.qFlags.has(m));
        if ((allSame && flagsMatch) || (alive.length === 1 && allCertainSafeOpened)) {
            state.over = true;
            state.won = true;
            QGameFX.sfx("win");
        }
    }

    function resetField() {
        state.over = false;
        state.won = false;
        state.boomCell = -1;
        state.cMines.clear();
        state.cOpen.clear();
        state.cFlags.clear();
        state.cInitialized = false;
        state.qBoards = [];
        state.qOpen.clear();
        state.qFlags.clear();
        state.qEVMarks.clear();
        state.qBonds = [];
        state.entPickA = null;
        state.qInitialized = false;
        if (state.realm === "classical" && (state.tool === "ev" || state.tool === "entangle")) {
            setTool("reveal");
        }
        render();
    }

    function setTool(t) {
        state.tool = t;
        state.entPickA = null;
        document.querySelectorAll("#tool-grid button").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
        render();
    }

    /* ---------- Rendering ---------- */

    function render() {
        const isQ = state.realm === "quantum";
        const h2 = document.querySelector(".info h2");
        if (h2) h2.textContent = isQ ? "Quantum Minesweeper" : "Minesweeper";
        document.title = isQ ? "Quantum Minesweeper — arXiv:1906.05836 §2.2" : "Minesweeper — Standard 9×9";
        const revealBtn = document.querySelector('#tool-grid button[data-tool="reveal"]');
        if (revealBtn) revealBtn.textContent = isQ ? "Reveal / Measure" : "Dig Square";
        const hintBtn = $("hint-ms-btn");
        if (hintBtn) hintBtn.textContent = isQ ? "EV Probe Hint" : "Safe Hint";
        $("ensemble-wrap").hidden = !isQ;
        $("ensemble-bar").hidden = !isQ;
        document.querySelectorAll(".q-only-tool").forEach((b) => (b.hidden = !isQ));

        $("ms-blurb").innerHTML = isQ
            ? "Quantum Minesweeper (Gordon &amp; Gordon 2010): the board begins in an equal superposition <strong>|Ψ⟩ = ∑ |B_k⟩</strong>. Use EV interaction-free probes and Bell parity links to avoid detonation."
            : "Classical 9×9 minefield. Flip to <strong>Quantum Regime</strong> to probe a coherent superposition of mine configurations.";

        $("ms-eq").textContent = isQ
            ? "|Ψ⟩ = ∑ α_k |B_k⟩  ·  EV Bomb Test avoids blast  ·  Bell ⊕ ∈ {0, 1}"
            : "Classical: single fixed bitmask B  ·  c_i = ∑_{j ∈ N(i)} m_j";

        const alive = isQ ? aliveBoards() : [];
        $("ms-badge").textContent = isQ
            ? `QUANTUM |Ψ⟩ · ${alive.length || state.branchCount} BRANCHES`
            : `STANDARD 9×9 · ${MINES} MINES`;

        const flagCount = isQ ? state.qFlags.size : state.cFlags.size;
        if (isQ) {
            $("ms-telemetry").innerHTML = `
              <strong>Mines:</strong> ${MINES} · <strong>Flags:</strong> ${flagCount}<br />
              <strong>Surviving Worlds:</strong> ${alive.length || state.branchCount} / ${state.branchCount}
            `;
        } else {
            const safeLeft = Math.max(0, TOTAL - MINES - state.cOpen.size);
            $("ms-telemetry").innerHTML = `
              <strong>Mines Left:</strong> ${Math.max(0, MINES - flagCount)} · <strong>Flags:</strong> ${flagCount}<br />
              <strong>Safe Remaining:</strong> ${safeLeft} / ${TOTAL - MINES}
            `;
        }

        let status = isQ ? `Tool: ${state.tool.toUpperCase()}` : "Dig safe cells · Right-click to flag · Click number to chord";
        if (state.over) {
            status = state.won ? "Field cleared safely — Victory!" : (isQ ? "Wavefunction collapsed onto a MINE!" : "BOOM! Stepped on a mine.");
        } else if (isQ && state.tool === "entangle") {
            status = state.entPickA === null ? "Pick Cell A for Bell Parity CNOT" : "Pick Cell B to measure correlation";
        }
        $("ms-status").textContent = status;
        $("ms-meta").textContent = status;

        // Render ensemble branch strip in Quantum mode
        if (isQ) {
            const chips = $("ens-chips");
            if (!state.qInitialized) {
                chips.innerHTML = Array.from({ length: state.branchCount }, (_, i) => `<span class="ens-chip">|B_${i + 1}⟩ ${(100 / state.branchCount).toFixed(0)}%</span>`).join("");
            } else {
                const denom = alive.length || 1;
                chips.innerHTML = state.qBoards
                    .map((b) => `<span class="ens-chip ${b.alive ? "" : "dead"}">|B_${b.id}⟩ ${b.alive ? (100 / denom).toFixed(0) + "%" : "0%"}</span>`)
                    .join("");
            }
        }

        // Render grid
        const gridEl = $("ms-grid");
        gridEl.innerHTML = "";
        for (let i = 0; i < TOTAL; i++) {
            const cell = document.createElement("button");
            cell.type = "button";
            cell.className = "ms-cell";
            cell.dataset.idx = i;

            if (!isQ) {
                const isOpen = state.cOpen.has(i);
                const isFlag = state.cFlags.has(i);
                if (isOpen) {
                    cell.classList.add("open");
                    if (state.cMines.has(i)) {
                        cell.classList.add("mine-boom");
                        cell.textContent = "✸";
                    } else if (state.cCounts[i] > 0) {
                        cell.classList.add("num-" + Math.min(4, state.cCounts[i]));
                        cell.textContent = String(state.cCounts[i]);
                    }
                } else if (isFlag) {
                    cell.classList.add("flagged");
                    cell.textContent = "⚑";
                }
            } else {
                const openInfo = state.qOpen.get(i);
                const evInfo = state.qEVMarks.get(i);
                const isFlag = state.qFlags.has(i);

                if (state.boomCell === i) {
                    cell.classList.add("mine-boom");
                    cell.textContent = "✸";
                } else if (openInfo) {
                    cell.classList.add("open");
                    cell.classList.add("num-" + Math.min(4, Math.max(1, openInfo.num)));
                    cell.textContent = openInfo.text;
                } else if (evInfo && evInfo.status === "ev-mine") {
                    cell.classList.add("ev-mine");
                    cell.innerHTML = `<span>EV</span><span class="ms-sub">${Math.round(evInfo.prob * 100)}%</span>`;
                } else if (isFlag) {
                    cell.classList.add("flagged");
                    cell.textContent = "⚑";
                } else if (state.qInitialized) {
                    const p = mineProbAt(i);
                    if (p > 0 && p < 1) {
                        const bar = document.createElement("span");
                        bar.className = "ms-prob-bar";
                        bar.style.width = `${Math.round(p * 100)}%`;
                        cell.appendChild(bar);
                    }
                }
                if (state.entPickA === i) cell.classList.add("ent-pick");
            }

            cell.addEventListener("click", () => {
                if (!isQ) {
                    if (state.tool === "flag") {
                        if (!state.cOpen.has(i) && !state.over) {
                            state.cFlags.has(i) ? state.cFlags.delete(i) : state.cFlags.add(i);
                            render();
                        }
                    } else {
                        revealClassical(i);
                    }
                } else {
                    if (state.tool === "flag") {
                        if (!state.qOpen.has(i) && !state.over) {
                            state.qFlags.has(i) ? state.qFlags.delete(i) : state.qFlags.add(i);
                            checkQuantumWin();
                            render();
                        }
                    } else if (state.tool === "ev") {
                        measureEVProbe(i);
                    } else if (state.tool === "entangle") {
                        measureEntangleProbe(i);
                    } else {
                        measureClassicalProbe(i);
                    }
                }
            });

            cell.addEventListener("contextmenu", (e) => {
                e.preventDefault();
                if (state.over) return;
                if (!isQ && !state.cOpen.has(i)) {
                    state.cFlags.has(i) ? state.cFlags.delete(i) : state.cFlags.add(i);
                    render();
                } else if (isQ && !state.qOpen.has(i)) {
                    state.qFlags.has(i) ? state.qFlags.delete(i) : state.qFlags.add(i);
                    checkQuantumWin();
                    render();
                }
            });

            gridEl.appendChild(cell);
        }

        // Render SVG Bell parity bonds
        const svg = $("ms-bonds");
        svg.innerHTML = "";
        if (isQ) {
            const center = (idx) => ({
                x: (idx % N) * 40 + 20,
                y: Math.floor(idx / N) * 40 + 20,
            });
            state.qBonds.forEach((b) => {
                const p1 = center(b.a);
                const p2 = center(b.b);
                const col = b.type === "ANTI" ? "#a774ff" : b.type === "SYNC" ? "#3ef2a7" : "rgba(255,255,255,0.4)";
                const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
                line.setAttribute("x1", p1.x);
                line.setAttribute("y1", p1.y);
                line.setAttribute("x2", p2.x);
                line.setAttribute("y2", p2.y);
                line.setAttribute("stroke", col);
                line.setAttribute("stroke-width", "2.6");
                line.setAttribute("stroke-dasharray", "4 3");
                svg.appendChild(line);

                const txt = document.createElementNS("http://www.w3.org/2000/svg", "text");
                txt.setAttribute("x", (p1.x + p2.x) / 2);
                txt.setAttribute("y", (p1.y + p2.y) / 2 - 4);
                txt.setAttribute("fill", col);
                txt.setAttribute("font-size", "9");
                txt.setAttribute("font-weight", "bold");
                txt.setAttribute("text-anchor", "middle");
                txt.textContent = b.type === "ANTI" ? "⊕=1" : b.type === "SYNC" ? "⊕=0" : "sep";
                svg.appendChild(txt);
            });
        }
    }

    document.querySelectorAll("#tool-grid button").forEach((b) => {
        b.addEventListener("click", () => setTool(b.dataset.tool));
    });
    $("branches-sel").addEventListener("change", (e) => {
        state.branchCount = Number(e.target.value);
        resetField();
    });
    $("new-ms-btn").addEventListener("click", resetField);
    $("hint-ms-btn").addEventListener("click", () => {
        if (state.realm === "classical") {
            if (!state.cInitialized) initClassical(40);
            for (let i = 0; i < TOTAL; i++) {
                if (!state.cMines.has(i) && !state.cOpen.has(i)) {
                    revealClassical(i);
                    return;
                }
            }
        } else {
            if (!state.qInitialized) initQuantum(40);
            for (let i = 0; i < TOTAL; i++) {
                if (!state.qOpen.has(i) && !state.qFlags.has(i) && mineProbAt(i) > 0) {
                    measureEVProbe(i);
                    return;
                }
            }
        }
    });

    const isEmbed = new URLSearchParams(location.search).has("embed");

    QGameFX.init({
        stageSelector: "#ms-stage",
        title: "Quantum Minesweeper",
        citation: "Michal Gordon & Goren Gordon (2010) · Cited in Cantwell arXiv:1906.05836 §2.2",
        initialRealm: "classical",
        embedRealm: "quantum",
        classicalTitle: "Standard 9×9 Minesweeper",
        classicalRules: [
            "Mines occupy a single deterministic bitboard configuration across 81 squares.",
            "Digging a safe cell reveals exact neighbor mine count (or cascades on 0).",
            "Flag all 10 hidden mines or open all 71 safe cells to win.",
        ],
        quantumTitle: "Gordon & Gordon Quantum Minesweeper",
        quantumRules: [
            "The board starts in a coherent superposition |Ψ⟩ = ∑ |B_k⟩ of K correlated minefields.",
            "Reveal Probe performs a Born-sampled projective measurement: safe digs eliminate inconsistent worlds & show neighbor ranges (e.g. 1|2); mine hits detonate.",
            "EV Interaction-Free Probe (Elitzur–Vaidman) detects a superposed mine safely WITHOUT exploding, pruning non-mine branches!",
            "Entangle Link (A,B) measures Bell parity between two squares (⊕=1 anti-correlated vs ⊕=0 synchronized).",
        ],
        fxNote: "Cantwell §2.2 shows how Quantum Minesweeper teaches measurement & entanglement via multiple superposed boards while lacking player-generated interference.",
        onFlip: (nextRealm) => {
            state.realm = nextRealm;
            resetField();
        },
    });

    state.realm = QGameFX.realm;

    if (isEmbed) {
        if (state.realm === "classical") {
            initClassical(40);
            revealClassical(40);
            for (const m of state.cMines) {
                if (state.cFlags.size < 3) state.cFlags.add(m);
            }
        } else {
            state.realm = "quantum";
            initQuantum(40);
        [40, 31, 41, 30, 32, 49].forEach((i) => measureClassicalProbe(i));
        // Add an EV dark-detector hit & Bell link for the poster thumbnail
        const mineCell = [0,1,2,3,4,5,6,7,8,9,10,11,12].find((i) => mineProbAt(i) > 0 && mineProbAt(i) < 1) || 12;
        state.entPickA = 14;
        measureEntangleProbe(24);
        if (!state.qOpen.has(mineCell)) {
            state.qEVMarks.set(mineCell, { status: "ev-mine", prob: 0.5 });
            state.qFlags.add(mineCell);
        }
        }
    }

    render();
})();
