import { readFileSync, globSync } from "node:fs";
import { TSDocParser } from "@microsoft/tsdoc";
import ts from "typescript";

const parser = new TSDocParser();
let count = 0;

/** Check syntax and require documentation directly on exported declarations and public members. */
function checkFile(path) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);

  function report(node, message) {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    console.error(`${path}:${line + 1} ${message}`);
    process.exitCode = 1;
  }

  function visit(node, required = false) {
    // Inspect attached comments so a trailing comment cannot satisfy the next member's requirement.
    const comments = node.jsDoc ?? [];
    if (required && !comments.length) report(node, "Missing public API documentation");
    for (const comment of comments) {
      const { log, docComment } = parser.parseString(comment.getText(source));
      count++;
      for (const message of log.messages) report(comment, message.text);
      if (required && !docComment.summarySection.nodes.length) report(comment, "Missing summary");
      if (node.parameters) {
        for (const block of docComment.params.blocks) {
          if (!node.parameters.some((param) => param.name.getText(source) === block.parameterName))
            report(comment, "Unknown parameter " + block.parameterName);
        }
      }
    }
    ts.forEachChild(node, (child) => {
      const modifiers = ts.getCombinedModifierFlags(child);
      const exported =
        ts.isSourceFile(node) && !!(modifiers & ts.ModifierFlags.Export) && !ts.isExportDeclaration(child);
      const member =
        required &&
        (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) &&
        node.members.includes(child) &&
        !(modifiers & ts.ModifierFlags.Private) &&
        !ts.isPrivateIdentifier(child.name ?? child);
      visit(child, exported || member);
    });
  }
  visit(source);
}

for (const path of globSync(
  [
    "src/**/*.ts",
    "platforms/**/*.ts",
    "cli/**/*.mjs",
    "cli/**/*.js",
    "examples/**/*.js",
    "templates/**/*.js",
    "scripts/*.mjs",
    "tests/**/*.mjs",
  ],
  { exclude: ["**/vendor/**"] },
))
  checkFile(path);
console.log(`Checked ${count} documentation comments.`);
