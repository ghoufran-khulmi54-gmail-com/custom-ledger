import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync,existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../",import.meta.url));
const tokens = JSON.parse(readFileSync(path.join(root,"tokens.json"),"utf8"));
const luminance = hex => {
  const channels = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
    .map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  return channels.reduce((sum,c,i) => sum + c * [.2126,.7152,.0722][i],0);
};
function ratio(a,b) {
  const [low,high] = [a,b].map(luminance).sort((a,b) => a-b);
  return (high+.05)/(low+.05);
}
test("all standard roles exist in both themes, with readable foregrounds",() => {
  const keys = Object.keys(tokens.color.light).sort();
  assert.equal(keys.length,32);
  assert.deepEqual(Object.keys(tokens.color.dark).sort(),keys);
  for (const mode of ["light","dark"]) {
    const colors = tokens.color[mode];
    for (const token of Object.values(colors)) assert.match(token.$value,/^#[0-9a-f]{6}$/i);
    for (const [fg,bg] of [["foreground","background"],["cardForeground","card"],["popoverForeground","popover"],
      ["primaryForeground","primary"],["secondaryForeground","secondary"],["mutedForeground","muted"],
      ["accentForeground","accent"],["destructiveForeground","destructive"],["sidebarForeground","sidebar"],
      ["sidebarPrimaryForeground","sidebarPrimary"],["sidebarAccentForeground","sidebarAccent"]]) {
      assert.ok(ratio(colors[fg].$value,colors[bg].$value) >= 4.5,`${mode} ${fg} AA contrast`);
    }
    assert.ok(ratio(colors.input.$value,colors.card.$value) >= 3,`${mode} control border contrast`);
  }
});
test("all nine source families have exactly one story and reference for every implemented family",() => {
  const families = readdirSync(path.join(root,"src/components/ui")).map(file => path.basename(file,".tsx")).sort();
  assert.deepEqual(families,["badge","button","card","dialog","empty-state","field","navigation","table","toast"]);
  const stories = readdirSync(path.join(root,"src/preview/demos")).map(file => path.basename(file,".tsx")).sort();
  assert.deepEqual(stories,families);
  for (const family of families) assert.ok(existsSync(path.join(root,`docs/references/components/${family}.md`)));
});
test("retained brand SVG is static and the package has no application imports",() => {
  const mark = readFileSync(path.join(root,"public/brand-mark.svg"),"utf8");
  assert.doesNotMatch(mark,/<script|foreignObject|\bon\w+=|(?:xlink:)?href=/i);
  const source = path.join(root,"src");
  function walk(dir) {
    return readdirSync(dir,{withFileTypes:true}).flatMap(entry => entry.isDirectory() ? walk(path.join(dir,entry.name)) : [path.join(dir,entry.name)]);
  }
  for (const file of walk(source).filter(file => file.endsWith(".tsx"))) {
    assert.doesNotMatch(readFileSync(file,"utf8"),/from\s+["'][^"']*(?:gomrok-commission-desk|supabase)/);
  }
});

test("native CSS export is generated plain CSS with source-class aliases",() => {
  const pkg = JSON.parse(readFileSync(path.join(root,"package.json"),"utf8"));
  assert.equal(pkg.exports["./native.css"],"./src/native.css");
  assert.equal(pkg.exports["./native-theme.css"],"./src/native-theme.css");
  const css = readFileSync(path.join(root,"src/native.css"),"utf8");
  assert.doesNotMatch(css,/@tailwind|@apply|@theme|@plugin|@source|@custom-variant|@import "/);
  assert.doesNotMatch(css,/__DS_/);
  for (const selector of [".btn.btn-primary",".form-input",".kpi-card",".records-table",".modal-overlay.open",
    ".modal-content",".modal-body",".modal-footer",".workspace-navigation .btn[aria-current=\"page\"]",
    ".toast.toast-error",".toast-container",".empty-state-title",".sync-badge",".table-container"]) {
    assert.ok(css.includes(selector),`native.css aliases ${selector}`);
  }
  const theme = readFileSync(path.join(root,"src/native-theme.css"),"utf8");
  assert.match(theme,/--primary:/);
  assert.doesNotMatch(theme,/\.btn/);
  for (const [mode,key] of [["light","primary"]]) assert.ok(css.includes("--primary:"),`${mode} ${key}`);
});
