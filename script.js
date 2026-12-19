"use strict";

/* WikiQuest — vanilla JS Wikipedia search.
   - Uses the real Wikipedia API (CORS-enabled via origin=*)
   - Debounced live search, with in-flight requests cancelled (AbortController)
     so a slow old response can never overwrite a newer one
   - Snippets are rendered safely: Wikipedia returns HTML, so it is parsed
     into text nodes and only the match highlights are kept (no innerHTML) */

const API = "https://en.wikipedia.org/w/api.php";
const RESULT_LIMIT = 20;
const DEBOUNCE_MS = 350;
const RECENT_KEY = "wikiquest:recent";
const THEME_KEY = "wikiquest:theme";
const MAX_RECENT = 6;

const $ = (id) => document.getElementById(id);
const els = {
  form: $("searchForm"),
  input: $("searchInput"),
  results: $("searchResults"),
  status: $("statusText"),
  spinner: $("spinner"),
  clear: $("clearButton"),
  recentWrap: $("recentWrap"),
  recentList: $("recentList"),
  clearRecent: $("clearRecent"),
  themeToggle: $("themeToggle"),
  themeIcon: $("themeIcon"),
};

let debounceTimer = 0;
let controller = null;

/* ---------- storage helpers (never throw on corrupt / blocked storage) ---------- */
function readJSON(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — feature degrades silently */
  }
}

/* ---------- theme ---------- */
const MOON = "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z";
const SUN =
  "M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z";

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  els.themeIcon.setAttribute("d", theme === "dark" ? SUN : MOON);
  els.themeToggle.setAttribute(
    "aria-label",
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
  );
}

applyTheme(
  readJSON(THEME_KEY, null) ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
);

els.themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  writeJSON(THEME_KEY, next);
});

/* ---------- rendering ---------- */
function setStatus(message) {
  els.status.textContent = message;
}

function setLoading(isLoading) {
  els.spinner.hidden = !isLoading;
  els.results.setAttribute("aria-busy", String(isLoading));
}

/** Wikipedia snippets contain <span class="searchmatch">…</span> and HTML
 *  entities. Parse in an inert document and rebuild with text nodes only. */
function appendSnippet(parent, html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.body.childNodes.forEach((node) => {
    const isMatch = node.nodeType === 1 && node.classList.contains("searchmatch");
    if (isMatch) {
      const mark = document.createElement("mark");
      mark.textContent = node.textContent;
      parent.appendChild(mark);
    } else {
      parent.appendChild(document.createTextNode(node.textContent));
    }
  });
  parent.appendChild(document.createTextNode("…"));
}

function renderResult(item) {
  const url = `https://en.wikipedia.org/?curid=${item.pageid}`;

  const card = document.createElement("article");
  card.className = "result";

  const title = document.createElement("a");
  title.className = "result-title";
  title.href = url;
  title.target = "_blank";
  title.rel = "noopener noreferrer";
  title.textContent = item.title;

  const meta = document.createElement("p");
  meta.className = "result-meta";
  const words = item.wordcount ? `${item.wordcount.toLocaleString()} words` : "";
  meta.textContent = ["en.wikipedia.org", words].filter(Boolean).join(" · ");

  const snippet = document.createElement("p");
  snippet.className = "result-snippet";
  appendSnippet(snippet, item.snippet || "");

  card.append(title, meta, snippet);
  return card;
}

function renderMessage(message, actionLabel, onAction) {
  const box = document.createElement("div");
  box.className = "empty";
  const text = document.createElement("p");
  text.textContent = message;
  box.appendChild(text);
  if (actionLabel) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link-btn";
    button.textContent = actionLabel;
    button.addEventListener("click", onAction);
    box.appendChild(button);
  }
  els.results.replaceChildren(box);
}

function renderSkeletons() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 4; i += 1) {
    const sk = document.createElement("div");
    sk.className = "result skeleton";
    sk.setAttribute("aria-hidden", "true");
    sk.innerHTML = "<i></i><i></i><i></i>";
    frag.appendChild(sk);
  }
  els.results.replaceChildren(frag);
}

/* ---------- recent searches ---------- */
function renderRecent() {
  const recent = readJSON(RECENT_KEY, []);
  els.recentWrap.hidden = recent.length === 0;
  els.recentList.replaceChildren(
    ...recent.map((term) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.textContent = term;
      button.addEventListener("click", () => {
        els.input.value = term;
        syncClearButton();
        search(term);
      });
      li.appendChild(button);
      return li;
    })
  );
}

function rememberSearch(term) {
  const recent = readJSON(RECENT_KEY, []).filter(
    (item) => item.toLowerCase() !== term.toLowerCase()
  );
  recent.unshift(term);
  writeJSON(RECENT_KEY, recent.slice(0, MAX_RECENT));
  renderRecent();
}

/* ---------- search ---------- */
async function fetchResults(query, signal) {
  const params = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: String(RESULT_LIMIT),
    srprop: "snippet|wordcount",
    format: "json",
    origin: "*",
  });
  const response = await fetch(`${API}?${params}`, { signal });
  if (!response.ok) throw new Error(`Wikipedia responded with ${response.status}`);
  const data = await response.json();
  return data?.query?.search ?? [];
}

async function search(rawQuery) {
  const query = rawQuery.trim();
  if (controller) controller.abort();

  if (!query) {
    setLoading(false);
    els.results.replaceChildren();
    setStatus("Type to begin searching.");
    return;
  }

  controller = new AbortController();
  const { signal } = controller;

  setLoading(true);
  setStatus(`Searching for “${query}”…`);
  renderSkeletons();

  try {
    const items = await fetchResults(query, signal);
    if (!items.length) {
      renderMessage("No results found. Try a different keyword.");
      setStatus(`No results for “${query}”.`);
    } else {
      els.results.replaceChildren(...items.map(renderResult));
      setStatus(`Showing ${items.length} result${items.length === 1 ? "" : "s"} for “${query}”.`);
      rememberSearch(query);
    }
    setLoading(false);
  } catch (error) {
    if (error.name === "AbortError") return; // superseded by a newer search
    setLoading(false);
    renderMessage("Couldn't reach Wikipedia. Check your connection and try again.", "Retry", () =>
      search(query)
    );
    setStatus("Something went wrong.");
  }
}

/* ---------- wiring ---------- */
function syncClearButton() {
  els.clear.hidden = els.input.value.length === 0;
}

els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  search(els.input.value);
});

els.input.addEventListener("input", () => {
  syncClearButton();
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => search(els.input.value), DEBOUNCE_MS);
});

els.clear.addEventListener("click", () => {
  els.input.value = "";
  syncClearButton();
  clearTimeout(debounceTimer);
  search("");
  els.input.focus();
});

els.clearRecent.addEventListener("click", () => {
  writeJSON(RECENT_KEY, []);
  renderRecent();
});

/* "/" focuses search, Escape clears it — unless the user is already typing elsewhere. */
document.addEventListener("keydown", (event) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (event.key === "/" && !typing) {
    event.preventDefault();
    els.input.focus();
  } else if (event.key === "Escape" && document.activeElement === els.input) {
    els.clear.click();
  }
});

document.querySelectorAll("[data-term]").forEach((button) =>
  button.addEventListener("click", () => {
    els.input.value = button.dataset.term;
    syncClearButton();
    clearTimeout(debounceTimer);
    search(button.dataset.term);
  })
);

renderRecent();
