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
        if (p?.pdf) return { type: "pdf", meta: p.pdf };
        if (p?.tex) return { type: "tex", meta: p.tex };
        return null;
    }

    function renderTexToHtml(tex) {
        const cleanMath = (s) =>
            s
                .replace(/\\rightarrow/g, "→")
                .replace(/\\in/g, "∈")
                .replace(/\\ge/g, "≥")
                .replace(/\\le/g, "≤")
                .replace(/\$([^$]+)\$/g, "<code>$1</code>");

        const formatInline = (raw) => {
            let s = esc(raw);
            s = s.replace(/\\textbf\{([^{}]+)\}/g, "<strong>$1</strong>");
            s = s.replace(/\\(?:textit|emph)\{([^{}]+)\}/g, "<em>$1</em>");
            s = s.replace(/\\texttt\{([^{}]+)\}/g, "<code>$1</code>");
            s = cleanMath(s);
            s = s.replace(/\\\\/g, "<br />");
            return s;
        };

        const bodyMatch = tex.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
        let body = bodyMatch ? bodyMatch[1] : tex;
        body = body.replace(/\\title\{[^{}]*\}/g, "").replace(/\\date\{[^{}]*\}/g, "").replace(/\\maketitle/g, "");

        const blocks = [];
        const lines = body.split(/\r?\n/);
        let para = [];
        let inList = false;
        let inCenter = false;

        const flushPara = () => {
            if (!para.length) return;
            const joined = para.join(" ").trim();
            if (joined) blocks.push(`<p>${formatInline(joined)}</p>`);
            para = [];
        };

        lines.forEach((line) => {
            const t = line.trim();
            const sec = t.match(/^\\section\*?\{(.+)\}$/);
            const sub = t.match(/^\\subsection\*?\{(.+)\}$/);
            if (sec) {
                flushPara();
                blocks.push(`<h3>${formatInline(sec[1])}</h3>`);
                return;
            }
            if (sub) {
                flushPara();
                blocks.push(`<h4>${formatInline(sub[1])}</h4>`);
                return;
            }
            if (t === "\\begin{itemize}") {
                flushPara();
                inList = true;
                blocks.push("<ul>");
                return;
            }
            if (t === "\\end{itemize}") {
                flushPara();
                inList = false;
                blocks.push("</ul>");
                return;
            }
            if (inList && t.startsWith("\\item")) {
                blocks.push(`<li>${formatInline(t.replace(/^\\item\s*/, ""))}</li>`);
                return;
            }
            if (t === "\\begin{center}") {
                flushPara();
                inCenter = true;
                blocks.push('<div class="doc-tex-center">');
                return;
            }
            if (t === "\\end{center}") {
                flushPara();
                inCenter = false;
                blocks.push("</div>");
                return;
            }
            if (inCenter) {
                if (t) blocks.push(`<span>${formatInline(t)}</span>`);
                return;
            }
            if (!t) {
                flushPara();
                return;
            }
            para.push(t);
        });
        flushPara();
        return blocks.join("\n");
    }

    function syncDocTabs(mode, docType) {
        const isAbs = mode === "abs";
        docTabAbs.setAttribute("aria-selected", String(isAbs));
        docTabReader.setAttribute("aria-selected", String(!isAbs));
        docTabReader.textContent = docType === "pdf" ? "PDF" : "Proposal (TeX)";
    }

    async function fetchDocPayload(doc) {
        const { type, meta } = doc;
        if (docCache.has(meta.rawUrl)) return docCache.get(meta.rawUrl);
        if (docInFlight.has(meta.rawUrl)) return docInFlight.get(meta.rawUrl);

        const promise = (async () => {
            const res = await fetch(meta.rawUrl);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            let payload;
            if (type === "pdf") {
                const buf = await res.arrayBuffer();
                const blob = new Blob([buf], { type: "application/pdf" });
                payload = URL.createObjectURL(blob);
            } else {
                const tex = await res.text();
                payload = renderTexToHtml(tex);
            }
            docCache.set(meta.rawUrl, payload);
            docInFlight.delete(meta.rawUrl);
            return payload;
        })().catch((err) => {
            docInFlight.delete(meta.rawUrl);
            throw err;
        });

        docInFlight.set(meta.rawUrl, promise);
        return promise;
    }

    function mountInlinePaper(stageEl, p, doc, payload) {
        const { type, meta } = doc;
        if (type === "pdf") {
            stageEl.innerHTML = `<iframe class="doc-pdf-frame doc-pdf-frame--inline" src="${payload}#view=FitH" title="${esc(meta.paperTitle || p.title)}"></iframe>`;
        } else {
            stageEl.innerHTML = `<div class="doc-tex-wrap doc-tex-wrap--inline"><div class="doc-tex-note">Rendered live from <code>${esc(meta.path)}</code> in <a href="${esc(meta.repoFileUrl)}" target="_blank" rel="noopener">GitHub repository ↗</a></div><article class="doc-tex-article">${payload}</article></div>`;
        }
    }

    async function renderDocAbs(p, doc) {
        const { type, meta } = doc;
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
              <p class="doc-arxiv-date">Date: ${esc(meta.date || p.when)} · Source: <code>${esc(meta.path)}</code></p>
              <blockquote class="doc-arxiv-abstract">
                <strong>Abstract:</strong> ${esc(meta.abstract || p.points.join(" "))}
              </blockquote>
              ${subjects ? `<p class="doc-arxiv-subjects"><strong>Subjects:</strong> ${esc(subjects)}</p>` : ""}
            </div>
            <aside class="doc-abs-side">
              <div class="doc-access-box">
                <div class="doc-access-head">Access Paper</div>
                <button type="button" class="doc-access-primary" id="doc-abs-jump-paper">
                  ${type === "pdf" ? "Read Full Paper Below ↓" : "Read Full Proposal Below ↓"}
                </button>
                <button type="button" class="doc-access-secondary" id="doc-abs-open-reader">
                  ${type === "pdf" ? "Full-Screen PDF View →" : "Full-Screen TeX View →"}
                </button>
                <a href="${esc(meta.repoFileUrl || p.url)}" target="_blank" rel="noopener">View File on GitHub ↗</a>
                ${type === "pdf" ? `<a href="${esc(meta.rawUrl)}" target="_blank" rel="noopener" download>Download Raw PDF ↗</a>` : ""}
                <a href="${esc(p.url)}" target="_blank" rel="noopener">Project Repository ↗</a>
              </div>
              <div class="doc-access-meta">
                <span>Repository Path</span>
                <code>${esc(meta.path)}</code>
              </div>
            </aside>
          </div>
          <section class="doc-abs-paper" id="doc-abs-paper" aria-label="Full paper document">
            <div class="doc-abs-paper-head">
              <span class="doc-abs-paper-tag">${type === "pdf" ? "Full Paper · PDF" : "Full Proposal · TeX"}</span>
              <span class="doc-abs-paper-path"><code>${esc(meta.path)}</code></span>
              <button type="button" class="doc-abs-focus-btn" id="doc-abs-focus-btn">Focus Full-Screen ↗</button>
            </div>
            <div class="doc-abs-paper-stage" id="doc-abs-paper-stage">
              <div class="doc-loading doc-loading--inline">
                <span class="doc-spinner" aria-hidden="true"></span>
                <p>Fetching <code>${esc(meta.path)}</code> from GitHub…</p>
              </div>
            </div>
          </section>
        `;

        $("#doc-abs-jump-paper")?.addEventListener("click", () => {
            $("#doc-abs-paper")?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        const openFullReader = () => {
            if (!activeDocState) return;
            openProjectDoc(activeDocState.projIdx, type === "pdf" ? "pdf" : "reader");
        };
        $("#doc-abs-open-reader")?.addEventListener("click", openFullReader);
        $("#doc-abs-focus-btn")?.addEventListener("click", openFullReader);

        const stageEl = $("#doc-abs-paper-stage");
        if (!stageEl) return;

        try {
            const payload = await fetchDocPayload(doc);
            if (!activeDocState || `${activeDocState.projIdx}:${activeDocState.mode}` !== reqKey) return;
            mountInlinePaper(stageEl, p, doc, payload);
        } catch (err) {
            if (!activeDocState || `${activeDocState.projIdx}:${activeDocState.mode}` !== reqKey) return;
            stageEl.innerHTML = `
              <div class="doc-error doc-error--inline">
                <p>Unable to load inline preview (${esc(err.message)}).</p>
                <a class="cta-link" href="${esc(meta.repoFileUrl || meta.rawUrl)}" target="_blank" rel="noopener">Open directly on GitHub ↗</a>
              </div>`;
        }
    }

    async function renderDocReader(p, doc) {
        const { type, meta } = doc;
        const reqKey = `${activeDocState.projIdx}:${type}`;
        docBody.scrollTop = 0;

        if (!docCache.has(meta.rawUrl)) {
            docBody.innerHTML = `
              <div class="doc-loading">
                <span class="doc-spinner" aria-hidden="true"></span>
                <p>Fetching <code>${esc(meta.path)}</code> from GitHub…</p>
              </div>`;
        }

        try {
            const payload = await fetchDocPayload(doc);
            if (!activeDocState || `${activeDocState.projIdx}:${activeDocState.doc.type}` !== reqKey || activeDocState.mode === "abs") return;
            if (type === "pdf") {
                docBody.innerHTML = `<iframe class="doc-pdf-frame" src="${payload}#view=FitH" title="${esc(meta.paperTitle || p.title)}"></iframe>`;
            } else {
                docBody.innerHTML = `<div class="doc-tex-wrap"><div class="doc-tex-note">Rendered live from <code>${esc(meta.path)}</code> in <a href="${esc(meta.repoFileUrl)}" target="_blank" rel="noopener">GitHub repository ↗</a></div><article class="doc-tex-article">${payload}</article></div>`;
            }
        } catch (err) {
            if (!activeDocState || activeDocState.mode === "abs") return;
            docBody.innerHTML = `
              <div class="doc-error">
                <p>Unable to load inline preview (${esc(err.message)}).</p>
                <a class="cta-link" href="${esc(meta.repoFileUrl || meta.rawUrl)}" target="_blank" rel="noopener">Open directly on GitHub ↗</a>
              </div>`;
        }
    }

    function openProjectDoc(projIdx, mode = "pdf") {
        const p = PROJECTS[projIdx];
        if (!p || !docModal) return;
        const doc = getProjectDocMeta(p);
        if (!doc) return;

        const normalizedMode = mode === "abs" ? "abs" : doc.type === "pdf" ? "pdf" : "reader";
        activeDocState = { projIdx, doc, mode: normalizedMode };

        docBadge.textContent = doc.meta.category || (doc.type === "pdf" ? "PDF" : "TeX");
        docTitleEl.textContent = doc.meta.paperTitle || p.title;
        docGithubLink.href = doc.meta.repoFileUrl || p.url;
        docDownloadLink.href = doc.meta.rawUrl;
        docDownloadLink.textContent = doc.type === "pdf" ? "Raw PDF ↗" : "Raw TeX ↗";
        syncDocTabs(normalizedMode, doc.type);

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

    docTabAbs?.addEventListener("click", () => {
        if (!activeDocState) return;
        openProjectDoc(activeDocState.projIdx, "abs");
    });
    docTabReader?.addEventListener("click", () => {
        if (!activeDocState) return;
        openProjectDoc(activeDocState.projIdx, activeDocState.doc.type === "pdf" ? "pdf" : "reader");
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
            const readerMode = doc.type === "pdf" ? "pdf" : "reader";
            parts.push(
                `<button type="button" class="pub-ext proj-doc-btn" data-doc-idx="${projIdx}" data-doc-mode="${readerMode}">${esc(doc.meta.label || (doc.type === "pdf" ? "Read Paper (PDF)" : "Proposal (TeX)"))}</button>`,
                `<button type="button" class="pub-ext pub-ext--ghost proj-doc-btn" data-doc-idx="${projIdx}" data-doc-mode="abs" title="arXiv-style Abstract &amp; Metadata">abs</button>`
            );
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
