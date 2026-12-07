/** Shared by the game and nonce-protected Worker pages. Fonts are hosted with Pages. */
export function brandStyles(fontBase: string): string {
  return `
@font-face {
  font-family: 'Red Hat Display'; font-style: normal; font-weight: 300 900; font-display: swap;
  src: url(${JSON.stringify(`${fontBase}red-hat-display-vf.woff2`)}) format('woff2');
}
@font-face {
  font-family: 'Red Hat Text'; font-style: normal; font-weight: 300 700; font-display: swap;
  src: url(${JSON.stringify(`${fontBase}red-hat-text-vf.woff2`)}) format('woff2');
}
:root {
  --font-body: 'Red Hat Text', 'Noto Sans', system-ui, sans-serif;
  --font-heading: 'Red Hat Display', 'Noto Sans', system-ui, sans-serif;
  color-scheme: dark;
  --bg: #151515;
  --panel: #1f1f1f;
  --raised: #292929;
  --inset: #151515;
  --fg: #f2f2f2;
  --muted: #c7c7c7;
  --line: #383838;
  --control-border: #8c8c8c;
  --brand: #ee0000;
  --brand-hover: #a60000;
  --brand-ink: #ffffff;
  --brand-soft: #3f0000;
  --accent: #f56e6e;
  --link: #92c5f9;
  --focus: #92c5f9;
  --green: #afdc8f;
  --green-ink: #151515;
  --food: #9ad8d8;
  --wood: #c7c7c7;
  --stone: #f2f2f2;
  --knowledge: #b6a6e9;
  --warn: #ffe072;
  --danger: #f89b78;
  --shadow: 0 2px 8px #00000026;
}
:root[data-theme=light] {
  color-scheme: light;
  --bg: #f2f2f2;
  --panel: #ffffff;
  --raised: #f2f2f2;
  --inset: #f2f2f2;
  --fg: #151515;
  --muted: #4d4d4d;
  --line: #c7c7c7;
  --control-border: #707070;
  --brand-soft: #fef0f0;
  --accent: #a60000;
  --link: #0066cc;
  --focus: #0066cc;
  --green: #3d7317;
  --green-ink: #ffffff;
  --food: #147878;
  --wood: #4d4d4d;
  --stone: #4d4d4d;
  --knowledge: #5e40be;
  --warn: #73480b;
  --danger: #b1380b;
  --shadow: 0 2px 8px #0000000a;
}`;
}
