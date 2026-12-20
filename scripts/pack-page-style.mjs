// The pack page's look (#718): tokens first, dark by default with the values of packages/ui's
// default theme, light when the reader's system asks for it. One column that reads at 390 px;
// wide tables scroll inside their box instead of widening the page.
export const PAGE_CSS = `
:root {
  color-scheme: dark light;
  --lanstage-page-background: #0f172a;
  --lanstage-page-surface: #1e293b;
  --lanstage-page-border: #334155;
  --lanstage-page-text: #f8fafc;
  --lanstage-page-muted: #94a3b8;
  --lanstage-page-link: #93c5fd;
  --lanstage-page-accent: #f59e0b;
  --lanstage-page-font: system-ui, sans-serif;
  --lanstage-page-mono: ui-monospace, monospace;
  --lanstage-page-gap: 1rem;
  --lanstage-page-radius: 0.5rem;
}
@media (prefers-color-scheme: light) {
  :root {
    --lanstage-page-background: #f8fafc;
    --lanstage-page-surface: #ffffff;
    --lanstage-page-border: #cbd5e1;
    --lanstage-page-text: #0f172a;
    --lanstage-page-muted: #475569;
    --lanstage-page-link: #1d4ed8;
    --lanstage-page-accent: #b45309;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--lanstage-page-background);
  color: var(--lanstage-page-text);
  font: 1rem/1.55 var(--lanstage-page-font);
}
main { max-width: 80rem; margin: 0 auto; padding: var(--lanstage-page-gap); }
@media (min-width: 48rem) { main { padding: calc(var(--lanstage-page-gap) * 2); } }
h1 { font-size: clamp(1.6rem, 4vw, 2.4rem); line-height: 1.2; margin: 0 0 var(--lanstage-page-gap); }
h2 { margin-top: 2.5rem; padding-top: 0.5rem; border-top: 1px solid var(--lanstage-page-border); }
h2, h3, h4 { line-height: 1.25; scroll-margin-top: var(--lanstage-page-gap); }
figure { scroll-margin-top: var(--lanstage-page-gap); }
a { color: var(--lanstage-page-link); overflow-wrap: anywhere; }
p, li { max-width: 75ch; }
code { font-family: var(--lanstage-page-mono); font-size: 0.9em; background: var(--lanstage-page-surface); padding: 0.1em 0.3em; border-radius: 0.25rem; overflow-wrap: anywhere; }
pre { background: var(--lanstage-page-surface); padding: var(--lanstage-page-gap); border-radius: var(--lanstage-page-radius); overflow-x: auto; }
pre code { padding: 0; background: none; }
blockquote { margin: var(--lanstage-page-gap) 0; padding: 0 var(--lanstage-page-gap); border-left: 4px solid var(--lanstage-page-accent); color: var(--lanstage-page-muted); }
hr { border: 0; border-top: 1px solid var(--lanstage-page-border); }
img { max-width: 100%; height: auto; }
.table { overflow-x: auto; margin: var(--lanstage-page-gap) 0; }
table { border-collapse: collapse; min-width: 100%; }
th, td { border: 1px solid var(--lanstage-page-border); padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
th { background: var(--lanstage-page-surface); }
td img { width: 100%; min-width: 12rem; }
nav, .verdict { background: var(--lanstage-page-surface); border-radius: var(--lanstage-page-radius); padding: var(--lanstage-page-gap); margin: var(--lanstage-page-gap) 0; }
.verdict { border-left: 4px solid var(--lanstage-page-accent); }
.verdict > :first-child { margin-top: 0; }
.verdict > :last-child { margin-bottom: 0; }
.nav-title { margin: 0; font-weight: 700; }
nav ol { margin: 0.5rem 0 0; padding-left: 1.4rem; }
nav ul { padding-left: 1.2rem; font-size: 0.95em; }
.sheets figure { margin: 2rem 0; }
.sheets img { display: block; width: 100%; border: 1px solid var(--lanstage-page-border); border-radius: var(--lanstage-page-radius); }
figcaption { margin-top: 0.5rem; color: var(--lanstage-page-muted); }
.sheet-link { font-weight: 600; }
`;
