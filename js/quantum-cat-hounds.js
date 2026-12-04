/*
  Fox & Hounds <-> Schrödinger Cat & Hounds (Gordon & Gordon 2012, arXiv:1906.05836 §2)
  - Classical: 1 Fox (all 4 diagonals) escaping past 4 forward-marching Hounds on 8x8 dark squares.
  - Quantum: Complex wavefunction |ψ_cat⟩ = ∑ α_{r,c}|r,c⟩ supporting coherent Split |+i⟩
    branching, constructive & destructive interference on overlapping targets, and
    probabilistic Born box measurement when any Hound enters or challenges an amplitude node.
*/

(function () {
    const N = 8;
    const $ = (id) => document.getElementById(id);

    const key = (r, c) => `${r},${c}`;
    const parseKey = (k) => k.split(",").map(Number);

    const state = {
        realm: "classical",
        role: "cat", // 'cat' | 'hounds' | '2p'
        turn: "cat", // 'cat' | 'hounds'
        moveOp: "shift", // 'shift' | 'split'
        over: false,
        winner: null,
        hounds: [
            { r: 0, c: 1 },
            { r: 0, c: 3 },
            { r: 0, c: 5 },
            { r: 0, c: 7 },
        ],
        cat: { r: 7, c: 2 },
        // Complex amplitudes keyed by "r,c" -> { re, im }
        wave: new Map(),
        selectedSrc: null, // for Hound index OR Cat square key
        splitTarget1: null,
        lastMessage: "Fox starts at c1 — reach Row 1 to escape",
    };

    function ampSq(z) {
        return z ? z.re * z.re + z.im * z.im : 0;
    }

    function normalizeWave() {
        let sum = 0;
        for (const [k, z] of state.wave.entries()) {
            const p = ampSq(z);
            if (p < 1e-6) state.wave.delete(k);
            else sum += p;
        }
        if (sum > 0) {
            const inv = 1 / Math.sqrt(sum);
            for (const z of state.wave.values()) {
                z.re *= inv;
                z.im *= inv;
            }
        }
    }

    function houndAt(r, c) {
        return state.hounds.findIndex((h) => h.r === r && h.c === c);
    }

    function catDiagMoves(r, c) {
        const res = [];
        for (const dr of [-1, 1]) {
            for (const dc of [-1, 1]) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < N && nc >= 0 && nc < N && houndAt(nr, nc) < 0) {
                    res.push({ r: nr, c: nc });
                }
            }
        }
        return res;
    }

    function houndDiagMoves(r, c) {
        const res = [];
        for (const dc of [-1, 1]) {
            const nr = r + 1;
            const nc = c + dc;
            if (nr < N && nc >= 0 && nc < N && houndAt(nr, nc) < 0) {
                if (state.realm === "classical" && state.cat.r === nr && state.cat.c === nc) continue;
                res.push({ r: nr, c: nc });
            }
        }
        return res;
    }

    function anyHoundMoves() {
        return state.hounds.some((h) => houndDiagMoves(h.r, h.c).length > 0);
    }

    function anyCatMoves() {
        if (state.realm === "classical") return catDiagMoves(state.cat.r, state.cat.c).length > 0;
        for (const k of state.wave.keys()) {
            const [r, c] = parseKey(k);
            if (catDiagMoves(r, c).length > 0) return true;
        }
        return false;
    }

    function resetGame() {
        state.hounds = [
            { r: 0, c: 1 },
            { r: 0, c: 3 },
            { r: 0, c: 5 },
            { r: 0, c: 7 },
        ];
        state.cat = { r: 7, c: 2 };
        state.wave = new Map([[key(7, 2), { re: 1, im: 0 }]]);
        state.turn = "cat";
        state.over = false;
        state.winner = null;
        state.selectedSrc = null;
        state.splitTarget1 = null;
        state.lastMessage = state.realm === "quantum" ? "Cat wavepacket prepared at c3|1⟩" : "Fox starts at c1 — slip past the Hounds to Row 1";
        render();
        maybeAIMove();
    }

    /* ---------- Escape / Win Checks ---------- */

    function rowZeroProb() {
        let p = 0;
        for (const [k, z] of state.wave.entries()) {
            if (parseKey(k)[0] === 0) p += ampSq(z);
        }
        return p;
    }

    function checkEndConditions() {
        if (state.realm === "classical") {
            const minH = Math.min(...state.hounds.map((h) => h.r));
            if (state.cat.r === 0 || state.cat.r < minH) {
                state.over = true;
                state.winner = "Cat";
                state.lastMessage = "Fox escaped past the Hound line!";
                QGameFX.sfx("win");
                return true;
            }
            if (!anyCatMoves()) {
                state.over = true;
                state.winner = "Hounds";
                state.lastMessage = "Trapped! Hounds boxed the Fox in.";
                QGameFX.sfx("win");
                return true;
            }
            return false;
        }

        // Quantum checks
        if (state.wave.size === 0) {
            state.over = true;
            state.winner = "Hounds";
            state.lastMessage = "Zero surviving Cat amplitude — Captured!";
            QGameFX.sfx("collapse");
            return true;
        }
        const pExit = rowZeroProb();
        if (pExit > 0.999) {
            state.over = true;
            state.winner = "Cat";
            state.lastMessage = "Unit amplitude escaped to Row 1!";
            QGameFX.sfx("win");
            return true;
        }
        if (!anyCatMoves() || !anyHoundMoves()) {
            state.over = true;
            state.winner = pExit > 0.5 ? "Cat" : "Hounds";
            state.lastMessage = state.winner === "Cat" ? "Stalemate favors escaped branch!" : "Wavefunction trapped by Hounds!";
            QGameFX.sfx("collapse");
            return true;
        }
        return false;
    }

    /* ---------- Moves & Quantum Interference ---------- */

    function executeClassicalCatMove(nr, nc) {
        state.cat = { r: nr, c: nc };
        state.selectedSrc = null;
        QGameFX.sfx("move");
        if (!checkEndConditions()) {
            state.turn = "hounds";
            render();
            maybeAIMove();
        } else {
            render();
        }
    }

    function executeQuantumCatUnitShift(srcKey, nr, nc) {
        const amp = state.wave.get(srcKey);
        if (!amp) return;
        const dstKey = key(nr, nc);
        // Unitary 2-level swap/phase rotate across all branches preserves coherence cleanly;
        // if dst already holds amplitude, constructive/destructive interference occurs!
        const nextWave = new Map(state.wave);
        nextWave.delete(srcKey);
        const existing = nextWave.get(dstKey) || { re: 0, im: 0 };
        // Apply i factor on transition (discrete quantum walk coin phase) + add interference!
        nextWave.set(dstKey, {
            re: existing.re + amp.re * 0.92 - amp.im * 0.39,
            im: existing.im + amp.re * 0.39 + amp.im * 0.92,
        });
        state.wave = nextWave;
        normalizeWave();
        state.selectedSrc = null;
        state.splitTarget1 = null;
        QGameFX.sfx("move");
        state.lastMessage = existing.re !== 0 || existing.im !== 0 ? "Phase interference occurred on target!" : `Shifted amplitude to (${nr + 1},${nc + 1})`;
        if (!checkEndConditions()) {
            state.turn = "hounds";
            render();
            maybeAIMove();
        } else render();
    }

    function executeQuantumCatSplit(srcKey, t1, t2) {
        const amp = state.wave.get(srcKey);
        if (!amp) return;
        const nextWave = new Map(state.wave);
        nextWave.delete(srcKey);

        const invRoot2 = Math.SQRT1_2;
        // t1 gets i/sqrt(2) * amp, t2 gets 1/sqrt(2) * amp -> authentic Split unitary phase!
        const k1 = key(t1.r, t1.c);
        const e1 = nextWave.get(k1) || { re: 0, im: 0 };
        nextWave.set(k1, {
            re: e1.re - amp.im * invRoot2,
            im: e1.im + amp.re * invRoot2,
        });

        const k2 = key(t2.r, t2.c);
        const e2 = nextWave.get(k2) || { re: 0, im: 0 };
        nextWave.set(k2, {
            re: e2.re + amp.re * invRoot2,
            im: e2.im + amp.im * invRoot2,
        });

        state.wave = nextWave;
        normalizeWave();
        state.selectedSrc = null;
        state.splitTarget1 = null;
        QGameFX.sfx("split");
        state.lastMessage = `Split |ψ⟩ → 50% / 50% superposition (${state.wave.size} active nodes)`;
        if (!checkEndConditions()) {
            state.turn = "hounds";
            render();
            maybeAIMove();
        } else render();
    }

    function executeHoundMove(hIdx, nr, nc) {
        state.hounds[hIdx] = { r: nr, c: nc };
        state.selectedSrc = null;

        if (state.realm === "quantum") {
            const hitKey = key(nr, nc);
            const z = state.wave.get(hitKey);
            if (z) {
                const pHit = ampSq(z);
                // Born-rule Schrödinger Box Measurement at (nr, nc)!
                if (Math.random() < pHit) {
                    // Cat was observed inside this box -> collapsed & caught!
                    state.wave = new Map([[hitKey, { re: 1, im: 0 }]]);
                    state.over = true;
                    state.winner = "Hounds";
                    state.lastMessage = `Box measured (P=${Math.round(pHit * 100)}%) — Cat collapsed & caught!`;
                    QGameFX.sfx("collapse");
                    render();
                    return;
                } else {
                    // Empty box! Project out amplitude at (nr, nc) & renormalize!
                    state.wave.delete(hitKey);
                    normalizeWave();
                    QGameFX.sfx("collapse");
                    state.lastMessage = `Measured EMPTY box (missed P=${Math.round(pHit * 100)}%) — Cat survived elsewhere!`;
                }
            } else {
                QGameFX.sfx("move");
                state.lastMessage = `Hound #${hIdx + 1} patrols forward`;
            }
        } else {
            QGameFX.sfx("move");
        }

        if (!checkEndConditions()) {
            state.turn = "cat";
            render();
            maybeAIMove();
        } else render();
    }

    function observeEscapeBox() {
        if (state.realm !== "quantum" || state.over) return;
        const pExit = rowZeroProb();
        if (pExit <= 0) return;
        if (Math.random() < pExit) {
            for (const [k] of state.wave.entries()) {
                if (parseKey(k)[0] !== 0) state.wave.delete(k);
            }
            normalizeWave();
            state.over = true;
            state.winner = "Cat";
            state.lastMessage = `Quantum Escape Confirmed! Born outcome collapsed onto Row 1 (P=${Math.round(pExit * 100)}%)`;
            QGameFX.sfx("win");
        } else {
            for (const [k] of state.wave.entries()) {
                if (parseKey(k)[0] === 0) state.wave.delete(k);
            }
            normalizeWave();
            state.lastMessage = `Escape measurement missed! Projected back onto remaining inner wavepacket.`;
            QGameFX.sfx("collapse");
            checkEndConditions();
        }
        render();
    }

    /* ---------- Tactical AI ---------- */

    function maybeAIMove() {
        if (state.over || state.role === "2p") return;
        if (state.role === "cat" && state.turn === "hounds") {
            setTimeout(aiMoveHounds, 420);
        } else if (state.role === "hounds" && state.turn === "cat") {
            setTimeout(aiMoveCat, 420);
        }
    }

    function aiMoveHounds() {
        if (state.over || state.turn !== "hounds") return;
        // Center of mass of Cat
        let targetR = state.cat.r;
        let targetC = state.cat.c;
        if (state.realm === "quantum") {
            let sr = 0, sc = 0, sp = 0;
            for (const [k, z] of state.wave.entries()) {
                const p = ampSq(z);
                const [r, c] = parseKey(k);
                sr += r * p;
                sc += c * p;
                sp += p;
            }
            if (sp > 0) { targetR = sr / sp; targetC = sc / sp; }
        }

        const cands = [];
        state.hounds.forEach((h, hi) => {
            houndDiagMoves(h.r, h.c).forEach((m) => {
                // Prefer stepping directly onto a high-probability quantum cat node, or closing rank & reducing fox escape
                const hitP = state.realm === "quantum" ? ampSq(state.wave.get(key(m.r, m.c))) : 0;
                const dist = Math.hypot(m.r - targetR, m.c - targetC);
                const wallBonus = Math.min(...state.hounds.map((x, j) => (j === hi ? m.r : x.r)));
                const score = hitP * 40 - dist * 1.4 + wallBonus * 0.5 + (Math.random() - 0.5) * 0.35;
                cands.push({ hi, r: m.r, c: m.c, score });
            });
        });
        if (!cands.length) return;
        cands.sort((a, b) => b.score - a.score);
        executeHoundMove(cands[0].hi, cands[0].r, cands[0].c);
    }

    function aiMoveCat() {
        if (state.over || state.turn !== "cat") return;
        if (state.realm === "classical") {
            const moves = catDiagMoves(state.cat.r, state.cat.c);
            if (!moves.length) { checkEndConditions(); render(); return; }
            moves.sort((a, b) => a.r - b.r || Math.abs(3.5 - a.c) - Math.abs(3.5 - b.c));
            executeClassicalCatMove(moves[0].r, moves[0].c);
            return;
        }
        // Quantum Cat AI: pick highest-amplitude node that can advance upward, split if 2 moves exist!
        const entries = [...state.wave.entries()].sort((a, b) => ampSq(b[1]) - ampSq(a[1]));
        for (const [k] of entries) {
            const [r, c] = parseKey(k);
            const moves = catDiagMoves(r, c).sort((a, b) => a.r - b.r);
            if (moves.length >= 2 && state.wave.size < 6 && Math.random() < 0.72) {
                executeQuantumCatSplit(k, moves[0], moves[1]);
                return;
            }
            if (moves.length >= 1) {
                executeQuantumCatUnitShift(k, moves[0].r, moves[0].c);
                return;
            }
        }
    }

    /* ---------- Click Handling ---------- */

    function onSquareClick(r, c) {
        if (state.over) return;
        const isQ = state.realm === "quantum";

        if (state.turn === "cat") {
            if (state.role === "hounds") return;
            if (!isQ) {
                const legal = catDiagMoves(state.cat.r, state.cat.c);
                if (legal.some((m) => m.r === r && m.c === c)) executeClassicalCatMove(r, c);
                return;
            }
            const clickedKey = key(r, c);
            // If clicking a Cat amplitude node, select it as source
            if (state.wave.has(clickedKey) && state.selectedSrc !== clickedKey && !state.splitTarget1) {
                state.selectedSrc = clickedKey;
                render();
                return;
            }
            if (!state.selectedSrc) {
                // Default to highest-amplitude node if user clicked a target directly
                const sorted = [...state.wave.entries()].sort((a, b) => ampSq(b[1]) - ampSq(a[1]));
                if (sorted.length) state.selectedSrc = sorted[0][0];
            }
            if (!state.selectedSrc) return;
            const [sr, sc] = parseKey(state.selectedSrc);
            const legal = catDiagMoves(sr, sc);
            const target = legal.find((m) => m.r === r && m.c === c);
            if (!target) return;

            if (state.moveOp === "split" && legal.length >= 2) {
                if (!state.splitTarget1) {
                    state.splitTarget1 = target;
                    render();
                } else if (state.splitTarget1.r !== target.r || state.splitTarget1.c !== target.c) {
                    executeQuantumCatSplit(state.selectedSrc, state.splitTarget1, target);
                }
            } else {
                executeQuantumCatUnitShift(state.selectedSrc, r, c);
            }
        } else {
            if (state.role === "cat") return;
            const hi = houndAt(r, c);
            if (hi >= 0) {
                state.selectedSrc = hi;
                render();
                return;
            }
            if (typeof state.selectedSrc === "number") {
                const h = state.hounds[state.selectedSrc];
                const legal = houndDiagMoves(h.r, h.c);
                if (legal.some((m) => m.r === r && m.c === c)) {
                    executeHoundMove(state.selectedSrc, r, c);
                }
            }
        }
    }

    /* ---------- Render ---------- */

    function render() {
        const isQ = state.realm === "quantum";
        $("ch-move-mode-wrap").hidden = !isQ;
        const h2 = document.querySelector(".info h2");
        if (h2) h2.textContent = isQ ? "Schrödinger Cat & Hounds" : "Fox & Hounds";
        document.title = isQ ? "Schrödinger Cat & Hounds — arXiv:1906.05836 §2" : "Fox & Hounds — Standard 8×8";
        const optCat = document.querySelector('#ch-role-sel option[value="cat"]');
        if (optCat) optCat.textContent = isQ ? "Schrödinger Cat (vs Hound AI)" : "Fox (vs Hound AI)";
        const resetBtn = $("ch-undo-btn");
        if (resetBtn) {
            resetBtn.hidden = !isQ;
            resetBtn.textContent = "Reset Wave";
        }

        $("ch-blurb").innerHTML = isQ
            ? "Schrödinger Cat &amp; Hounds (Gordon &amp; Gordon 2012): split the Cat into superpositions <strong>|+i⟩</strong>, interfere amplitudes, and survive Hound box measurements."
            : "Standard Fox &amp; Hounds on an 8×8 grid. Hounds step diagonally forward; the Fox moves in all four diagonal directions to reach Row 1.";

        $("ch-eq").textContent = isQ
            ? "|ψ⟩ = ∑ α_{r,c} |r,c⟩  ·  Split: U = (|t₁⟩ + i|t₂⟩)/√2  ·  Box P = |α|²"
            : "Classical: Fox at (r,c), Hounds descend dr = +1";

        $("ch-badge").textContent = isQ ? "QUANTUM |ψ_cat⟩ vs HOUNDS" : "STANDARD FOX & HOUNDS";

        const pExit = isQ ? rowZeroProb() : state.cat.r === 0 ? 1 : 0;
        const obsBtn = $("ch-obs-btn");
        obsBtn.hidden = !(isQ && pExit > 0 && !state.over);
        if (!obsBtn.hidden) obsBtn.textContent = `Observe Escape (${Math.round(pExit * 100)}%)`;

        $("ch-step-btn").classList.toggle("active", state.moveOp === "shift");
        $("ch-split-btn").classList.toggle("active", state.moveOp === "split");

        const preyLabel = isQ ? "Cat" : "Fox";
        const winLabel = state.winner === "Cat" && !isQ ? "Fox" : state.winner;
        const statusTxt = state.over
            ? `${winLabel} WIN! — ${state.lastMessage}`
            : state.lastMessage ? `${state.turn === "cat" ? preyLabel + "'s turn" : "Hounds' turn"} · ${state.lastMessage}` : `${state.turn === "cat" ? preyLabel + "'s turn" : "Hounds' turn"}`;
        $("ch-status").textContent = statusTxt;
        $("ch-meta").textContent = state.over ? `${winLabel} Victory` : state.turn === "cat" ? `${preyLabel} to move` : "Hounds to move";

        if (isQ) {
            const branches = state.wave.size;
            $("ch-telemetry").innerHTML = `
              <strong>Branches:</strong> ${branches} · <strong>Escape P(r=1):</strong> ${Math.round(pExit * 100)}%<br />
              <strong>Operator:</strong> ${state.moveOp === "split" ? "Split |+i⟩ (2 targets)" : "Unitary Shift (1 target)"}
            `;
        } else {
            const minH = Math.min(...state.hounds.map((h) => h.r));
            $("ch-telemetry").innerHTML = `
              <strong>Fox Row:</strong> ${state.cat.r + 1} · <strong>Hound Line:</strong> Row ${minH + 1}<br />
              <strong>Goal:</strong> ${state.turn === "cat" ? "Reach Row 1 to escape" : "Block all 4 diagonals"}
            `;
        }

        // Legal highlight computation
        const legalSet = new Set();
        if (!state.over) {
            if (state.turn === "cat" && state.role !== "hounds") {
                if (!isQ) {
                    catDiagMoves(state.cat.r, state.cat.c).forEach((m) => legalSet.add(key(m.r, m.c)));
                } else {
                    const src = state.selectedSrc || [...state.wave.entries()].sort((a, b) => ampSq(b[1]) - ampSq(a[1]))[0]?.[0];
                    if (src) {
                        const [sr, sc] = parseKey(src);
                        catDiagMoves(sr, sc).forEach((m) => legalSet.add(key(m.r, m.c)));
                    }
                }
            } else if (state.turn === "hounds" && state.role !== "cat" && typeof state.selectedSrc === "number") {
                const h = state.hounds[state.selectedSrc];
                houndDiagMoves(h.r, h.c).forEach((m) => legalSet.add(key(m.r, m.c)));
            }
        }

        const gridEl = $("ch-grid");
        gridEl.innerHTML = "";
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                const sq = document.createElement("button");
                sq.type = "button";
                sq.className = "ch-sq " + ((r + c) % 2 === 0 ? "light" : "dark");
                if (r === 0) sq.classList.add("goal-row");
                const k = key(r, c);
                sq.dataset.r = r;
                sq.dataset.c = c;

                if (legalSet.has(k)) sq.classList.add("legal");
                if (state.selectedSrc === k || (typeof state.selectedSrc === "number" && houndAt(r, c) === state.selectedSrc)) {
                    sq.classList.add("selected");
                }
                if (state.splitTarget1 && state.splitTarget1.r === r && state.splitTarget1.c === c) {
                    sq.classList.add("split-t1");
                }

                const hi = houndAt(r, c);
                if (hi >= 0) {
                    const hd = document.createElement("span");
                    hd.className = "piece-hound";
                    hd.textContent = "H" + (hi + 1);
                    sq.appendChild(hd);
                } else if (!isQ && state.cat.r === r && state.cat.c === c) {
                    const ct = document.createElement("span");
                    ct.className = "piece-cat";
                    ct.textContent = "F";
                    sq.appendChild(ct);
                } else if (isQ && state.wave.has(k)) {
                    const z = state.wave.get(k);
                    const prob = Math.round(ampSq(z) * 100);
                    const angle = Math.atan2(z.im, z.re);
                    const node = document.createElement("span");
                    node.className = "q-cat-node";
                    node.innerHTML = `<strong>|C⟩</strong><span>${prob}%</span>`;
                    const dot = document.createElement("span");
                    dot.className = "q-phase-dot";
                    dot.style.transform = `translate(${Math.cos(angle) * 13}px, ${Math.sin(angle) * 13}px)`;
                    node.appendChild(dot);
                    sq.appendChild(node);
                }

                sq.addEventListener("click", () => onSquareClick(r, c));
                gridEl.appendChild(sq);
            }
        }

        // Draw subtle quantum wave links between Cat superposition branches
        const svg = $("ch-links");
        svg.innerHTML = "";
        if (isQ && state.wave.size > 1) {
            const keys = [...state.wave.keys()];
            for (let i = 0; i < keys.length - 1; i++) {
                const [r1, c1] = parseKey(keys[i]);
                const [r2, c2] = parseKey(keys[i + 1]);
                const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
                line.setAttribute("x1", c1 * 50 + 25);
                line.setAttribute("y1", r1 * 50 + 25);
                line.setAttribute("x2", c2 * 50 + 25);
                line.setAttribute("y2", r2 * 50 + 25);
                line.setAttribute("stroke", "rgba(42, 232, 255, 0.36)");
                line.setAttribute("stroke-width", "1.8");
                line.setAttribute("stroke-dasharray", "4 4");
                svg.appendChild(line);
            }
        }
    }

    $("ch-role-sel").addEventListener("change", (e) => {
        state.role = e.target.value;
        resetGame();
    });
    $("ch-step-btn").addEventListener("click", () => {
        state.moveOp = "shift";
        state.splitTarget1 = null;
        render();
    });
    $("ch-split-btn").addEventListener("click", () => {
        state.moveOp = "split";
        state.splitTarget1 = null;
        render();
    });
    $("ch-obs-btn").addEventListener("click", observeEscapeBox);
    $("ch-new-btn").addEventListener("click", resetGame);
    $("ch-undo-btn").addEventListener("click", resetGame);

    const isEmbed = new URLSearchParams(location.search).has("embed");

    QGameFX.init({
        stageSelector: "#ch-stage",
        title: "Schrödinger Cat & Hounds",
        citation: "Michal Gordon & Goren Gordon (2012) · Cited in Cantwell arXiv:1906.05836 §2 [15]",
        initialRealm: "classical",
        embedRealm: "quantum",
        classicalTitle: "Standard Fox & Hounds",
        classicalRules: [
            "4 Hounds start on top dark squares and step 1 square diagonally forward only.",
            "1 Fox (Cat) starts at the bottom edge and steps 1 square diagonally in all 4 directions.",
            "Fox wins upon reaching Row 1 or slipping past all Hounds; Hounds win by cornering the Fox.",
        ],
        quantumTitle: "Gordon & Gordon Schrödinger Cat & Hounds",
        quantumRules: [
            "The Cat propagates as a complex wavefunction |ψ_cat⟩ = ∑ α_{r,c} |r,c⟩ across the board.",
            "Choose Unit Shift (coherent step) or Split |+i⟩ (pick 1 source node and 2 diagonal targets to split into superposition).",
            "Overlapping targets combine complex amplitudes, producing real constructive or destructive interference!",
            "Whenever a Hound steps onto an uncertain Cat square, nature opens Schrödinger's box with Born probability |α|² (capture vs empty-box survival & renormalization).",
        ],
        fxNote: "Cited in arXiv:1906.05836 §2 alongside Quantum Go as a quantum board game harnessing superposition, interference phase, and probabilistic collapse.",
        onFlip: (nextRealm) => {
            state.realm = nextRealm;
            resetGame();
        },
    });

    state.realm = QGameFX.realm;

    if (isEmbed) {
        if (state.realm === "classical") {
            state.hounds = [
                { r: 2, c: 1 },
                { r: 1, c: 4 },
                { r: 2, c: 5 },
                { r: 1, c: 6 },
            ];
            state.cat = { r: 3, c: 4 };
            state.lastMessage = "Fox breaks through toward Row 1";
        } else {
            state.realm = "quantum";
        state.hounds = [
            { r: 1, c: 2 },
            { r: 2, c: 5 },
            { r: 1, c: 6 },
            { r: 2, c: 1 },
        ];
        state.wave = new Map([
            [key(4, 3), { re: 0.5, im: 0 }],
            [key(3, 4), { re: 0, im: 0.5 }],
            [key(4, 5), { re: -0.5, im: 0 }],
            [key(2, 3), { re: 0, im: -0.5 }],
        ]);
        state.lastMessage = "Wavepacket coherent across 4 diagonals";
        }
    }

    render();
})();
