/*
  Shared UNO-Flip Dramatic Mode Switch, Audio Synth, Ambient Interference Canvas,
  and Classical vs Quantum Rules Drawer for all arXiv:1906.05836 games.
*/

(function () {
    const params = new URLSearchParams(location.search);
    const embedParam = params.get("embed");
    const urlRealm = params.get("realm");
    const isEmbed = params.has("embed");

    const FX = {
        realm: "classical",
        flipping: false,
        muted: false,
        ctx: null,
        onFlip: null,
        stageEl: null,
        flipBtn: null,
        chipEl: null,
        curtain: null,
        rulesModal: null,
    };

    function ensureAudio() {
        if (FX.muted) return null;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!FX.ctx) {
            try {
                FX.ctx = new AudioCtx();
            } catch {
                return null;
            }
        }
        if (FX.ctx.state === "suspended") {
            FX.ctx.resume().catch(() => {});
        }
        return FX.ctx;
    }

    function playTone(freq, dur, type = "sine", vol = 0.08, slideTo = null, delay = 0) {
        const ac = ensureAudio();
        if (!ac || FX.muted) return;
        const now = ac.currentTime + delay;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(now);
        osc.stop(now + dur + 0.03);
    }

    function playSound(kind) {
        if (FX.muted || isEmbed) return;
        if (kind === "to-quantum") {
            playTone(196, 0.38, "sawtooth", 0.06, 784, 0);
            playTone(293.66, 0.42, "triangle", 0.07, 880, 0.08);
            playTone(587.33, 0.55, "sine", 0.08, 1174.66, 0.16);
        } else if (kind === "to-classical") {
            playTone(660, 0.35, "triangle", 0.07, 220, 0);
            playTone(440, 0.42, "sine", 0.07, 165, 0.08);
        } else if (kind === "move") {
            playTone(FX.realm === "quantum" ? 520 : 340, 0.09, "triangle", 0.045, FX.realm === "quantum" ? 680 : 280);
        } else if (kind === "split") {
            playTone(420, 0.18, "sine", 0.055, 840, 0);
            playTone(630, 0.22, "sine", 0.045, 945, 0.04);
        } else if (kind === "collapse") {
            playTone(480, 0.24, "sawtooth", 0.065, 110, 0);
            playTone(130, 0.28, "triangle", 0.07, 65, 0.03);
        } else if (kind === "win") {
            [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.26, "triangle", 0.06, null, i * 0.075));
        }
    }

    function startAmbient() {
        const canvas = document.getElementById("q-ambient");
        if (!canvas) return;
        const g = canvas.getContext("2d");
        let w = 0;
        let h = 0;
        let t = 0;

        const resize = () => {
            const dpr = Math.min(devicePixelRatio || 1, 2);
            w = window.innerWidth;
            h = window.innerHeight;
            canvas.width = w * dpr;
            canvas.height = h * dpr;
            g.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resize();
        window.addEventListener("resize", resize);

        function tick() {
            t += 0.014;
            g.clearRect(0, 0, w, h);

            if (FX.realm === "quantum") {
                // Subtle drifting phase interference contours & equipotential rings
                g.save();
                g.lineWidth = 1;
                for (let k = 0; k < 5; k++) {
                    const cx = w * (0.25 + 0.5 * ((k * 0.37) % 1)) + Math.sin(t + k) * 35;
                    const cy = h * (0.2 + 0.6 * ((k * 0.53) % 1)) + Math.cos(t * 0.8 + k) * 30;
                    const r = 90 + 48 * Math.sin(t * 0.7 + k * 1.4);
                    g.strokeStyle = k % 2 === 0 ? "rgba(42, 232, 255, 0.09)" : "rgba(167, 116, 255, 0.1)";
                    g.beginPath();
                    g.arc(cx, cy, Math.max(24, r), 0, Math.PI * 2);
                    g.stroke();
                }

                // Standing wave interference ribbon across top & bottom margin
                g.strokeStyle = "rgba(42, 232, 255, 0.11)";
                g.beginPath();
                for (let x = 0; x <= w; x += 18) {
                    const y = h - 38 + Math.sin(x * 0.018 + t * 2) * 10 * Math.cos(x * 0.007 - t);
                    if (x === 0) g.moveTo(x, y);
                    else g.lineTo(x, y);
                }
                g.stroke();
                g.restore();
            }
            requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
    }

    function buildCurtain() {
        const el = document.createElement("div");
        el.className = "uno-flip-curtain";
        el.setAttribute("aria-hidden", "true");
        el.innerHTML = `
          <div class="uno-shockwave"></div>
          <div class="uno-banner">
            <span class="uno-banner-kicker" id="uno-kicker">REGIME SHIFT</span>
            <span class="uno-banner-title" id="uno-title">QUANTUM MODE</span>
            <span class="uno-banner-sub" id="uno-sub">Hilbert Space Activated</span>
          </div>
        `;
        document.body.appendChild(el);
        FX.curtain = el;
    }

    function buildRulesModal(spec) {
        const wrap = document.createElement("div");
        wrap.className = "q-rules-backdrop";
        wrap.hidden = true;
        wrap.innerHTML = `
          <div class="q-rules-modal" role="dialog" aria-modal="true" aria-labelledby="rules-heading">
            <div class="q-rules-head">
              <div>
                <h3 id="rules-heading">${spec.title} — Rules</h3>
                <p class="q-rules-cite">${spec.citation}</p>
              </div>
              <button type="button" class="q-rules-close" id="rules-close-btn">Close ✕</button>
            </div>
            <div class="q-rules-cols">
              <div class="q-rule-card">
                <span class="card-tag">Standard Game</span>
                <h4>${spec.classicalTitle || "Classical Regime"}</h4>
                <ul>${spec.classicalRules.map((r) => `<li>${r}</li>`).join("")}</ul>
              </div>
              <div class="q-rule-card quantum-card">
                <span class="card-tag">Quantum Equivalent</span>
                <h4>${spec.quantumTitle || "Quantum Regime"}</h4>
                <ul>${spec.quantumRules.map((r) => `<li>${r}</li>`).join("")}</ul>
              </div>
            </div>
            ${spec.fxNote ? `<div class="q-rules-fx"><strong>arXiv:1906.05836 Lens:</strong> ${spec.fxNote}</div>` : ""}
          </div>
        `;
        document.body.appendChild(wrap);
        wrap.addEventListener("click", (e) => {
            if (e.target === wrap || e.target.id === "rules-close-btn") wrap.hidden = true;
        });
        FX.rulesModal = wrap;
    }

    function buildHud(spec) {
        const bar = document.createElement("div");
        bar.className = "q-hud-bar";
        bar.innerHTML = `
          <span class="q-realm-chip" id="hud-realm-chip">Classical</span>
          <button type="button" class="uno-flip-btn" id="hud-flip-btn" title="Shortcut: F">
            <span class="uno-flip-icon">⇄</span>
            <span id="hud-flip-label">Flip to Quantum</span>
          </button>
          <button type="button" class="q-rules-btn" id="hud-rules-btn" title="Shortcut: R">Rules</button>
          <button type="button" class="q-mute-btn" id="hud-mute-btn" title="Toggle synth SFX">SFX: On</button>
        `;
        document.body.appendChild(bar);

        FX.chipEl = document.getElementById("hud-realm-chip");
        FX.flipBtn = document.getElementById("hud-flip-btn");

        FX.flipBtn.addEventListener("click", () => {
            FX.flipTo(FX.realm === "classical" ? "quantum" : "classical");
        });

        document.getElementById("hud-rules-btn").addEventListener("click", () => {
            if (FX.rulesModal) FX.rulesModal.hidden = !FX.rulesModal.hidden;
        });

        const muteBtn = document.getElementById("hud-mute-btn");
        muteBtn.addEventListener("click", () => {
            FX.muted = !FX.muted;
            muteBtn.textContent = FX.muted ? "SFX: Off" : "SFX: On";
        });
    }

    function applyRealmDOM(realm) {
        FX.realm = realm;
        document.documentElement.dataset.realm = realm;
        const labelEl = document.getElementById("hud-flip-label");
        if (FX.chipEl) FX.chipEl.textContent = realm === "quantum" ? "Quantum |ψ⟩" : "Standard";
        if (labelEl) labelEl.textContent = realm === "quantum" ? "Flip to Standard" : "Flip to Quantum";
    }

    FX.init = function (spec) {
        FX.stageEl = document.querySelector(spec.stageSelector || ".q-flip-stage");
        if (!document.getElementById("q-ambient")) {
            const c = document.createElement("canvas");
            c.id = "q-ambient";
            c.setAttribute("aria-hidden", "true");
            document.body.prepend(c);
        }
        startAmbient();
        buildCurtain();
        buildRulesModal(spec);
        buildHud(spec);
        FX.onFlip = spec.onFlip || null;

        const initialRealm =
            embedParam === "classical" || embedParam === "quantum"
                ? embedParam
                : isEmbed && spec.embedRealm
                ? spec.embedRealm
                : urlRealm === "classical" || urlRealm === "quantum"
                ? urlRealm
                : spec.initialRealm || "classical";
        applyRealmDOM(initialRealm);

        document.addEventListener("keydown", (e) => {
            if (e.target.closest && e.target.closest("input, select, textarea")) return;
            if (e.key === "f" || e.key === "F") {
                e.preventDefault();
                FX.flipTo(FX.realm === "classical" ? "quantum" : "classical");
            } else if (e.key === "r" || e.key === "R") {
                e.preventDefault();
                if (FX.rulesModal) FX.rulesModal.hidden = !FX.rulesModal.hidden;
            } else if (e.key === "Escape" && FX.rulesModal && !FX.rulesModal.hidden) {
                FX.rulesModal.hidden = true;
            }
        });
    };

    FX.flipTo = function (nextRealm, instant = false) {
        if (nextRealm === FX.realm && !instant) return;
        if (instant) {
            applyRealmDOM(nextRealm);
            if (FX.onFlip) FX.onFlip(nextRealm);
            return;
        }
        if (FX.flipping) return;
        FX.flipping = true;

        const toQ = nextRealm === "quantum";
        playSound(toQ ? "to-quantum" : "to-classical");

        if (FX.curtain) {
            document.getElementById("uno-kicker").textContent = toQ ? "UNO FLIP! · WAVEFUNCTION ENGAGED" : "COLLAPSE · CLASSICAL REALM";
            document.getElementById("uno-title").textContent = toQ ? "QUANTUM REGIME" : "STANDARD MODE";
            document.getElementById("uno-sub").textContent = toQ
                ? "Superposition · Entanglement · Non-Commuting Unitary Play"
                : "Deterministic Basis States · Classical Ruleset";
            FX.curtain.classList.remove("active", "to-quantum", "to-classical");
            void FX.curtain.offsetWidth;
            FX.curtain.classList.add("active", toQ ? "to-quantum" : "to-classical");
        }

        if (FX.stageEl) {
            FX.stageEl.classList.remove("is-flipping-quantum", "is-flipping-classical");
            void FX.stageEl.offsetWidth;
            FX.stageEl.classList.add(toQ ? "is-flipping-quantum" : "is-flipping-classical");
        }

        // Swap theme & game mode right as the card passes 90 degrees edge-on!
        setTimeout(() => {
            applyRealmDOM(nextRealm);
            if (FX.onFlip) FX.onFlip(nextRealm);
        }, 410);

        setTimeout(() => {
            if (FX.stageEl) FX.stageEl.classList.remove("is-flipping-quantum", "is-flipping-classical");
            if (FX.curtain) FX.curtain.classList.remove("active", "to-quantum", "to-classical");
            FX.flipping = false;
        }, 880);
    };

    FX.openRules = function () {
        if (FX.rulesModal) FX.rulesModal.hidden = false;
    };

    FX.sfx = playSound;

    window.QGameFX = FX;
})();
