import fs from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../src");
const out = path.resolve(root, "../../docs/user-terminology/页面文字索引.md");
const entries = await fs.readdir(root, { recursive: true });
const references = [
  "components/terminology.ts",
  "filters/dictionaries.ts",
  "competition/presentation.ts",
  "providers/OdRoutePreviewProvider.ts",
  "demo/DemoTripStatsAdapter.ts",
  "simulation/daily.ts",
];
const files = [
  ...new Set(
    [...entries.filter((s) => s.endsWith(".tsx")), ...references].map((s) =>
      s.replaceAll("\\", "/"),
    ),
  ),
].sort();
const output = [
  "# 页面文字索引",
  "",
  "本索引按源码位置列出 JSX 文本、可读属性以及含中文的静态字符串片段，供逐项定位。变量生成的数值、第三方底图标注和运行时上传内容不在静态索引中。指标取值、风险判断和实测范围见同目录审计表与验收记录。",
  "",
];
for (const file of files) {
  const source = ts.createSourceFile(
    file,
    await fs.readFile(path.join(root, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = new Map();
  function visit(node) {
    const attribute =
      ts.isJsxAttribute(node.parent ?? node) &&
      /^(title|aria-label|placeholder|label)$/.test(
        node.parent.name.getText(source),
      );
    if (
      ts.isJsxText(node) ||
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const value = node.text.trim().replace(/\s+/g, " ");
      if (
        value &&
        (/[\u3400-\u9fff]/u.test(value) ||
          attribute ||
          (ts.isJsxText(node) && /[a-z]/i.test(value)))
      ) {
        const line =
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        lines.set(line, [...(lines.get(line) ?? []), value]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  output.push(
    "## " + file,
    "",
    ...(lines.size
      ? [...lines].map(
          ([line, values]) => "- L" + line + "　" + values.join(" / "),
        )
      : ["本组件没有符合上述条件的静态文字。"]),
    "",
  );
}
await fs.writeFile(out, output.join("\n"));
console.log(files.length + " 个源文件已索引");
