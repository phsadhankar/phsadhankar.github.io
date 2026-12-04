/*
  Go <-> Ranchin Quantum Go (André Ranchin 2016, arXiv:1603.04751v2; cited in arXiv:1906.05836 §2 [26])
  - Classical 9x9 Go: full liberty checks, group capture, Ko guard, area scoring + 5.5 komi.
  - Quantum Go: players place pairs of entangled stones (p1, p2). Any orthogonal contact
    (or diagonal too in Weak variant) triggers the 3-step collapse queue:
      Step 1: Active player's adjacent pairs collapse
      Step 2: Opponent's adjacent pairs collapse
      Step 3: Newly placed pair collapses (must keep stone adjacent to Step 1/2 collapsed stones if any)
    Then standard Go captures apply across all collapsed stones!
*/

(function () {
    const N = 9;
    const TOTAL = N * N;
    const $ = (id) => document.getElementById(id);

    const state = {
        realm: "classical",
        opp: "ai",
        variant: "std", // 'std' ortho contact | 'weak' ortho+diag contact
        turn: "B", // 'B' | 'W'
        over: false,
        passes: 0,
        lastMove: -1,
        captures: { B: 0, W: 0 },
        board: Array(TOTAL).fill(null), // null | 'B' | 'W' (collapsed solid stones)
        koHash: "",
        prevHash: "",
        // Quantum state
        pairs: [], // { id, player: 'B'|'W', a: idx, b: idx }
        nextPairId: 1,
        pickA: null,
        collapseQueue: [], // Array<{ pairId, chooser, mustKeep: number | null, triggerLabel: string }>
        lastCollapsedIndices: new Set(),
        msg: "Black to play",
    };

    const rc = (i) => ({ r: Math.floor(i / N), c: i % N });
    const idx = (r, c) => r * N + c;

    function orthoNeighbors(i) {
        const { r, c } = rc(i);
        const out = [];
        if (r > 0) out.push(idx(r - 1, c));
        if (r < N - 1) out.push(idx(r + 1, c));
        if (c > 0) out.push(idx(r, c - 1));
        if (c < N - 1) out.push(idx(r, c + 1));
        return out;
    }

    function diagNeighbors(i) {
        const { r, c } = rc(i);
        const out = [];
        for (const dr of [-1, 1]) for (const dc of [-1, 1]) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < N && nc >= 0 && nc < N) out.push(idx(nr, nc));
        }
        return out;
    }

    function contactNeighbors(i) {
        return state.variant === "weak" ? [...orthoNeighbors(i), ...diagNeighbors(i)] : orthoNeighbors(i);
    }

    function occupiedByPair(i) {
        return state.pairs.find((p) => p.a === i || p.b === i);
    }

    function isEmpty(i) {
        return state.board[i] === null && !occupiedByPair(i);
    }

    function getGroup(b, start) {
        const color = b[start];
        if (!color) return { stones: [], libs: new Set() };
        const seen = new Set([start]);
        const stack = [start];
        const libs = new Set();
        while (stack.length) {
            const cur = stack.pop();
            for (const nb of orthoNeighbors(cur)) {
                if (b[nb] === null && !occupiedByPair(nb)) libs.add(nb);
                else if (b[nb] === color && !seen.has(nb)) {
                    seen.add(nb);
                    stack.push(nb);
                }
            }
        }
        return { stones: [...seen], libs };
    }

    function applyCaptures(colorMoved) {
        const opp = colorMoved === "B" ? "W" : "B";
        let captured = 0;
        for (let i = 0; i < TOTAL; i++) {
            if (state.board[i] === opp) {
                const grp = getGroup(state.board, i);
                if (grp.libs.size === 0) {
                    grp.stones.forEach((s) => (state.board[s] = null));
                    captured += grp.stones.length;
                }
            }
        }
        if (captured > 0) state.captures[colorMoved] += captured;

        // Also check self-capture (if any collapsed stone created 0-lib group)
        for (let i = 0; i < TOTAL; i++) {
            if (state.board[i] === colorMoved) {
                const grp = getGroup(state.board, i);
                if (grp.libs.size === 0) {
                    grp.stones.forEach((s) => (state.board[s] = null));
                    state.captures[opp] += grp.stones.length;
                }
            }
        }
        return captured;
    }

    function resetBoard() {
        state.board = Array(TOTAL).fill(null);
        state.pairs = [];
        state.nextPairId = 1;
        state.pickA = null;
        state.collapseQueue = [];
        state.lastCollapsedIndices = new Set();
        state.turn = "B";
        state.over = false;
        state.passes = 0;
        state.lastMove = -1;
        state.captures = { B: 0, W: 0 };
        state.koHash = "";
        state.prevHash = "";
        state.msg = state.realm === "quantum" ? "Black places 2 entangled stones" : "Black plays first on any point";
        render();
    }

    /* ---------- Classical Move ---------- */

    function isLegalClassical(b, i, player) {
        if (b[i] !== null) return false;
        const copy = [...b];
        copy[i] = player;
        const opp = player === "B" ? "W" : "B";
        let kills = false;
        for (const nb of orthoNeighbors(i)) {
            if (copy[nb] === opp && getGroup(copy, nb).libs.size === 0) kills = true;
        }
        if (!kills && getGroup(copy, i).libs.size === 0) return false; // suicide illegal
        if (kills) {
            for (const nb of orthoNeighbors(i)) {
                if (copy[nb] === opp) {
                    const g = getGroup(copy, nb);
                    if (g.libs.size === 0) g.stones.forEach((s) => (copy[s] = null));
                }
            }
        }
        const hash = copy.map((x) => x || ".").join("");
        if (hash === state.koHash) return false;
        return true;
    }

    function playClassical(i) {
        if (state.over || !isLegalClassical(state.board, i, state.turn)) return;
        const currentHash = state.board.map((x) => x || ".").join("");
        state.board[i] = state.turn;
        applyCaptures(state.turn);
        state.koHash = currentHash;
        state.lastMove = i;
        state.passes = 0;
        QGameFX.sfx("move");
        advanceTurn();
    }

    /* ---------- Quantum Move & 3-Step Collapse ---------- */

    function playQuantumPoint(i) {
        if (state.over) return;

        // If resolving a collapse prompt manually
        if (state.collapseQueue.length) {
            const top = state.collapseQueue[0];
            const pair = state.pairs.find((p) => p.id === top.pairId);
            if (!pair) { state.collapseQueue.shift(); render(); return; }
            if (i === pair.a || i === pair.b) {
                if (top.mustKeep !== null && i !== top.mustKeep) return;
                resolveOneCollapse(i);
            }
            return;
        }

        if (!isEmpty(i)) return;

        if (state.pickA === null) {
            state.pickA = i;
            QGameFX.sfx("move");
            render();
            return;
        }
        if (state.pickA === i) {
            state.pickA = null;
            render();
            return;
        }

        const pA = state.pickA;
        const pB = i;
        state.pickA = null;
        state.passes = 0;
        const newPair = { id: state.nextPairId++, player: state.turn, a: pA, b: pB };
        state.pairs.push(newPair);
        QGameFX.sfx("split");

        // Determine if EITHER new stone contacts an already-existing stone (collapsed OR entangled)!
        const touchA = contactNeighbors(pA).filter((nb) => nb !== pB && !isEmpty(nb));
        const touchB = contactNeighbors(pB).filter((nb) => nb !== pA && !isEmpty(nb));
        const contactPts = new Set([...touchA, ...touchB]);

        if (contactPts.size === 0) {
            state.msg = `${state.turn === "B" ? "Black" : "White"} entangled pair floated freely (no contact)`;
            advanceTurn();
            return;
        }

        // Build Ranchin 3-Step Collapse Queue!
        const active = state.turn;
        const opp = active === "B" ? "W" : "B";
        const q = [];

        // Check existing entangled pairs touching either new stone
        const touchesNew = (pair) =>
            contactNeighbors(pair.a).some((nb) => nb === pA || nb === pB) ||
            contactNeighbors(pair.b).some((nb) => nb === pA || nb === pB);

        // Step 1: Active player's existing adjacent pairs
        state.pairs.forEach((pr) => {
            if (pr.id !== newPair.id && pr.player === active && touchesNew(pr)) {
                q.push({ pairId: pr.id, chooser: active, step: 1, mustKeep: null, triggerLabel: `Step 1 · ${active} collapses existing adjacent pair` });
            }
        });
        // Step 2: Opponent's existing adjacent pairs
        state.pairs.forEach((pr) => {
            if (pr.id !== newPair.id && pr.player === opp && touchesNew(pr)) {
                q.push({ pairId: pr.id, chooser: opp, step: 2, mustKeep: null, triggerLabel: `Step 2 · ${opp} collapses adjacent pair` });
            }
        });
        // Step 3: Newly placed pair itself MUST collapse too!
        q.push({ pairId: newPair.id, chooser: active, step: 3, mustKeep: null, triggerLabel: `Step 3 · ${active} keeps one newly placed stone` });

        state.collapseQueue = q;
        state.lastCollapsedIndices = new Set();
        processCollapseHead();
    }

    function processCollapseHead() {
        while (state.collapseQueue.length) {
            const top = state.collapseQueue[0];
            const pair = state.pairs.find((p) => p.id === top.pairId);
            if (!pair) { state.collapseQueue.shift(); continue; }

            // Compute Ranchin Step 3 constraint: must keep a stone adjacent to newly collapsed stones from steps 1/2 if possible!
            if (top.step === 3 && state.lastCollapsedIndices.size > 0) {
                const adjA = contactNeighbors(pair.a).some((nb) => state.lastCollapsedIndices.has(nb));
                const adjB = contactNeighbors(pair.b).some((nb) => state.lastCollapsedIndices.has(nb));
                if (adjA && !adjB) top.mustKeep = pair.a;
                else if (adjB && !adjA) top.mustKeep = pair.b;
            }

            // If AI owns this collapse choice OR only 1 valid choice exists -> resolve quickly!
            if (top.mustKeep !== null || (state.opp === "ai" && top.chooser === "W")) {
                render();
                const chosen = top.mustKeep !== null ? top.mustKeep : aiPickCollapse(pair);
                setTimeout(() => resolveOneCollapse(chosen), 260);
                return;
            }
            render();
            return;
        }
        // All collapses finished -> run Go captures and end turn!
        applyCaptures(state.turn);
        state.msg = "Contact collapse & captures resolved";
        advanceTurn();
    }

    function aiPickCollapse(pair) {
        // Keep whichever stone has more open liberties & central weight
        const scorePt = (pt) => orthoNeighbors(pt).filter((n) => isEmpty(n)).length * 3 - Math.abs(4 - rc(pt).r) - Math.abs(4 - rc(pt).c);
        return scorePt(pair.a) >= scorePt(pair.b) ? pair.a : pair.b;
    }

    function resolveOneCollapse(chosenPt) {
        const top = state.collapseQueue.shift();
        const pi = state.pairs.findIndex((p) => p.id === top.pairId);
        if (pi >= 0) {
            const pair = state.pairs[pi];
            state.pairs.splice(pi, 1);
            state.board[chosenPt] = pair.player;
            state.lastCollapsedIndices.add(chosenPt);
            state.lastMove = chosenPt;
            QGameFX.sfx("collapse");
        }
        processCollapseHead();
    }

    /* ---------- Pass, Area Scoring & AI ---------- */

    function computeAreaScores() {
        let bScore = state.captures.B * 0.1; // small tie-weight, standard Chinese area below
        let bArea = 0, wArea = 0;
        const visited = new Set();
        for (let i = 0; i < TOTAL; i++) {
            if (state.board[i] === "B") bArea++;
            else if (state.board[i] === "W") wArea++;
            else if (!visited.has(i)) {
                const region = [i];
                const stack = [i];
                visited.add(i);
                const borders = new Set();
                while (stack.length) {
                    const c = stack.pop();
                    for (const nb of orthoNeighbors(c)) {
                        if (state.board[nb] === null && !visited.has(nb)) {
                            visited.add(nb);
                            stack.push(nb);
                            region.push(nb);
                        } else if (state.board[nb]) borders.add(state.board[nb]);
                    }
                }
                if (borders.size === 1) {
                    if (borders.has("B")) bArea += region.length;
                    else wArea += region.length;
                }
            }
        }
        void bScore;
        return { B: bArea, W: wArea + 5.5 };
    }

    function advanceTurn() {
        state.turn = state.turn === "B" ? "W" : "B";
        render();
        if (!state.over && state.opp === "ai" && state.turn === "W" && state.collapseQueue.length === 0) {
            setTimeout(aiMove, 380);
        }
    }

    function aiMove() {
        if (state.over || state.turn !== "W" || state.collapseQueue.length > 0) return;
        if (state.realm === "classical") {
            const cands = [];
            for (let i = 0; i < TOTAL; i++) {
                if (!isLegalClassical(state.board, i, "W")) continue;
                const { r, c } = rc(i);
                let s = 8 - (Math.abs(4 - r) + Math.abs(4 - c)) + Math.random() * 1.6;
                for (const nb of orthoNeighbors(i)) {
                    if (state.board[nb] === "B") {
                        const g = getGroup(state.board, nb);
                        if (g.libs.size === 1) s += 30; // capture!
                        else if (g.libs.size === 2) s += 6;
                    } else if (state.board[nb] === "W") s += 1.5;
                }
                cands.push({ i, s });
            }
            if (!cands.length) { handlePass(); return; }
            cands.sort((a, b) => b.s - a.s);
            playClassical(cands[0].i);
        } else {
            const empty = [];
            for (let i = 0; i < TOTAL; i++) if (isEmpty(i)) empty.push(i);
            if (empty.length < 2) { handlePass(); return; }
            empty.sort((a, b) => {
                const ra = rc(a), rb = rc(b);
                const sa = (orthoNeighbors(a).some((n) => state.board[n] === "B") ? 5 : 0) - Math.abs(4 - ra.r) - Math.abs(4 - ra.c);
                const sb = (orthoNeighbors(b).some((n) => state.board[n] === "B") ? 5 : 0) - Math.abs(4 - rb.r) - Math.abs(4 - rb.c);
                return sb - sa + (Math.random() - 0.5) * 3;
            });
            playQuantumPoint(empty[0]);
            setTimeout(() => {
                if (!state.over && state.turn === "W") playQuantumPoint(empty[1]);
            }, 180);
        }
    }

    function handlePass() {
        if (state.over || state.collapseQueue.length) return;
        state.passes++;
        if (state.passes >= 2) {
            state.over = true;
            const sc = computeAreaScores();
            state.msg = `Game Over — ${sc.B > sc.W ? "Black wins" : "White wins"} (${sc.B.toFixed(1)} vs ${sc.W.toFixed(1)})`;
            QGameFX.sfx("win");
            render();
            return;
        }
        state.msg = `${state.turn === "B" ? "Black" : "White"} passed`;
        advanceTurn();
    }

    /* ---------- Render ---------- */

    function render() {
        const isQ = state.realm === "quantum";
        $("go-variant-wrap").hidden = !isQ;
        const h2 = document.querySelector(".info h2");
        if (h2) h2.textContent = isQ ? "Quantum Go" : "Go · 9×9 Weiqi";
        document.title = isQ ? "Quantum Go — arXiv:1906.05836 §2 / arXiv:1603.04751" : "Go (9×9 Weiqi) — Standard Board";

        $("go-blurb").innerHTML = isQ
            ? "Ranchin Quantum Go (2016): place pairs of <strong>entangled stones</strong> per turn; contact triggers the 3-step collapse before Go captures apply."
            : "Standard 9×9 Go (Weiqi). Capture opponent groups by removing their last liberty while obeying the Ko rule.";

        $("go-eq").textContent = isQ
            ? "Move: |Black⟩ → |x₁⟩+|x₂⟩  ·  Contact ⇒ 3-Step Collapse Cascade"
            : "Classical: 1 stone / turn · Capture when liberties = 0";

        $("go-badge").textContent = isQ ? "QUANTUM 9×9 · ENTANGLED PAIRS" : "STANDARD 9×9 GOBAN";
        $("go-status").textContent = state.msg;
        $("go-meta").textContent = state.over ? "Finished" : `${state.turn === "B" ? "Black" : "White"}'s turn`;

        const sc = computeAreaScores();
        $("go-score-box").innerHTML = `
          <strong>Captures:</strong> B ${state.captures.B} · W ${state.captures.W}<br />
          <strong>Area + 5.5 Komi:</strong> B ${sc.B.toFixed(1)} · W ${sc.W.toFixed(1)}
        `;

        // Collapse choice UI
        const cBox = $("go-collapse-box");
        const topCol = state.collapseQueue[0];
        const colPair = topCol ? state.pairs.find((p) => p.id === topCol.pairId) : null;
        if (isQ && topCol && colPair && !(state.opp === "ai" && topCol.chooser === "W")) {
            cBox.hidden = false;
            $("go-collapse-msg").textContent = topCol.triggerLabel + (topCol.mustKeep !== null ? " (Contact constraint forced)" : " — pick surviving stone:");
            const btnRow = $("go-collapse-btns");
            const opts = topCol.mustKeep !== null ? [topCol.mustKeep] : [colPair.a, colPair.b];
            btnRow.innerHTML = opts.map((pt) => {
                const { r, c } = rc(pt);
                return `<button type="button" data-keep="${pt}">Keep (${String.fromCharCode(65 + c)}${N - r})</button>`;
            }).join("");
            btnRow.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => resolveOneCollapse(Number(b.dataset.keep))));
        } else {
            cBox.hidden = true;
        }

        // Render SVG Goban + Stones + Entanglement Threads
        const svg = $("go-svg");
        svg.innerHTML = "";
        const NS = "http://www.w3.org/2000/svg";
        const pad = 28;
        const step = (400 - pad * 2) / (N - 1);
        const ptX = (c) => pad + c * step;
        const ptY = (r) => pad + r * step;

        const gridStroke = isQ ? "rgba(42, 232, 255, 0.25)" : "rgba(20, 32, 43, 0.55)";
        for (let i = 0; i < N; i++) {
            const h = document.createElementNS(NS, "line");
            h.setAttribute("x1", ptX(0)); h.setAttribute("y1", ptY(i));
            h.setAttribute("x2", ptX(N - 1)); h.setAttribute("y2", ptY(i));
            h.setAttribute("stroke", gridStroke); h.setAttribute("stroke-width", "1.2");
            svg.appendChild(h);
            const v = document.createElementNS(NS, "line");
            v.setAttribute("x1", ptX(i)); v.setAttribute("y1", ptY(0));
            v.setAttribute("x2", ptX(i)); v.setAttribute("y2", ptY(N - 1));
            v.setAttribute("stroke", gridStroke); v.setAttribute("stroke-width", "1.2");
            svg.appendChild(v);
        }

        // Hoshi star points (2,2), (2,6), (4,4), (6,2), (6,6)
        [[2,2],[2,6],[4,4],[6,2],[6,6]].forEach(([r, c]) => {
            const dot = document.createElementNS(NS, "circle");
            dot.setAttribute("cx", ptX(c)); dot.setAttribute("cy", ptY(r)); dot.setAttribute("r", "3.2");
            dot.setAttribute("fill", isQ ? "rgba(42, 232, 255, 0.55)" : "#14202b");
            svg.appendChild(dot);
        });

        // Entanglement pair bonds
        if (isQ) {
            state.pairs.forEach((p) => {
                const a = rc(p.a), b = rc(p.b);
                const x1 = ptX(a.c), y1 = ptY(a.r), x2 = ptX(b.c), y2 = ptY(b.r);
                const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
                const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
                const curve = (p.id % 2 === 0 ? 1 : -1) * 18;
                const path = document.createElementNS(NS, "path");
                path.setAttribute("d", `M ${x1} ${y1} Q ${mx - (dy / len) * curve} ${my + (dx / len) * curve} ${x2} ${y2}`);
                path.setAttribute("fill", "none");
                path.setAttribute("stroke", p.player === "B" ? "#2ae8ff" : "#ff476f");
                path.setAttribute("stroke-width", "2.2");
                path.setAttribute("stroke-dasharray", "5 3");
                svg.appendChild(path);
            });
        }

        // Collapsed Solid Stones
        for (let i = 0; i < TOTAL; i++) {
            const st = state.board[i];
            if (!st) continue;
            const { r, c } = rc(i);
            const circ = document.createElementNS(NS, "circle");
            circ.setAttribute("cx", ptX(c));
            circ.setAttribute("cy", ptY(r));
            circ.setAttribute("r", "16");
            if (!isQ) {
                circ.setAttribute("fill", st === "B" ? "#14202b" : "#f7f9f2");
                circ.setAttribute("stroke", "#14202b");
                circ.setAttribute("stroke-width", "2");
            } else {
                circ.setAttribute("fill", st === "B" ? "#0d2842" : "#ff476f");
                circ.setAttribute("stroke", st === "B" ? "#2ae8ff" : "#ffd166");
                circ.setAttribute("stroke-width", "2.4");
            }
            svg.appendChild(circ);

            if (i === state.lastMove) {
                const ring = document.createElementNS(NS, "circle");
                ring.setAttribute("cx", ptX(c)); ring.setAttribute("cy", ptY(r)); ring.setAttribute("r", "6");
                ring.setAttribute("fill", "none");
                ring.setAttribute("stroke", st === "B" ? (isQ ? "#2ae8ff" : "#eff4e6") : "#050914");
                ring.setAttribute("stroke-width", "2");
                svg.appendChild(ring);
            }
        }

        // Quantum Entangled Half-Stones ("upside-down / superposed")
        if (isQ) {
            state.pairs.forEach((p) => {
                [p.a, p.b].forEach((ptIdx) => {
                    const { r, c } = rc(ptIdx);
                    const g = document.createElementNS(NS, "g");
                    const ring = document.createElementNS(NS, "circle");
                    ring.setAttribute("cx", ptX(c)); ring.setAttribute("cy", ptY(r)); ring.setAttribute("r", "14.5");
                    ring.setAttribute("fill", p.player === "B" ? "rgba(42, 232, 255, 0.22)" : "rgba(255, 71, 111, 0.24)");
                    ring.setAttribute("stroke", p.player === "B" ? "#2ae8ff" : "#ff476f");
                    ring.setAttribute("stroke-width", "2.2");
                    ring.setAttribute("stroke-dasharray", "4 2");
                    g.appendChild(ring);

                    const lbl = document.createElementNS(NS, "text");
                    lbl.setAttribute("x", ptX(c)); lbl.setAttribute("y", ptY(r) + 3.5);
                    lbl.setAttribute("fill", "#eaf2ff");
                    lbl.setAttribute("font-size", "9.5");
                    lbl.setAttribute("font-weight", "bold");
                    lbl.setAttribute("text-anchor", "middle");
                    lbl.textContent = p.player + p.id;
                    g.appendChild(lbl);
                    svg.appendChild(g);
                });
            });
        }

        // Clickable overlay cells
        const hits = $("go-hits");
        hits.innerHTML = "";
        for (let i = 0; i < TOTAL; i++) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "go-pt";
            b.dataset.idx = i;
            if (!isEmpty(i)) b.classList.add("occupied");
            if (state.pickA === i) b.classList.add("pick-a");
            if (colPair && (colPair.a === i || colPair.b === i)) b.classList.add("col-opt");
            b.addEventListener("click", () => (isQ ? playQuantumPoint(i) : playClassical(i)));
            hits.appendChild(b);
        }
    }

    $("go-opp-sel").addEventListener("change", (e) => {
        state.opp = e.target.value;
        resetBoard();
    });
    $("go-variant-sel").addEventListener("change", (e) => {
        state.variant = e.target.value;
    });
    $("go-pass-btn").addEventListener("click", handlePass);
    $("go-new-btn").addEventListener("click", resetBoard);

    const isEmbed = new URLSearchParams(location.search).has("embed");

    QGameFX.init({
        stageSelector: "#go-stage",
        title: "Quantum Go",
        citation: "André Ranchin (2016, arXiv:1603.04751v2) · Cited in Cantwell arXiv:1906.05836 §2 [26]",
        initialRealm: "classical",
        embedRealm: "quantum",
        classicalTitle: "Standard 9×9 Go",
        classicalRules: [
            "Black & White alternate placing single solid stones onto empty intersections.",
            "Any solidly connected group reduced to 0 liberties is captured and removed.",
            "Simple Ko prevents immediate board-state repetition; highest Territory + Captures + 5.5 Komi wins.",
        ],
        quantumTitle: "Ranchin Quantum Go",
        quantumRules: [
            "Each turn, play an entangled pair of two stones onto empty points — staying superposed until contact occurs.",
            "Contact (orthogonal, or diagonal in Weak variant) triggers a 3-step collapse: (1) Active player's adjacent pairs collapse, (2) Opponent's adjacent pairs collapse, (3) Newly played pair keeps 1 stone (forced adjacent to newly collapsed stones if possible).",
            "Captures resolve immediately on collapsed stones just like standard Go!",
        ],
        fxNote: "Cited in arXiv:1906.05836 §2 alongside Schrödinger Cat & Hounds; models spatial superposition and contact-driven projective reduction.",
        onFlip: (nextRealm) => {
            state.realm = nextRealm;
            resetBoard();
        },
    });

    state.realm = QGameFX.realm;

    if (isEmbed) {
        if (state.realm === "classical") {
            [[2,2,"B"],[2,6,"W"],[4,4,"B"],[3,4,"W"],[4,5,"W"],[5,4,"B"],[5,5,"B"],[6,6,"W"],[3,2,"B"],[6,2,"W"],[4,3,"W"]].forEach(([r, c, col]) => {
                state.board[idx(r, c)] = col;
            });
            state.lastMove = idx(4, 3);
            state.captures = { B: 1, W: 0 };
            state.msg = "Mid-game 9×9 contact fight";
        } else {
            state.realm = "quantum";
        state.board[idx(4, 4)] = "B";
        state.board[idx(4, 5)] = "W";
        state.board[idx(3, 4)] = "W";
        state.pairs = [
            { id: 1, player: "B", a: idx(2, 2), b: idx(6, 6) },
            { id: 2, player: "W", a: idx(2, 6), b: idx(6, 2) },
            { id: 3, player: "B", a: idx(1, 4), b: idx(7, 4) },
        ];
        state.nextPairId = 4;
        }
    }

    render();
})();
