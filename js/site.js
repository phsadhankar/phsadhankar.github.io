(function () {
    const $ = (s, r = document) => r.querySelector(s);
    const esc = (s) =>
        String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

    /* ---------- header ---------- */

    $("#today").textContent = new Date().toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });

    const navLinks = [...document.querySelectorAll(".pad-nav a")];
    const setNav = (activeHref) => {
        navLinks.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === activeHref));
    };

    /* ---------- portfolio state populated from data/portfolio.json ---------- */

    let DATA = null;
    let DISCIPLINES = [];
    let PUBLICATIONS = [];
    let RECORD = [];
    let PROJECTS = [];
    let SCHOOLS = [];
    let TOOLBOX = [];
    let SOFTWARE = [];
    let FILTERS = [];
    let GAMES = [];

    const ALL = [];
    const LABS = [];
    const GAME_LIST = [];
    const letters = "ABCDEFGH";

    /* ---------- live plate previews ---------- */

    const canHover = matchMedia("(hover: hover)").matches;
    let livePlate = null;
    let liveTimer = 0;

    function fit(frame, iframe) {
        const s = Math.max(frame.clientWidth / 1280, frame.clientHeight / 800);
        iframe.style.transform = `scale(${s})`;
        iframe.style.left = (frame.clientWidth - 1280 * s) / 2 + "px";
        iframe.style.top = (frame.clientHeight - 800 * s) / 2 + "px";
    }

    function stopLive() {
        clearTimeout(liveTimer);
        if (!livePlate) return;
        livePlate.classList.remove("live");
        livePlate.querySelector("iframe")?.remove();
        livePlate = null;
    }

    function startLive(plate) {
        if (livePlate === plate) return;
        stopLive();
        livePlate = plate;
        const frame = $(".frame", plate);
        const iframe = document.createElement("iframe");
        iframe.title = "";
        iframe.tabIndex = -1;
        iframe.setAttribute("aria-hidden", "true");
        const er = plate.dataset.embedRealm;
        iframe.src = `pages/${plate.dataset.slug}.html?embed${er ? "=" + er : ""}`;
        fit(frame, iframe);
        iframe.addEventListener("load", () => {
            iframe.classList.add("on");
            plate.classList.add("live");
        });
        frame.append(iframe);
    }

    function wirePlates(root) {
        root.querySelectorAll(".plate").forEach((plate) => {
            const arm = () => {
                clearTimeout(liveTimer);
                liveTimer = setTimeout(() => startLive(plate), canHover ? 120 : 0);
            };
            if (canHover) plate.addEventListener("pointerenter", arm);
            plate.addEventListener("focus", arm);
            plate.addEventListener("pointerleave", stopLive);
            plate.addEventListener("blur", stopLive);
            plate.addEventListener("click", (e) => {
                const v = $("#viewer");
                v.style.setProperty("--ox", (e.clientX || innerWidth / 2) + "px");
                v.style.setProperty("--oy", (e.clientY || innerHeight / 2) + "px");
            });
        });
    }

    window.addEventListener("resize", () => {
        if (!livePlate) return;
        const iframe = $("iframe", livePlate);
        if (iframe) fit($(".frame", livePlate), iframe);
    });

    /* ---------- arXiv-style project paper / PDF modal ---------- */

    const docModal = $("#doc-modal");
    const docBody = $("#doc-body");
    const docBadge = $("#doc-badge");
    const docTitleEl = $("#doc-modal-title");
    const docTabAbs = $("#doc-tab-abs");
    const docTabReader = $("#doc-tab-reader");
    const docGithubLink = $("#doc-github-link");
    const docDownloadLink = $("#doc-download-link");
    const docCache = new Map();
    const docInFlight = new Map();

    let activeDocState = null;

    function getProjectDocMeta(p) {
        const pdf = p?.pdf || null;
        const tex = p?.tex || null;
        if (!pdf && !tex) return null;
        return { pdf, tex, primary: pdf || tex };
    }

    function readBracedArg(str, idx) {
        while (idx < str.length && /\s/.test(str[idx])) idx++;
        if (str[idx] !== "{") return null;
        let depth = 0;
        const start = idx + 1;
        for (let i = idx; i < str.length; i++) {
            if (str[i] === "\\" && i + 1 < str.length) {
                i++;
                continue;
            }
            if (str[i] === "{") depth++;
            else if (str[i] === "}") {
                depth--;
                if (depth === 0) return { value: str.slice(start, i), end: i + 1 };
            }
        }
        return null;
    }

    function replaceTexCmd1(str, cmdRegex, fn) {
        let out = "";
        let i = 0;
        while (i < str.length) {
            cmdRegex.lastIndex = i;
            const m = cmdRegex.exec(str);
            if (!m) {
                out += str.slice(i);
                break;
            }
            out += str.slice(i, m.index);
            const arg = readBracedArg(str, m.index + m[0].length);
            if (arg) {
                out += fn(arg.value, m);
                i = arg.end;
            } else {
                out += m[0];
                i = m.index + m[0].length;
            }
        }
        return out;
    }

    function replaceTexCmd2(str, cmdRegex, fn) {
        let out = "";
        let i = 0;
        while (i < str.length) {
            cmdRegex.lastIndex = i;
            const m = cmdRegex.exec(str);
            if (!m) {
                out += str.slice(i);
                break;
            }
            out += str.slice(i, m.index);
            const arg1 = readBracedArg(str, m.index + m[0].length);
            if (!arg1) {
                out += m[0];
                i = m.index + m[0].length;
                continue;
            }
            const arg2 = readBracedArg(str, arg1.end);
            if (!arg2) {
                out += m[0];
                i = m.index + m[0].length;
                continue;
            }
            out += fn(arg1.value, arg2.value);
            i = arg2.end;
        }
        return out;
    }

    function decodeTexAccents(s) {
        return s
            .replace(/\\'a/g, "á").replace(/\\'e/g, "é").replace(/\\'i/g, "í").replace(/\\'o/g, "ó").replace(/\\'u/g, "ú")
            .replace(/\\~n/g, "ñ").replace(/\\"a/g, "ä").replace(/\\"o/g, "ö").replace(/\\"u/g, "ü");
    }

    function parseBibTex(bibText) {
        const map = new Map();
        if (!bibText) return map;
        const entryRe = /@(\w+)\s*\{\s*([^,\s]+)\s*,/g;
        let m;
        let num = 0;
        while ((m = entryRe.exec(bibText))) {
            const key = m[2].trim();
            let i = m.index + m[0].length;
            let depth = 1;
            while (i < bibText.length && depth > 0) {
                if (bibText[i] === "{") depth++;
                else if (bibText[i] === "}") depth--;
                i++;
            }
            const body = bibText.slice(m.index + m[0].length, i - 1);
            const fields = {};
            const fieldRe = /(\w+)\s*=\s*/g;
            let fm;
            while ((fm = fieldRe.exec(body))) {
                const fname = fm[1].toLowerCase();
                let pos = fm.index + fm[0].length;
                while (pos < body.length && /\s/.test(body[pos])) pos++;
                let val = "";
                if (body[pos] === "{") {
                    const res = readBracedArg(body, pos);
                    if (res) {
                        val = res.value;
                        fieldRe.lastIndex = res.end;
                    }
                } else if (body[pos] === '"') {
                    const endQ = body.indexOf('"', pos + 1);
                    if (endQ > pos) {
                        val = body.slice(pos + 1, endQ);
                        fieldRe.lastIndex = endQ + 1;
                    }
                } else {
                    const comma = body.indexOf(",", pos);
                    val = (comma > -1 ? body.slice(pos, comma) : body.slice(pos)).trim();
                }
                fields[fname] = decodeTexAccents(val.replace(/\s+/g, " ").replace(/[{}]/g, "").replace(/\\&/g, "&").trim());
            }
            num++;
            const authorsRaw = (fields.author || "Unknown").split(/\s+and\s+/i);
            const lastName = (a) => {
                const clean = a.trim();
                if (clean.includes(",")) return clean.split(",")[0].trim();
                return clean.split(/\s+/).slice(-1)[0] || clean;
            };
            const firstLast = lastName(authorsRaw[0] || "Unknown");
            const shortAuth =
                authorsRaw.length > 2
                    ? `${firstLast} et al.`
                    : authorsRaw.length === 2
                      ? `${firstLast} & ${lastName(authorsRaw[1])}`
                      : firstLast;
            const venue = fields.booktitle || fields.journal || fields.publisher || "";
            const yr = fields.year || "";
            const formatted = `${esc(fields.author || "Unknown")} (${esc(yr)}). ${esc(fields.title || key)}.${venue ? ` <em>${esc(venue)}</em>.` : ""}`;
            map.set(key, { num, shortAuth, year: yr, html: formatted });
        }
        return map;
    }
    function formatMathHtml(raw) {
        let s = raw.trim();
        s = s.replace(/\\label\{[^{}]*\}/g, "");
        s = s.replace(/\\U(?![a-zA-Z])/g, "\\mathcal{U}");
        s = s.replace(/\\CNOT(?![a-zA-Z])/g, "\\mathrm{CNOT}");
        s = s.replace(/\\Tr(?![a-zA-Z])/g, "\\mathrm{Tr}");

        s = s.replace(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/g, (_, inner) => {
            const rows = inner
                .split(/\\\\/)
                .map((r) => r.trim())
                .filter(Boolean)
                .map((row) => {
                    const parts = row.split("&").map((p) => formatMathHtml(p.trim()));
                    return `<span class="doc-cases-row"><span>${parts[0] || ""}</span>${parts[1] ? `<span class="doc-cases-cond">${parts[1]}</span>` : ""}</span>`;
                });
            return `<span class="doc-cases">${rows.join("")}</span>`;
        });

        const tokens = [];
        const hold = (html) => {
            const id = `@@MT${tokens.length}@@`;
            tokens.push(html);
            return id;
        };

        for (let pass = 0; pass < 2; pass++) {
            s = replaceTexCmd2(s, /\\frac/g, (a, b) =>
                hold(`<span class="doc-frac"><span class="doc-frac-num">${formatMathHtml(a)}</span><span class="doc-frac-den">${formatMathHtml(b)}</span></span>`)
            );
        }

        s = replaceTexCmd1(s, /\\sqrt/g, (a) => `√(${formatMathHtml(a)})`);
        s = replaceTexCmd1(s, /\\ket/g, (a) => `|${formatMathHtml(a)}⟩`);
        s = replaceTexCmd1(s, /\\bra/g, (a) => `⟨${formatMathHtml(a)}|`);
        s = replaceTexCmd1(s, /\\mathrm/g, (a) => hold(`<span class="doc-math-rm">${esc(a)}</span>`));
        s = replaceTexCmd1(s, /\\text/g, (a) => hold(`<span class="doc-math-rm">${esc(a)}</span>`));
        s = replaceTexCmd1(s, /\\mathbf/g, (a) => hold(`<strong>${esc(a)}</strong>`));
        s = replaceTexCmd1(s, /\\mathcal/g, (a) => {
            const cal = { U: "𝒰", G: "𝒢", M: "ℳ", P: "𝒫" };
            return [...a].map((c) => cal[c] || c).join("");
        });
        s = replaceTexCmd1(s, /\\mathbb/g, (a) => {
            const bb = { C: "ℂ", I: "𝕀", R: "ℝ", N: "ℕ", Z: "ℤ" };
            return [...a].map((c) => bb[c] || c).join("");
        });

        const syms = [
            [/\\left\s*\|/g, "|"], [/\\right\s*\|/g, "|"],
            [/\\left\s*\\lfloor/g, "⌊"], [/\\right\s*\\rceil/g, "⌉"],
            [/\\left\s*\(/g, "("], [/\\right\s*\)/g, ")"],
            [/\\left\s*\[/g, "["], [/\\right\s*\]/g, "]"],
            [/\\left\s*\\\{/g, "{"], [/\\right\s*\\\}/g, "}"],
            [/\\\{/g, "{"], [/\\\}/g, "}"],
            [/\\quad/g, "  "], [/\\qquad/g, "    "], [/\\,/g, " "], [/\\;/g, " "], [/\\!/g, ""],
            [/\\dagger/g, "†"], [/\\otimes/g, "⊗"], [/\\oplus/g, "⊕"],
            [/\\land/g, "∧"], [/\\lor/g, "∨"], [/\\neg/g, "¬"], [/\\sim/g, "∼"],
            [/\\approx/g, "≈"], [/\\equiv/g, "≡"], [/\\propto/g, "∝"],
            [/\\implies/g, "⇒"], [/\\Longrightarrow/g, "⟹"], [/\\mapsto/g, "↦"],
            [/\\rightarrow|\\to(?![a-zA-Z])/g, "→"], [/\\gets(?![a-zA-Z])/g, "←"],
            [/\\cdots/g, "⋯"], [/\\dots|\\ldots/g, "…"], [/\\cdot/g, "·"], [/\\times/g, "×"],
            [/\\sum(?![a-zA-Z])/g, "∑"], [/\\prod(?![a-zA-Z])/g, "∏"],
            [/\\in(?![a-zA-Z])/g, "∈"], [/\\notin(?![a-zA-Z])/g, "∉"], [/\\cup(?![a-zA-Z])/g, "∪"], [/\\emptyset/g, "∅"],
            [/\\le(?![a-zA-Z])/g, "≤"], [/\\ge(?![a-zA-Z])/g, "≥"],
            [/\\ll(?![a-zA-Z])/g, "≪"], [/\\gg(?![a-zA-Z])/g, "≫"],
            [/\\lfloor/g, "⌊"], [/\\rceil/g, "⌉"],
            [/\\arg(?![a-zA-Z])/g, "arg"], [/\\max(?![a-zA-Z])/g, "max"], [/\\min(?![a-zA-Z])/g, "min"],
            [/\\alpha/g, "α"], [/\\beta/g, "β"], [/\\gamma/g, "γ"], [/\\delta/g, "δ"], [/\\Delta/g, "Δ"],
            [/\\epsilon|\\varepsilon/g, "ε"], [/\\theta/g, "θ"], [/\\lambda/g, "λ"], [/\\mu/g, "μ"],
            [/\\pi/g, "π"], [/\\sigma/g, "σ"], [/\\phi/g, "φ"], [/\\psi/g, "ψ"], [/\\omega/g, "ω"], [/\\ell/g, "ℓ"],
            [/\\&/g, "&"]
        ];
        for (const [re, val] of syms) s = s.replace(re, val);

        s = s.replace(/\\_/g, "_").replace(/~/g, " ");
        s = s.replace(/\^\{([^{}]+)\}/g, (_, g) => hold(`<sup>${esc(g)}</sup>`));
        s = s.replace(/\^([A-Za-z0-9†′*])/g, (_, g) => hold(`<sup>${esc(g)}</sup>`));
        s = s.replace(/_\{([^{}]+)\}/g, (_, g) => hold(`<sub>${esc(g)}</sub>`));
        s = s.replace(/_([A-Za-z0-9])/g, (_, g) => hold(`<sub>${esc(g)}</sub>`));

        s = esc(s);
        s = s.replace(/@@MT(\d+)@@/g, (_, idx) => tokens[Number(idx)]);
        return s;
    }

    function renderTexToHtml(tex, opts = {}) {
        const assetBaseUrl = opts.assetBaseUrl || "";
        const bibMap = parseBibTex(opts.bibText || "");
        const theBibMap = new Map();

        const cleanLines = tex.split(/\r?\n/).map((line) => line.replace(/(^|[^\\])%.*$/, "$1"));
        const raw = cleanLines.join("\n");
        const bodyMatch = raw.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
        let body = bodyMatch ? bodyMatch[1] : raw;

        body = body.replace(/\\begin\{thebibliography\}\{[^{}]*\}([\s\S]*?)\\end\{thebibliography\}/g, (_, bibInner) => {
            const items = bibInner.split(/\\bibitem\s*(?:\[[^\]]*\])?\s*/).slice(1);
            items.forEach((chunk, i) => {
                const arg = readBracedArg(chunk, 0);
                if (!arg) return;
                const key = arg.value.trim();
                const rest = chunk.slice(arg.end).trim();
                theBibMap.set(key, { num: i + 1, raw: rest });
            });
            return "\n@@BIBLIOGRAPHY_THEBIB@@\n";
        });

        body = body
            .replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/g, "")
            .replace(/\\maketitle/g, "")
            .replace(/\\tableofcontents/g, "")
            .replace(/\\newpage/g, "")
            .replace(/\\clearpage/g, "")
            .replace(/\\draftpage/g, "")
            .replace(/\\draftspace\{[^{}]*\}/g, "")
            .replace(/\\title\{[^{}]*\}/g, "")
            .replace(/\\date\{[^{}]*\}/g, "")
            .replace(/\\bibliographystyle\{[^{}]*\}/g, "")
            .replace(/\\bibliography\{[^{}]*\}/g, "\n@@BIBLIOGRAPHY_BIB@@\n");

        const labels = new Map();
        let secNo = 0;
        let subNo = 0;
        let eqNo = 0;
        let figNo = 0;
        let tabNo = 0;
        let algNo = 0;
        const toc = [];

        function formatInline(text, sharedHeld = null) {
            let s = sharedHeld ? text : decodeTexAccents(text);
            const isRoot = !sharedHeld;
            const held = sharedHeld || [];
            const hold = (html) => {
                const id = `@@IL${held.length}@@`;
                held.push(html);
                return id;
            };

            if (isRoot) {
                s = s.replace(/\\U(?![a-zA-Z])/g, "$\\mathcal{U}$");
                s = s.replace(/\\CNOT(?![a-zA-Z])/g, "CNOT");
                s = s.replace(/\\Tr(?![a-zA-Z])/g, "Tr");
                s = s.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_, m) => hold(`<span class="doc-math">${formatMathHtml(m)}</span>`));
            }

            s = replaceTexCmd1(s, /\\citet/g, (keys) =>
                keys
                    .split(",")
                    .map((k) => k.trim())
                    .map((k) => {
                        const b = bibMap.get(k) || theBibMap.get(k);
                        if (b && b.shortAuth) {
                            return hold(`<button type="button" class="doc-cite" data-doc-jump="ref-${esc(k)}">${esc(b.shortAuth)} [${b.num}]</button>`);
                        }
                        if (b) return hold(`<button type="button" class="doc-cite" data-doc-jump="ref-${esc(k)}">[${b.num}]</button>`);
                        return `[${esc(k)}]`;
                    })
                    .join(", ")
            );
            s = replaceTexCmd1(s, /\\citeauthor/g, (keys) => {
                const k = keys.split(",")[0].trim();
                const b = bibMap.get(k);
                return b && b.shortAuth ? esc(b.shortAuth) : esc(k);
            });
            s = replaceTexCmd1(s, /\\cite/g, (keys) => {
                const nums = keys.split(",").map((k) => {
                    const kk = k.trim();
                    const b = bibMap.get(kk) || theBibMap.get(kk);
                    return b ? `<button type="button" class="doc-cite" data-doc-jump="ref-${esc(kk)}">${b.num}</button>` : esc(kk);
                });
                return hold(`[${nums.join(", ")}]`);
            });

            s = replaceTexCmd1(s, /\\eqref/g, (k) => `(@@REF:${k.trim()}@@)`);
            s = replaceTexCmd1(s, /\\ref/g, (k) => `@@REF:${k.trim()}@@`);
            s = replaceTexCmd1(s, /\\url/g, (u) => {
                const clean = u.replace(/^\[|\]$/g, "").trim();
                return hold(`<a href="${esc(clean)}" target="_blank" rel="noopener">${esc(clean)}</a>`);
            });

            s = replaceTexCmd1(s, /\\placeholder/g, (a) => hold(`<em class="doc-placeholder">[${esc(formatInline(a, held)).replace(/@@IL(\d+)@@/g, (_, idx) => held[Number(idx)])}]</em>`));
            s = replaceTexCmd1(s, /\\textbf/g, (a) => hold(`<strong>${esc(formatInline(a, held)).replace(/@@IL(\d+)@@/g, (_, idx) => held[Number(idx)])}</strong>`));
            s = replaceTexCmd1(s, /\\(?:textit|emph)/g, (a) => hold(`<em>${esc(formatInline(a, held)).replace(/@@IL(\d+)@@/g, (_, idx) => held[Number(idx)])}</em>`));
            s = replaceTexCmd1(s, /\\texttt/g, (a) => hold(`<code>${esc(a.replace(/\\([%s = replaceTexCmd1(s, /\\texttt/g, (a) => hold(`<code>${esc(a)}</code>`));_#])/g, "$1"))}</code>`));
            s = replaceTexCmd1(s, /\\text/g, (a) => esc(a));

            s = s.replace(/``/g, "“").replace(/''/g, "”").replace(/---/g, "—").replace(/--/g, "–");
            s = s.replace(/\\\\/g, () => hold("<br />"));
            s = s.replace(/\\([%$&_#])/g, "$1").replace(/\\\s+/g, " ").replace(/~/g, " ");

            if (!isRoot) return s;
            s = esc(s);
            s = s.replace(/@@IL(\d+)@@/g, (_, idx) => held[Number(idx)]);
            return s;
        }

        const blockTokens = [];
        const holdBlock = (html) => {
            const id = `\n@@BLK${blockTokens.length}@@\n`;
            blockTokens.push(html);
            return id;
        };

        body = body.replace(/\\begin\{verbatim\}([\s\S]*?)\\end\{verbatim\}/g, (_, inner) =>
            holdBlock(`<pre class="doc-tex-pre"><code>${esc(inner.replace(/^\r?\n|\r?\n$/g, ""))}</code></pre>`)
        );

        body = body.replace(/\\begin\{algorithm\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{algorithm\}/g, (_, inner) => {
            algNo++;
            const lblM = inner.match(/\\label\{([^{}]+)\}/);
            if (lblM) labels.set(lblM[1], String(algNo));
            let cap = "";
            const capIdx = inner.indexOf("\\caption");
            if (capIdx >= 0) {
                const arg = readBracedArg(inner, capIdx + 8);
                if (arg) cap = formatInline(arg.value);
            }
            const algoBodyM = inner.match(/\\begin\{algorithmic\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{algorithmic\}/);
            const lines = (algoBodyM ? algoBodyM[1] : inner).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            let indent = 0;
            const renderedLines = lines.map((line) => {
                if (/^\\End(?:For|If|While)/.test(line)) {
                    indent = Math.max(0, indent - 1);
                    const word = line.replace(/^\\End/, "end ").toLowerCase();
                    return `<li style="padding-left:${indent * 18}px"><span class="doc-algo-kw">${word}</span></li>`;
                }
                const pad = indent;
                let html = line
                    .replace(/^\\Require\s*/, "<strong>Require:</strong> ")
                    .replace(/^\\Ensure\s*/, "<strong>Ensure:</strong> ")
                    .replace(/^\\State\s*/, "")
                    .replace(/^\\Return\s*/, '<span class="doc-algo-kw">return</span> ');
                html = replaceTexCmd1(html, /\\For/g, (a) => {
                    indent++;
                    return `<span class="doc-algo-kw">for</span> ${a} <span class="doc-algo-kw">do</span>`;
                });
                html = replaceTexCmd1(html, /\\If/g, (a) => {
                    indent++;
                    return `<span class="doc-algo-kw">if</span> ${a} <span class="doc-algo-kw">then</span>`;
                });
                html = replaceTexCmd1(html, /\\Comment/g, (a) => `<span class="doc-algo-comment">// ${a}</span>`);
                html = html.replace(/(?<!\\)\$([^$]+)(?<!\\)\$/g, (_, m) => `<span class="doc-math">${formatMathHtml(m)}</span>`);
                html = replaceTexCmd1(html, /\\textbf/g, (a) => `<strong>${a}</strong>`);
                html = replaceTexCmd1(html, /\\mathrm/g, (a) => a);
                return `<li style="padding-left:${pad * 18}px">${html}</li>`;
            });
            return holdBlock(`<figure class="doc-tex-algo" id="alg-${algNo}"><figcaption>Algorithm ${algNo}: ${cap}</figcaption><ol class="doc-algo-lines">${renderedLines.join("")}</ol></figure>`);
        });

        body = body.replace(/\\begin\{table\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{table\}/g, (_, inner) => {
            tabNo++;
            const lblM = inner.match(/\\label\{([^{}]+)\}/);
            if (lblM) labels.set(lblM[1], String(tabNo));
            let cap = "";
            const capIdx = inner.indexOf("\\caption");
            if (capIdx >= 0) {
                const arg = readBracedArg(inner, capIdx + 8);
                if (arg) cap = formatInline(arg.value);
            }
            const tabM = inner.match(/\\begin\{tabular\}([\s\S]*?)\\end\{tabular\}/);
            if (!tabM) return "";
            let tabContent = tabM[1];
            const colSpec = readBracedArg(tabContent, 0);
            if (colSpec) tabContent = tabContent.slice(colSpec.end);
            tabContent = tabContent.replace(/\\toprule|\\midrule|\\bottomrule|\\hline/g, "\n");
            const rows = tabContent.split(/\\\\/).map((r) => r.replace(/\s+/g, " ").trim()).filter(Boolean);
            const thead = rows.length ? `<thead><tr>${rows[0].split("&").map((c) => `<th>${formatInline(c.trim())}</th>`).join("")}</tr></thead>` : "";
            const tbody = rows.length > 1 ? `<tbody>${rows.slice(1).map((r) => `<tr>${r.split("&").map((c) => `<td>${formatInline(c.trim())}</td>`).join("")}</tr>`).join("")}</tbody>` : "";
            return holdBlock(`<figure class="doc-tex-table-wrap" id="tab-${tabNo}"><div class="doc-tex-table-scroll"><table class="doc-tex-table">${thead}${tbody}</table></div>${cap ? `<figcaption>Table ${tabNo}: ${cap}</figcaption>` : ""}</figure>`);
        });

        body = body.replace(/\\begin\{(teaserfigure|figure)\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{\1\}/g, (_, kind, inner) => {
            figNo++;
            const lblM = inner.match(/\\label\{([^{}]+)\}/);
            if (lblM) labels.set(lblM[1], String(figNo));
            let cap = "";
            const capIdx = inner.indexOf("\\caption");
            if (capIdx >= 0) {
                const arg = readBracedArg(inner, capIdx + 8);
                if (arg) cap = formatInline(arg.value);
            }
            const imgM = inner.match(/\\includegraphics(?:\[[^\]]*\])?\{([^{}]+)\}/);
            let visual = "";
            if (imgM) {
                const src = assetBaseUrl + imgM[1].trim();
                visual = `<img class="doc-tex-img" src="${esc(src)}" alt="${esc(cap.replace(/<[^>]+>/g, ""))}" />`;
            } else if (inner.includes("\\begin{tikzpicture}")) {
                const nodes = [];
                const nRe = /\\node\[[^\]]*\]\s*\([^)]+\)\s*\{([\s\S]*?)\};/g;
                let nm;
                while ((nm = nRe.exec(inner))) {
                    nodes.push(formatInline(nm[1].replace(/\\\\/g, " · ")));
                }
                visual = `<div class="doc-tex-flow">${nodes.map((n) => `<span class="doc-tex-flow-node">${n}</span>`).join('<span class="doc-tex-flow-arr">→</span>')}</div>`;
            } else if (inner.includes("\\begin{quantikz}")) {
                visual = '<div class="doc-tex-circuit"><code>q₀: ─●─[H]─●─[H]─●─  ⟹  ─●─⊕─●─<br />q₁: ─⊕─[H]─⊕─[H]─⊕─     ─⊕─●─⊕─</code></div>';
            } else {
                const blkM = inner.match(/@@BLK(\d+)@@/);
                if (blkM) visual = blockTokens[Number(blkM[1])];
            }
            return holdBlock(`<figure class="doc-tex-figure" id="fig-${figNo}">${visual}${cap ? `<figcaption>Figure ${figNo}: ${cap}</figcaption>` : ""}</figure>`);
        });

        body = body.replace(/\\begin\{quantikz\}[\s\S]*?\\end\{quantikz\}/g, () =>
            holdBlock('<div class="doc-tex-circuit"><code>q₀: ─●─⊕─●─<br />q₁: ─⊕─●─⊕─</code></div>')
        );

        body = body.replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g, (_, inner) => {
            eqNo++;
            const lblM = inner.match(/\\label\{([^{}]+)\}/);
            if (lblM) labels.set(lblM[1], String(eqNo));
            return holdBlock(`<div class="doc-tex-eq" id="eq-${eqNo}"><span class="doc-tex-eq-body">${formatMathHtml(inner)}</span><span class="doc-tex-eqno">(${eqNo})</span></div>`);
        });

        const renderListBlock = (tag, inner) => {
            const parts = inner.split(/\\(?:sub)?item\b(?:\[[^\]]*\])?\s*/);
            const items = parts.slice(1).map((chunk) => {
                let itemHtml = chunk.trim();
                const blocksInItem = [];
                itemHtml = itemHtml.replace(/@@BLK(\d+)@@/g, (_, idx) => {
                    const tok = `@@IBLK${blocksInItem.length}@@`;
                    blocksInItem.push(blockTokens[Number(idx)]);
                    return tok;
                });
                itemHtml = formatInline(itemHtml);
                itemHtml = itemHtml.replace(/@@IBLK(\d+)@@/g, (_, idx) => blocksInItem[Number(idx)]);
                return `<li>${itemHtml}</li>`;
            });
            return holdBlock(`<${tag} class="doc-tex-list">${items.join("")}</${tag}>`);
        };
        body = body.replace(/\\begin\{enumerate\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{enumerate\}/g, (_, inner) => renderListBlock("ol", inner));
        body = body.replace(/\\begin\{itemize\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{itemize\}/g, (_, inner) => renderListBlock("ul", inner));

        body = body.replace(/\\begin\{center\}([\s\S]*?)\\end\{center\}/g, (_, inner) => {
            const trimmed = inner.trim();
            if (/^@@BLK\d+@@$/.test(trimmed)) return trimmed;
            const lines = trimmed.split(/\r?\n/).map((l) => formatInline(l.trim())).filter(Boolean);
            return holdBlock(`<div class="doc-tex-center">${lines.join(" ")}</div>`);
        });

        const outBlocks = [];
        const rawParagraphs = body.split(/\n\s*\n+/);
        for (let p of rawParagraphs) {
            p = p.trim();
            if (!p) continue;
            const lines = p.split(/\r?\n/);
            let buf = [];
            const flushBuf = () => {
                if (!buf.length) return;
                const txt = buf.join(" ").trim();
                buf = [];
                if (!txt) return;
                if (/^@@BLK\d+@@$/.test(txt)) {
                    outBlocks.push(blockTokens[Number(txt.match(/^@@BLK(\d+)@@$/)[1])]);
                } else if (txt === "@@BIBLIOGRAPHY_THEBIB@@") {
                    if (theBibMap.size) {
                        const refs = [...theBibMap.entries()].map(([k, v]) => `<li id="ref-${esc(k)}">${formatInline(v.raw)}</li>`);
                        outBlocks.push(`<h3 class="doc-tex-h3" id="sec-refs">References</h3><ol class="doc-tex-refs">${refs.join("")}</ol>`);
                        toc.push({ id: "sec-refs", label: "References" });
                    }
                } else if (txt === "@@BIBLIOGRAPHY_BIB@@") {
                    if (bibMap.size) {
                        const refs = [...bibMap.entries()].map(([k, v]) => `<li id="ref-${esc(k)}">${v.html}</li>`);
                        outBlocks.push(`<h3 class="doc-tex-h3" id="sec-refs">References</h3><ol class="doc-tex-refs">${refs.join("")}</ol>`);
                        toc.push({ id: "sec-refs", label: "References" });
                    }
                } else {
                    outBlocks.push(`<p>${formatInline(txt)}</p>`);
                }
            };

            for (const line of lines) {
                const t = line.trim();
                if (/^@@BLK\d+@@$/.test(t) || t === "@@BIBLIOGRAPHY_THEBIB@@" || t === "@@BIBLIOGRAPHY_BIB@@") {
                    flushBuf();
                    buf.push(t);
                    flushBuf();
                    continue;
                }
                const secM = t.match(/^\\section(\*)?/);
                if (secM) {
                    const arg = readBracedArg(t, secM[0].length);
                    if (arg) {
                        flushBuf();
                        const starred = Boolean(secM[1]);
                        let labelText = formatInline(arg.value);
                        if (!starred) {
                            secNo++;
                            subNo = 0;
                            labelText = `${secNo}. ${labelText}`;
                        }
                        const id = `sec-${toc.length + 1}`;
                        toc.push({ id, label: labelText.replace(/<[^>]+>/g, "") });
                        outBlocks.push(`<h3 class="doc-tex-h3" id="${id}">${labelText}</h3>`);
                        continue;
                    }
                }
                const subM = t.match(/^\\subsection(\*)?/);
                if (subM) {
                    const arg = readBracedArg(t, subM[0].length);
                    if (arg) {
                        flushBuf();
                        const starred = Boolean(subM[1]);
                        let labelText = formatInline(arg.value);
                        if (!starred && secNo > 0) {
                            subNo++;
                            labelText = `${secNo}.${subNo} ${labelText}`;
                        }
                        outBlocks.push(`<h4 class="doc-tex-h4">${labelText}</h4>`);
                        continue;
                    }
                }
                const paraM = t.match(/^\\paragraph/);
                if (paraM) {
                    const arg = readBracedArg(t, paraM[0].length);
                    if (arg) {
                        flushBuf();
                        outBlocks.push(`<h5 class="doc-tex-h5">${formatInline(arg.value)}</h5>`);
                        continue;
                    }
                }
                if (/^\\label\{[^{}]+\}$/.test(t)) {
                    const key = t.slice(7, -1);
                    if (secNo > 0) labels.set(key, String(secNo));
                    continue;
                }
                buf.push(t);
            }
            flushBuf();
        }

        let html = outBlocks.join("\n");
        html = html.replace(/@@REF:([^@]+)@@/g, (_, k) => labels.get(k) || k);
        html = html.replace(/@@BLK(\d+)@@/g, (_, idx) => blockTokens[Number(idx)]);
        return { html, toc };
    }
    async function fetchPdfBlobUrl(pdfMeta) {
        const key = "pdf:" + pdfMeta.rawUrl;
        if (docCache.has(key)) return docCache.get(key);
        if (docInFlight.has(key)) return docInFlight.get(key);

        const promise = (async () => {
            const res = await fetch(pdfMeta.rawUrl);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const buf = await res.arrayBuffer();
            const blob = new Blob([buf], { type: "application/pdf" });
            const blobUrl = URL.createObjectURL(blob);
            docCache.set(key, blobUrl);
            docInFlight.delete(key);
            return blobUrl;
        })().catch((err) => {
            docInFlight.delete(key);
            throw err;
        });

        docInFlight.set(key, promise);
        return promise;
    }

    async function fetchTexArticle(texMeta) {
        const key = "tex:" + (texMeta.rawUrl || texMeta.path);
        if (docCache.has(key)) return docCache.get(key);
        if (docInFlight.has(key)) return docInFlight.get(key);

        const promise = (async () => {
            let tex = texMeta.inlineTex || "";
            let bibText = "";
            if (!tex) {
                const [texRes, bibRes] = await Promise.all([
                    fetch(texMeta.rawUrl),
                    texMeta.bibRawUrl
                        ? fetch(texMeta.bibRawUrl)
                              .then((r) => (r.ok ? r.text() : ""))
                              .catch(() => "")
                        : Promise.resolve(""),
                ]);
                if (!texRes.ok) throw new Error(`HTTP ${texRes.status}`);
                tex = await texRes.text();
                bibText = bibRes;
            }
            const parsed = renderTexToHtml(tex, {
                bibText,
                assetBaseUrl: texMeta.assetBaseUrl || "",
            });
            docCache.set(key, parsed);
            docInFlight.delete(key);
            return parsed;
        })().catch((err) => {
            docInFlight.delete(key);
            throw err;
        });

        docInFlight.set(key, promise);
        return promise;
    }

    function syncDocTabs(mode, doc) {
        const isAbs = mode === "abs";
        docTabAbs.setAttribute("aria-selected", String(isAbs));
        docTabReader.setAttribute("aria-selected", String(!isAbs));
        if (doc.pdf) {
            docTabReader.hidden = false;
            docTabReader.textContent = "PDF";
        } else {
            docTabReader.hidden = true;
        }
    }

    async function renderDocAbs(p, doc) {
        const meta = doc.tex || doc.primary;
        const pdfMeta = doc.pdf;
        const subjects = (p.tags || []).join("; ");
        const reqKey = `${activeDocState.projIdx}:abs`;

        docBody.scrollTop = 0;
        docBody.innerHTML = `
          <div class="doc-abs">
            <div class="doc-abs-main">
              <div class="doc-arxiv-kicker">${esc(meta.category || "Research Project")}</div>
              <h2 class="doc-arxiv-title">${esc(meta.paperTitle || p.title)}</h2>
              <p class="doc-arxiv-authors">${esc(meta.authors || "Pruthviraj Sadhankar")}</p>
              ${meta.affiliation ? `<p class="doc-arxiv-affil">${esc(meta.affiliation)}</p>` : ""}
              <p class="doc-arxiv-date">Date: ${esc(meta.date || p.when)} · Text Source: <code>${esc(meta.path)}</code></p>
              <blockquote class="doc-arxiv-abstract">
                <strong>Abstract:</strong> ${esc(meta.abstract || p.points.join(" "))}
              </blockquote>
              ${subjects ? `<p class="doc-arxiv-subjects"><strong>Subjects:</strong> ${esc(subjects)}</p>` : ""}
              <div class="doc-abs-toc" id="doc-abs-toc" hidden></div>
            </div>
            <aside class="doc-abs-side">
              <div class="doc-access-box">
                <div class="doc-access-head">Access Paper</div>
                ${pdfMeta ? '<button type="button" class="doc-access-primary" id="doc-abs-open-pdf">Open PDF Form →</button>' : ""}
                ${meta.rawUrl ? `<a href="${esc(meta.repoFileUrl || p.url)}" target="_blank" rel="noopener">View TeX Source on GitHub ↗</a>` : ""}
                ${pdfMeta ? `<a href="${esc(pdfMeta.repoFileUrl)}" target="_blank" rel="noopener">View PDF on GitHub ↗</a>` : ""}
                ${pdfMeta ? `<a href="${esc(pdfMeta.rawUrl)}" target="_blank" rel="noopener" download>Download Raw PDF ↗</a>` : ""}
                <a href="${esc(p.url)}" target="_blank" rel="noopener">Project Repository ↗</a>
              </div>
              <div class="doc-access-meta">
                <span>Text / TeX Source</span>
                <code>${esc(meta.path)}</code>
              </div>
            </aside>
          </div>
          <section class="doc-abs-paper" id="doc-abs-paper" aria-label="Full paper text">
            <div class="doc-abs-paper-head">
              <span class="doc-abs-paper-tag">Full Paper · Text</span>
              <span class="doc-abs-paper-path">Rendered from <code>${esc(meta.path)}</code></span>
              ${pdfMeta ? '<button type="button" class="doc-abs-focus-btn" id="doc-abs-focus-pdf">View in PDF Form →</button>' : ""}
            </div>
            <div class="doc-abs-paper-stage" id="doc-abs-paper-stage">
              <div class="doc-loading doc-loading--inline">
                <span class="doc-spinner" aria-hidden="true"></span>
                <p>Loading paper sections from <code>${esc(meta.path)}</code>…</p>
              </div>
            </div>
          </section>
        `;

        const switchToPdf = () => {
            if (!activeDocState || !pdfMeta) return;
            openProjectDoc(activeDocState.projIdx, "pdf");
        };
        $("#doc-abs-open-pdf")?.addEventListener("click", switchToPdf);
        $("#doc-abs-focus-pdf")?.addEventListener("click", switchToPdf);

        const stageEl = $("#doc-abs-paper-stage");
        const tocEl = $("#doc-abs-toc");
        if (!stageEl) return;

        try {
            const parsed = await fetchTexArticle(meta);
            if (!activeDocState || `${activeDocState.projIdx}:${activeDocState.mode}` !== reqKey) return;
            if (tocEl && parsed.toc?.length) {
                tocEl.hidden = false;
                tocEl.innerHTML =
                    '<span class="doc-toc-label">Sections:</span>' +
                    parsed.toc
                        .map((item) => `<button type="button" class="doc-toc-btn" data-doc-jump="${esc(item.id)}">${esc(item.label)}</button>`)
                        .join("");
            }
            stageEl.innerHTML = `<div class="doc-tex-wrap doc-tex-wrap--inline"><article class="doc-tex-article">${parsed.html}</article></div>`;
        } catch (err) {
            if (!activeDocState || `${activeDocState.projIdx}:${activeDocState.mode}` !== reqKey) return;
            stageEl.innerHTML = `
              <div class="doc-error doc-error--inline">
                <p>Unable to load full text sections (${esc(err.message)}).</p>
                <a class="cta-link" href="${esc(meta.repoFileUrl || meta.rawUrl)}" target="_blank" rel="noopener">Open directly on GitHub ↗</a>
              </div>`;
        }
    }

    async function renderDocReader(p, doc) {
        const pdfMeta = doc.pdf;
        if (!pdfMeta) {
            renderDocAbs(p, doc);
            return;
        }
        const reqKey = `${activeDocState.projIdx}:pdf`;
        docBody.scrollTop = 0;

        if (!docCache.has("pdf:" + pdfMeta.rawUrl)) {
            docBody.innerHTML = `
              <div class="doc-loading">
                <span class="doc-spinner" aria-hidden="true"></span>
                <p>Fetching <code>${esc(pdfMeta.path)}</code> from GitHub…</p>
              </div>`;
        }

        try {
            const blobUrl = await fetchPdfBlobUrl(pdfMeta);
            if (!activeDocState || `${activeDocState.projIdx}:${activeDocState.mode}` !== reqKey) return;
            docBody.innerHTML = `<iframe class="doc-pdf-frame" src="${blobUrl}#view=FitH" title="${esc(pdfMeta.paperTitle || p.title)}"></iframe>`;
        } catch (err) {
            if (!activeDocState || activeDocState.mode === "abs") return;
            docBody.innerHTML = `
              <div class="doc-error">
                <p>Unable to load PDF preview (${esc(err.message)}).</p>
                <a class="cta-link" href="${esc(pdfMeta.repoFileUrl || pdfMeta.rawUrl)}" target="_blank" rel="noopener">Open directly on GitHub ↗</a>
              </div>`;
        }
    }

    function openProjectDoc(projIdx, mode = "pdf") {
        const p = PROJECTS[projIdx];
        if (!p || !docModal) return;
        const doc = getProjectDocMeta(p);
        if (!doc) return;

        const normalizedMode = mode === "abs" || !doc.pdf ? "abs" : "pdf";
        const activeMeta = normalizedMode === "abs" ? doc.tex || doc.primary : doc.pdf || doc.primary;
        activeDocState = { projIdx, doc, mode: normalizedMode };

        docBadge.textContent = activeMeta.category || (doc.pdf ? "PDF" : "TeX");
        docTitleEl.textContent = activeMeta.paperTitle || p.title;
        docGithubLink.href = activeMeta.repoFileUrl || p.url;
        const dlMeta = normalizedMode === "pdf" || !activeMeta.rawUrl ? (doc.pdf || activeMeta) : activeMeta;
        docDownloadLink.href = dlMeta.rawUrl || dlMeta.repoFileUrl || p.url;
        docDownloadLink.textContent = dlMeta === doc.pdf ? "Raw PDF ↗" : "Raw TeX ↗";
        syncDocTabs(normalizedMode, doc);

        document.body.classList.add("locked");
        docModal.setAttribute("aria-hidden", "false");
        docModal.classList.add("open");

        if (normalizedMode === "abs") {
            renderDocAbs(p, doc);
        } else {
            renderDocReader(p, doc);
        }
    }

    function closeDocModal() {
        if (!docModal || !docModal.classList.contains("open")) return;
        docModal.classList.remove("open");
        docModal.setAttribute("aria-hidden", "true");
        activeDocState = null;
        if (!$("#viewer")?.classList.contains("open")) {
            document.body.classList.remove("locked");
        }
    }

    docBody?.addEventListener("click", (e) => {
        const jumpBtn = e.target.closest("[data-doc-jump]");
        if (!jumpBtn) return;
        const target = docBody.querySelector("#" + CSS.escape(jumpBtn.dataset.docJump));
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    docTabAbs?.addEventListener("click", () => {
        if (!activeDocState) return;
        openProjectDoc(activeDocState.projIdx, "abs");
    });
    docTabReader?.addEventListener("click", () => {
        if (!activeDocState || !activeDocState.doc.pdf) return;
        openProjectDoc(activeDocState.projIdx, "pdf");
    });
    $("#doc-close")?.addEventListener("click", closeDocModal);
    $("#doc-backdrop")?.addEventListener("click", closeDocModal);

    function handleDocTriggerClick(e) {
        const btn = e.target.closest("[data-doc-idx]");
        if (!btn) return;
        const idx = Number(btn.dataset.docIdx);
        const mode = btn.dataset.docMode || "pdf";
        openProjectDoc(idx, mode);
    }

    /* ---------- view switching & rendering ---------- */

    let activeSheetId = "";
    let arcadeFlipBusy = false;

    function arcadeRealm() {
        return $("#games-view")?.dataset.realm === "quantum" ? "quantum" : "classical";
    }

    function syncArcadeRealmUI() {
        const view = $("#games-view");
        if (!view) return;
        const q = view.dataset.realm === "quantum";
        const lbl = $("#arcade-flip-label");
        if (lbl) lbl.textContent = q ? "Flip Arcade to Standard" : "Flip Arcade to Quantum";
        const kicker = $("#games-kicker");
        if (kicker) {
            kicker.textContent = q
                ? "Quantum Regime Engaged · Based on arXiv:1906.05836 (Cantwell, 2019)"
                : "Classical Arcade · Standard Board & Logic Games";
        }
    }

    const arcadeFlipBtn = $("#arcade-flip-btn");
    if (arcadeFlipBtn) {
        arcadeFlipBtn.addEventListener("click", () => {
            if (arcadeFlipBusy) return;
            arcadeFlipBusy = true;
            const view = $("#games-view");
            const wrap = $("#games-sheet-wrap");
            const next = view.dataset.realm === "quantum" ? "classical" : "quantum";
            wrap.classList.remove("arcade-spin-to-q", "arcade-spin-to-c");
            void wrap.offsetWidth;
            wrap.classList.add(next === "quantum" ? "arcade-spin-to-q" : "arcade-spin-to-c");

            setTimeout(() => {
                view.dataset.realm = next;
                document.body.dataset.arcadeRealm = next;
                syncArcadeRealmUI();
                renderGames(true);
            }, 340);

            setTimeout(() => {
                wrap.classList.remove("arcade-spin-to-q", "arcade-spin-to-c");
                arcadeFlipBusy = false;
            }, 760);
        });
    }

    function renderCrumbs(activeId) {
        $("#crumb-tabs").innerHTML = DISCIPLINES.map(
            (d) => `<a href="#${d.id}" class="${d.id === activeId ? "on" : ""}">${esc(d.roman)} · ${esc(d.name)}</a>`
        ).join("");
    }

    function renderEntry(e) {
        return `
      <article class="entry${e.current ? " is-current" : ""}">
        <div class="when">
          <span>${esc(e.when)}</span>
          ${e.kind ? `<span class="entry-kind">${esc(e.kind)}</span>` : ""}
          ${e.current ? '<span class="current-pill">Current</span>' : ""}
        </div>
        <div>
          <h4>${esc(e.role)}</h4>
          <p class="org">${esc(e.org)}</p>
          ${e.advisor ? `<p class="advisor">${esc(e.advisor)}</p>` : ""}
          <ul>${e.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
        </div>
      </article>`;
    }

    function projectActionButtons(p, projIdx) {
        const doc = getProjectDocMeta(p);
        const parts = [];
        if (doc) {
            if (doc.pdf) {
                parts.push(
                    `<button type="button" class="pub-ext proj-doc-btn" data-doc-idx="${projIdx}" data-doc-mode="pdf">${esc(doc.pdf.label || "Read Paper (PDF)")}</button>`,
                    `<button type="button" class="pub-ext pub-ext--ghost proj-doc-btn" data-doc-idx="${projIdx}" data-doc-mode="abs" title="arXiv-style Abstract &amp; Full Paper Text">abs</button>`
                );
            } else if (doc.tex) {
                parts.push(
                    `<button type="button" class="pub-ext proj-doc-btn" data-doc-idx="${projIdx}" data-doc-mode="abs">${esc(doc.tex.label || "Proposal (TeX)")}</button>`,
                    `<button type="button" class="pub-ext pub-ext--ghost proj-doc-btn" data-doc-idx="${projIdx}" data-doc-mode="abs" title="arXiv-style Abstract &amp; Full Proposal Text">abs</button>`
                );
            }
        }
        if (p.url) {
            parts.push(`<a class="pub-ext pub-ext--ghost" href="${esc(p.url)}" target="_blank" rel="noopener">GitHub ↗</a>`);
        }
        return parts.length ? `<div class="proj-actions">${parts.join("")}</div>` : "";
    }

    function renderProjectEntry(p) {
        const projIdx = PROJECTS.indexOf(p);
        const tagHtml = (p.tags || []).map((t) => `<span class="tag-chip">${esc(t)}</span>`).join("");
        return `
      <article class="entry${p.current ? " is-current" : ""}">
        <div class="when">
          <span>${esc(p.when)}</span>
          ${p.current ? '<span class="current-pill">Current</span>' : ""}
        </div>
        <div>
          <h4>${
              p.url
                  ? `<a class="proj-title-link" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)} <span>↗</span></a>`
                  : esc(p.title)
          }</h4>
          ${tagHtml ? `<div class="tag-row">${tagHtml}</div>` : ""}
          <ul>${p.points.map((pt) => `<li>${esc(pt)}</li>`).join("")}</ul>
          ${projectActionButtons(p, projIdx)}
        </div>
      </article>`;
    }

    function highlightMe(authors) {
        return esc(authors).replace(/Sadhankar, P\./g, '<mark class="me">Sadhankar, P.</mark>');
    }

    function renderCurrently() {
        const body = $("#currently-body");
        if (!body) return;

        const activeSchool = SCHOOLS.find((s) => s.current);
        const activeRoles = RECORD.filter((r) => r.current);
        const activeProjects = PROJECTS.filter((p) => p.current);

        const degreeHtml = activeSchool
            ? `
          <div class="current-degree">
            <div class="current-deg-top">
              <span class="current-pill">Active Degree</span>
              <span class="when-inline">${esc(activeSchool.when)}</span>
            </div>
            <h3>${esc(activeSchool.role)}</h3>
            <p class="org">${esc(activeSchool.org)}</p>
            <ul class="compact-pts">${activeSchool.points.map((pt) => `<li>${esc(pt)}</li>`).join("")}</ul>
          </div>`
            : "";

        const rolesHtml = activeRoles
            .map(
                (r) => `
          <article class="current-card">
            <div class="current-card-meta">
              <span class="current-tag">${esc(r.kind || "Active")}</span>
              <span>${esc(r.when)}</span>
            </div>
            <h4>${esc(r.role)}</h4>
            <p class="org">${esc(r.org)}</p>
            ${r.advisor ? `<p class="advisor">${esc(r.advisor)}</p>` : ""}
            <p class="current-desc">${esc(r.points[0] || "")}</p>
          </article>`
            )
            .join("");

        const projectsHtml = activeProjects
            .map((p) => {
                const projIdx = PROJECTS.indexOf(p);
                return `
          <article class="current-card">
            <div class="current-card-meta">
              <span class="current-tag">Project</span>
              <span>${esc(p.when)}</span>
            </div>
            <h4>${
                p.url
                    ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)} ↗</a>`
                    : esc(p.title)
            }</h4>
            <div class="tag-row">${(p.tags || []).map((t) => `<span class="tag-chip">${esc(t)}</span>`).join("")}</div>
            <p class="current-desc">${esc(p.points[0] || "")}</p>
            ${projectActionButtons(p, projIdx)}
          </article>`;
            })
            .join("");

        body.innerHTML = `
          ${degreeHtml}
          <div class="current-section">
            <div class="branch-head">
              <span class="b-no">01</span>
              <h3>Current Appointments &amp; Leadership</h3>
              <span class="b-count">${activeRoles.length} active</span>
            </div>
            <div class="current-grid">${rolesHtml}</div>
          </div>
          <div class="current-section">
            <div class="branch-head">
              <span class="b-no">02</span>
              <h3>Ongoing Research Projects</h3>
              <span class="b-count">${activeProjects.length} active</span>
            </div>
            <div class="current-grid">${projectsHtml}</div>
          </div>
          <div class="current-cta-row">
            <a class="cta-link" href="#record">Open Full Record, Completed Work &amp; Toolbox →</a>
            <a class="cta-link cta-link--alt" href="#publications">Open ${PUBLICATIONS.length} Publications &amp; Posters →</a>
          </div>
        `;
    }

    $("#currently-body")?.addEventListener("click", handleDocTriggerClick);
    $("#rec-body")?.addEventListener("click", handleDocTriggerClick);

    function renderPublications() {
        if (activeSheetId === "publications" && document.body.dataset.view === "publications") return;
        stopLive();
        activeSheetId = "publications";
        document.body.dataset.view = "publications";
        delete document.body.dataset.arcadeRealm;
        setNav("#publications");

        const profile = DATA.profile || {};
        $("#sheet-name").textContent = "Publications";

        const qCount = PUBLICATIONS.filter((p) => p.tags.includes("quantum")).length;
        const mlCount = PUBLICATIONS.filter((p) => p.tags.includes("ml")).length;
        const firstCount = PUBLICATIONS.filter((p) => p.tags.includes("first-author")).length;
        const awardCount = PUBLICATIONS.filter((p) => p.tags.includes("award")).length;

        $("#pub-rail").innerHTML = `
          <span class="sec-no">CV · Pubs</span>
          <h2>Publications</h2>
          <p>Peer-reviewed journal articles, conference papers, and research posters across hybrid quantum-classical PDE solvers (QSVD/QSVT) and CubeSat telemetry ML.</p>
          ${
              profile.orcidUrl
                  ? `<div class="orcid-box">
                       <span>ORCID</span>
                       <a href="${esc(profile.orcidUrl)}" target="_blank" rel="noopener">${esc(profile.orcid)} ↗</a>
                     </div>`
                  : ""
          }
          <div class="filters" id="pub-filters" role="group" aria-label="Filter publications">
            <button type="button" data-f="all" aria-pressed="true">All (${PUBLICATIONS.length})</button>
            <button type="button" data-f="quantum" aria-pressed="false">Quantum &amp; HPC (${qCount})</button>
            <button type="button" data-f="ml" aria-pressed="false">CubeSat &amp; ML (${mlCount})</button>
            <button type="button" data-f="first-author" aria-pressed="false">First Author (${firstCount})</button>
            <button type="button" data-f="award" aria-pressed="false">Awards (${awardCount})</button>
          </div>
          <p class="more"><a href="#record">View full research record ↗</a></p>
        `;

        $("#pub-body").innerHTML = `
          <div class="pub-list" id="pub-list">
            ${PUBLICATIONS.map((pub, idx) => {
                const isAward = pub.tags.includes("award");
                const isFirst = pub.tags.includes("first-author");
                const badgeClass = isAward ? "pub-badge pub-badge--award" : isFirst ? "pub-badge pub-badge--first" : "pub-badge";
                return `
              <article class="pub-item" data-tags="${esc(pub.tags.join(" "))}">
                <div class="pub-num">${String(idx + 1).padStart(2, "0")}</div>
                <div class="pub-main">
                  <div class="pub-meta">
                    <span class="pub-when">${esc(pub.when)}</span>
                    <span class="pub-kind">${esc(pub.kind)}</span>
                    ${pub.badge ? `<span class="${badgeClass}">${esc(pub.badge)}</span>` : ""}
                  </div>
                  <h3 class="pub-title">${
                      pub.url
                          ? `<a href="${esc(pub.url)}" target="_blank" rel="noopener">${esc(pub.title)} <span>↗</span></a>`
                          : esc(pub.title)
                  }</h3>
                  <p class="pub-authors">${highlightMe(pub.authors)}</p>
                  <p class="pub-venue"><em>${esc(pub.venue)}</em>${pub.location ? ` · ${esc(pub.location)}` : ""}</p>
                  ${
                      pub.url
                          ? `<a class="pub-ext" href="${esc(pub.url)}" target="_blank" rel="noopener">${esc(pub.linkLabel || "View publication")} ↗</a>`
                          : ""
                  }
                </div>
              </article>`;
            }).join("")}
          </div>
        `;

        const pubFilters = $("#pub-filters");
        const pubList = $("#pub-list");
        pubFilters.addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            pubFilters.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
            const f = b.dataset.f;
            pubList.querySelectorAll(".pub-item").forEach((item) => {
                item.hidden = f !== "all" && !item.dataset.tags.split(" ").includes(f);
            });
        });

        document.title = "Publications — Pruthviraj Sadhankar";
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    function renderRecord() {
        if (activeSheetId === "record" && document.body.dataset.view === "record") return;
        stopLive();
        activeSheetId = "record";
        document.body.dataset.view = "record";
        delete document.body.dataset.arcadeRealm;
        setNav("#record");

        const profile = DATA.profile || {};
        $("#sheet-name").textContent = "Record";

        $("#rec-rail").innerHTML = `
          <span class="sec-no">CV</span>
          <h2>Record</h2>
          <p>Research appointments, technical projects, KUbeSat leadership, honors education, and verified tooling.</p>
          <div class="rec-jumps" role="navigation" aria-label="Record sections">
            <button type="button" data-jump="rec-exp">Experience (${RECORD.length})</button>
            <button type="button" data-jump="rec-proj">Projects (${PROJECTS.length})</button>
            <button type="button" data-jump="rec-edu">Education (${SCHOOLS.length})</button>
            <button type="button" data-jump="rec-skills">Toolbox (${TOOLBOX.length})</button>
          </div>
          ${
              profile.orcidUrl
                  ? `<div class="orcid-box">
                       <span>ORCID</span>
                       <a href="${esc(profile.orcidUrl)}" target="_blank" rel="noopener">${esc(profile.orcid)} ↗</a>
                     </div>`
                  : ""
          }
          <p class="more"><a href="#publications">Publications &amp; posters ↗</a></p>
          <p class="more"><a href="#software">Software archive (${SOFTWARE.length} repos) ↗</a></p>
        `;

        $("#rec-body").innerHTML = `
          <section id="rec-exp" class="rec-block">
            <div class="branch-head">
              <span class="b-no">01</span>
              <h3>Research, Leadership &amp; Experience</h3>
              <span class="b-count">${RECORD.length} roles</span>
            </div>
            <div class="entries">${RECORD.map(renderEntry).join("")}</div>
          </section>

          <section id="rec-proj" class="rec-block">
            <div class="branch-head">
              <span class="b-no">02</span>
              <h3>Research Projects</h3>
              <span class="b-count">${PROJECTS.length} projects</span>
            </div>
            <div class="entries">${PROJECTS.map(renderProjectEntry).join("")}</div>
          </section>

          <section id="rec-edu" class="rec-block">
            <div class="branch-head">
              <span class="b-no">03</span>
              <h3>Education &amp; Honors</h3>
              <span class="b-count">${SCHOOLS.length} institutions</span>
            </div>
            <div class="entries">${SCHOOLS.map(renderEntry).join("")}</div>
          </section>

          <section id="rec-skills" class="rec-block">
            <div class="branch-head">
              <span class="b-no">04</span>
              <h3>Technical Skills (Toolbox)</h3>
              <span class="b-count">${TOOLBOX.length} sets</span>
            </div>
            <div class="sets">
              ${TOOLBOX.map(
                  (t) => `
                <div class="set">
                  <span class="lhs">${esc(t.name)}</span> = <span class="brace">{</span>
                  ${t.items.map((i) => `<span class="item">${esc(i)}</span>`).join(", ")}
                  <span class="brace">}</span>
                  <span class="card">|${esc(t.name)}| = ${t.items.length}</span>
                </div>`
              ).join("")}
            </div>
          </section>
        `;

        $("#rec-rail").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-jump]");
            if (!btn) return;
            const target = document.getElementById(btn.dataset.jump);
            if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        });

        document.title = "Record — Pruthviraj Sadhankar";
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    function renderGames(force = false) {
        if (!force && activeSheetId === "games" && document.body.dataset.view === "games") return;
        stopLive();
        activeSheetId = "games";
        document.body.dataset.view = "games";
        const realm = arcadeRealm();
        const isQ = realm === "quantum";
        document.body.dataset.arcadeRealm = realm;
        setNav("#games");
        syncArcadeRealmUI();

        const games = GAMES;
        $("#sheet-name").textContent = "Games";
        $("#games-rail").innerHTML = isQ
            ? `
          <span class="sec-no">Arcade</span>
          <h2>Quantum Games</h2>
          <p>Quantum counterparts derived from Christopher Cantwell's <em>Quantum Chess</em> survey (<a href="https://arxiv.org/abs/1906.05836" target="_blank" rel="noopener">arXiv:1906.05836</a>).</p>
          <code class="eq">U_split = (I ⊗ iSwap) · (√iSwap ⊗ I)  ·  P(i) = |⟨i|ψ⟩|²</code>
          <p class="how">Showing <strong>Quantum Regime</strong> boards. Press <strong>Flip Arcade to Standard</strong> or <kbd>F</kbd> inside any game to return to the regular rules.</p>
          <p class="more"><a href="https://arxiv.org/abs/1906.05836" target="_blank" rel="noopener">Read arXiv:1906.05836 ↗</a></p>
        `
            : `
          <span class="sec-no">Arcade</span>
          <h2>Classic Games</h2>
          <p>Five regular board and logic games — standard Tic-Tac-Toe, Minesweeper, Fox &amp; Hounds, 9×9 Go, and FIDE Chess.</p>
          <code class="eq">Deterministic State  ·  Standard Strategy &amp; Logic Rules</code>
          <p class="how">Hover any plate to play a live classical preview, or click to launch full screen.</p>
        `;

        const platesHtml = games.length
            ? `
            <div class="branch">
              <div class="branch-head">
                <span class="b-no">${isQ ? "Q" : "C"}</span>
                <h3>${isQ ? `arXiv:1906.05836 Quantum Compendium (${games.length} Games)` : `Classical Strategy Compendium (${games.length} Games)`}</h3>
                <span class="b-count">${isQ ? "Quantum Regime" : "Standard Rules"} ⇄</span>
              </div>
              <div class="plates">
                ${games
                    .map((g, i) => {
                        const n = String(i + 1).padStart(2, "0");
                        const style = `--span:${g.span || 6};--ar:${g.ar || "16 / 10"};--dy:${g.dy || 0}px` + (g.start ? `;--start:${g.start}` : "");
                        const poster = isQ ? g.slug : g.classicalPoster || g.slug;
                        const title = isQ ? g.title : g.classicalTitle || g.title;
                        const badgeRef = isQ ? g.ref : g.classicalRef || "Standard";
                        const eq = isQ ? g.eq : g.classicalEq || g.eq;
                        const note = isQ ? g.note : g.classicalNote || g.note;
                        return `
                      <a class="plate game-plate" href="#/${g.slug}" data-slug="${g.slug}" data-embed-realm="${realm}" style="${style}">
                        <div class="mat">
                          <div class="frame">
                            <img src="assets/posters/${poster}.jpg" alt="" />
                            <span class="tag">Game ${n} · ${esc(badgeRef)}</span>
                            <span class="state"><span class="idle">Hover to run</span><span class="run">Live</span></span>
                          </div>
                        </div>
                        <div class="cap">
                          <h4>${esc(title)}</h4>
                          <div class="game-pair-tags">
                            ${isQ ? `<span class="pair-q active-pair">Quantum: ${esc(g.quantumName)}</span>` : `<span class="pair-std active-pair">${esc(g.classicalName)}</span>`}
                          </div>
                          <code class="eq">${esc(eq)}</code>
                          <p>${esc(note)}</p>
                        </div>
                      </a>`;
                    })
                    .join("")}
              </div>
            </div>`
            : `<div class="games-empty"><p>Initializing arXiv:1906.05836 arcade modules — open any title below as they come online.</p></div>`;

        const gameRepos = SOFTWARE.filter((p) => p.tags.includes("games"));
        const repoHtml = gameRepos.length
            ? `
          <div class="sub-software">
            <div class="branch-head">
              <span class="b-no">+</span>
              <h3>Additional Game &amp; Bot Repositories</h3>
              <span class="b-count">${gameRepos.length} repos</span>
            </div>
            <div class="ledger">
              ${gameRepos
                  .map(
                      (p) => `
                <a class="row" href="${esc(p.url)}" target="_blank" rel="noopener">
                  <h4>${esc(p.name)}${p.live ? '<span class="badge">LIVE</span>' : ""}</h4>
                  <span class="txt">${esc(p.text)}</span>
                  <span class="stack">${esc(p.stack)}</span>
                  <span class="go">↗</span>
                </a>`
                  )
                  .join("")}
            </div>
          </div>`
            : "";

        const gBody = $("#games-body");
        gBody.innerHTML = platesHtml + repoHtml;
        wirePlates(gBody);
        document.title = (isQ ? "Quantum Games" : "Classic Games") + " — Pruthviraj Sadhankar";
        if (!force) window.scrollTo({ top: 0, behavior: "instant" });
    }

    function renderSoftware() {
        if (activeSheetId === "software" && document.body.dataset.view === "software") return;
        stopLive();
        activeSheetId = "software";
        document.body.dataset.view = "software";
        delete document.body.dataset.arcadeRealm;
        setNav("#software");

        $("#sheet-name").textContent = "Software";
        $("#soft-rail").innerHTML = `
          <span class="sec-no">Code</span>
          <h2>Software</h2>
          <p>Engineering repositories, quantum tooling, satellite flight code, ML pipelines, and standalone software projects.</p>
          <div class="filters" id="sub-filters" role="group" aria-label="Filter"></div>
          <p class="more"><a href="https://github.com/phsadhankar?tab=repositories" target="_blank" rel="noopener">All on GitHub ↗</a></p>
        `;
        $("#soft-body").innerHTML = `<div class="ledger" id="sub-ledger"></div>`;
        const ledger = $("#sub-ledger");
        ledger.innerHTML = SOFTWARE.map(
            (p) => `
          <a class="row" href="${esc(p.url)}" target="_blank" rel="noopener" data-tags="${p.tags.join(" ")}">
            <h4>${esc(p.name)}${p.live ? '<span class="badge">LIVE</span>' : ""}</h4>
            <span class="txt">${esc(p.text)}</span>
            <span class="stack">${esc(p.stack)}</span>
            <span class="go">↗</span>
          </a>`
        ).join("");

        const filters = $("#sub-filters");
        filters.innerHTML = FILTERS.map(
            ([fid, label], i) => `<button type="button" data-f="${fid}" aria-pressed="${i === 0}">${label}</button>`
        ).join("");
        filters.addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            filters.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
            const f = b.dataset.f;
            ledger.querySelectorAll(".row").forEach((r) => {
                r.hidden = f !== "all" && !r.dataset.tags.split(" ").includes(f);
            });
        });

        document.title = "Software — Pruthviraj Sadhankar";
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    function renderDiscipline(id) {
        if (activeSheetId === id && document.body.dataset.view === "discipline") return;
        stopLive();
        activeSheetId = id;
        document.body.dataset.view = "discipline";
        delete document.body.dataset.arcadeRealm;
        setNav("");
        renderCrumbs(id);

        const d = DISCIPLINES.find((x) => x.id === id);
        if (!d) return;

        $("#sheet-name").textContent = `${d.roman} ${d.name}`;
        $("#sub-rail").innerHTML = `
          <span class="sec-no">§ ${esc(d.roman)}</span>
          <h2>${esc(d.name)}</h2>
          <p>${esc(d.desc)}</p>
          <code class="eq">${esc(d.eq)}</code>
          <p class="how">Hover any plate to run a live preview. Click to open full screen where panels fold or hide with <kbd>H</kbd>.</p>
        `;

        const branchesHtml = d.branches
            .map((b, bi) => {
                const plates = b.sims
                    .map((s) => {
                        const n = String(s.fig).padStart(2, "0");
                        const style =
                            `--span:${s.span};--ar:${s.ar};--dy:${s.dy || 0}px` +
                            (s.start ? `;--start:${s.start}` : "");
                        return `
                  <a class="plate" href="#/${s.slug}" data-slug="${s.slug}" style="${style}">
                    <div class="mat">
                      <div class="frame">
                        <img src="assets/posters/${s.slug}.jpg" alt="" />
                        <span class="tag">Fig. ${n}</span>
                        <span class="state"><span class="idle">Hover to run</span><span class="run">Live</span></span>
                      </div>
                    </div>
                    <div class="cap">
                      <h4>${esc(s.title)}</h4>
                      <code class="eq">${esc(s.eq)}</code>
                      <p>${esc(s.note)}</p>
                    </div>
                  </a>`;
                    })
                    .join("");
                return `
              <div class="branch">
                <div class="branch-head">
                  <span class="b-no">${letters[bi]}</span>
                  <h3>${esc(b.name)}</h3>
                  <span class="b-count">${b.sims.length} figs</span>
                </div>
                <div class="plates">${plates}</div>
              </div>`;
            })
            .join("");

        const relatedSoft = SOFTWARE.filter((p) => p.tags.some((t) => d.softTags.includes(t)));
        const softHtml = relatedSoft.length
            ? `
          <div class="sub-software">
            <div class="branch-head">
              <span class="b-no">+</span>
              <h3>Related code &amp; repositories</h3>
              <span class="b-count">${relatedSoft.length} ${relatedSoft.length === 1 ? "repo" : "repos"}</span>
            </div>
            <div class="ledger">
              ${relatedSoft
                  .map(
                      (p) => `
                <a class="row" href="${esc(p.url)}" target="_blank" rel="noopener">
                  <h4>${esc(p.name)}${p.live ? '<span class="badge">LIVE</span>' : ""}</h4>
                  <span class="txt">${esc(p.text)}</span>
                  <span class="stack">${esc(p.stack)}</span>
                  <span class="go">↗</span>
                </a>`
                  )
                  .join("")}
            </div>
          </div>`
            : "";

        const subBody = $("#sub-body");
        subBody.innerHTML = branchesHtml + softHtml;
        wirePlates(subBody);
        document.title = `${d.name} — Pruthviraj Sadhankar`;
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    function showHome(scrollTarget) {
        stopLive();
        activeSheetId = "";
        document.body.dataset.view = "home";
        delete document.body.dataset.arcadeRealm;
        $("#sheet-name").textContent = "Index";
        document.title = "Pruthviraj Sadhankar";
        if (scrollTarget === "top") {
            setNav("#atlas");
            window.scrollTo({ top: 0, behavior: "instant" });
        } else if (scrollTarget) {
            setNav(scrollTarget === "currently" ? "#atlas" : "#" + scrollTarget);
            const el = document.getElementById(scrollTarget);
            if (el) el.scrollIntoView({ behavior: "smooth" });
        } else {
            setNav("#atlas");
        }
    }

    /* ---------- viewer ---------- */

    const viewer = $("#viewer");
    const vframe = $("#v-frame");
    let current = -1;
    let closeTimer = 0;

    function showSim(i) {
        const s = ALL[(i + ALL.length) % ALL.length];
        current = ALL.indexOf(s);
        const isQ = s.isGame && arcadeRealm() === "quantum";
        const displayTitle = s.isGame && !isQ ? s.classicalTitle || s.title : s.title;
        const displayEq = s.isGame && !isQ ? s.classicalEq || s.eq : s.eq;
        const url = s.isGame ? `pages/${s.slug}.html?realm=${isQ ? "quantum" : "classical"}` : `pages/${s.slug}.html`;
        $("#v-fig").textContent = (s.isGame ? "Game " : "Fig. ") + String(s.fig).padStart(2, "0");
        $("#v-title").textContent = displayTitle;
        $("#v-eq").textContent = displayEq;
        $("#v-open").href = url;
        document.title = displayTitle + " — Pruthviraj Sadhankar";
        vframe.src = url;
    }

    function openViewer(slug) {
        const i = ALL.findIndex((s) => s.slug === slug);
        if (i < 0) return;
        const item = ALL[i];
        if (item.isGame) {
            if (document.body.dataset.view !== "games") renderGames();
        } else if (document.body.dataset.view !== "discipline" && item.section) {
            renderDiscipline(item.section);
        }
        stopLive();
        clearTimeout(closeTimer);
        if (current !== i || !viewer.classList.contains("open")) showSim(i);
        document.body.classList.add("locked");
        viewer.setAttribute("aria-hidden", "false");
        viewer.classList.add("open");
        setTimeout(() => vframe.focus(), 400);
    }

    function closeViewer() {
        if (!viewer.classList.contains("open")) return;
        viewer.classList.remove("open");
        viewer.setAttribute("aria-hidden", "true");
        if (!docModal?.classList.contains("open")) {
            document.body.classList.remove("locked");
        }
        closeTimer = setTimeout(() => {
            vframe.src = "about:blank";
            current = -1;
        }, 700);
    }

    function route() {
        if (!DATA) return;
        const h = location.hash;
        const simMatch = h.match(/^#\/([\w-]+)/);
        if (simMatch) {
            openViewer(simMatch[1]);
            return;
        }
        closeViewer();

        const secId = h.replace(/^#/, "");
        if (secId === "publications") {
            renderPublications();
            return;
        }
        if (secId === "record") {
            renderRecord();
            return;
        }
        if (secId === "software") {
            renderSoftware();
            return;
        }
        if (secId === "games") {
            renderGames();
            return;
        }
        if (DISCIPLINES.some((d) => d.id === secId)) {
            renderDiscipline(secId);
            return;
        }
        showHome(["atlas", "currently", "contact", "top"].includes(secId) ? secId : "");
    }

    function go(step) {
        const curItem = ALL[current];
        const pool = curItem && curItem.isGame ? GAME_LIST : LABS;
        if (!pool.length) return;
        const idx = pool.indexOf(curItem);
        const s = pool[(idx + step + pool.length) % pool.length];
        location.replace("#/" + s.slug);
    }

    $("#v-close").addEventListener("click", () => {
        const sec = ALL[current]?.section || activeSheetId || "atlas";
        history.replaceState(null, "", location.pathname + "#" + sec);
        route();
    });
    $("#v-prev").addEventListener("click", () => go(-1));
    $("#v-next").addEventListener("click", () => go(1));

    function key(k) {
        if (k === "Escape" && docModal?.classList.contains("open")) {
            closeDocModal();
            return;
        }
        if (!viewer.classList.contains("open")) return;
        if (k === "Escape") $("#v-close").click();
        if (k === "ArrowLeft") go(-1);
        if (k === "ArrowRight") go(1);
    }

    document.addEventListener("keydown", (e) => key(e.key));
    window.addEventListener("message", (e) => {
        if (e.data && e.data.type === "sim-key") key(e.data.key);
    });
    window.addEventListener("hashchange", route);

    /* ---------- home nav highlight ---------- */

    const io = new IntersectionObserver(
        (entries) => {
            if (document.body.dataset.view !== "home") return;
            entries.forEach((en) => {
                if (!en.isIntersecting) return;
                const id = en.target.id;
                if (id === "contact") setNav("#contact");
                else if (id === "atlas" || id === "top" || id === "currently") setNav("#atlas");
            });
        },
        { rootMargin: "-40% 0px -55% 0px" }
    );
    document.querySelectorAll(".home-only, .end").forEach((s) => io.observe(s));

    /* ---------- async JSON bootstrap ---------- */

    function hydrateProfile(profile) {
        if (!profile) return;
        const rolesEl = $("#hero-roles");
        if (rolesEl && Array.isArray(profile.heroRoles)) {
            rolesEl.innerHTML = profile.heroRoles.map((r) => esc(r)).join("<br />");
        }
        const givenEl = $("#hero-given");
        if (givenEl && Array.isArray(profile.given)) {
            givenEl.innerHTML = profile.given.map((g) => `<li>${esc(g)}</li>`).join("");
        }
        const ansEl = $("#hero-answer");
        if (ansEl && profile.email) {
            ansEl.textContent = profile.email;
            ansEl.href = "mailto:" + profile.email;
        }
    }

    async function init() {
        try {
            const res = await fetch("./data/portfolio.json");
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            DATA = await res.json();
        } catch (err) {
            console.error("Failed to load portfolio.json:", err);
            const cur = $("#currently-body");
            if (cur) {
                cur.innerHTML = `<div class="games-empty"><p>Unable to load <code>data/portfolio.json</code> (${esc(err.message)}). Serve the portfolio over HTTP/HTTPS rather than opening as a raw <code>file://</code> URL.</p></div>`;
            }
            return;
        }

        DISCIPLINES = DATA.disciplines || [];
        PUBLICATIONS = DATA.publications || [];
        RECORD = DATA.record || [];
        PROJECTS = DATA.projects || [];
        SCHOOLS = DATA.schools || [];
        TOOLBOX = DATA.toolbox || [];
        SOFTWARE = DATA.software || [];
        FILTERS = DATA.filters || [];
        GAMES = DATA.games || [];

        let fig = 0;
        DISCIPLINES.forEach((d) => {
            d.totalSims = 0;
            d.branches.forEach((b) => {
                b.sims.forEach((s) => {
                    s.fig = ++fig;
                    s.section = d.id;
                    s.isGame = false;
                    d.totalSims++;
                    ALL.push(s);
                    LABS.push(s);
                });
            });
        });

        GAMES.forEach((g, idx) => {
            g.fig = idx + 1;
            g.section = "games";
            g.isGame = true;
            ALL.push(g);
            GAME_LIST.push(g);
        });

        hydrateProfile(DATA.profile);

        const atlasGrid = $("#atlas-grid");
        if (atlasGrid) {
            atlasGrid.innerHTML = DISCIPLINES.map(
                (d) => `
          <a class="basin" href="#${d.id}" data-discipline="${d.id}" data-hot>
            <span class="basin-meta"><span class="sym">${esc(d.roman)} · ${esc(d.sym)}</span><span>${String(d.totalSims).padStart(2, "0")} labs</span></span>
            <h3>${esc(d.name)}</h3>
            <p>${esc(d.tagline)}</p>
            <span class="basin-go">Enter sheet →</span>
          </a>`
            ).join("");
        }

        renderCurrently();
        window.dispatchEvent(new CustomEvent("portfolio:ready"));
        if (typeof window.initAtlasBasins === "function") window.initAtlasBasins();
        route();
    }

    init();
})();
