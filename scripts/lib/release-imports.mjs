// Validate local module edges without executing scripts or contacting services.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
export const RELEASE_PARTS = ['scripts', 'shared', 'termcontrol', 'package.json', 'package-lock.json'];
export function missingReleaseImports(root, files) {
  const included = new Set(files.map(f => f.split(path.sep).join('/'))), missing = [];
  for (const file of included) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const check = node => {
      let specifier;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
      else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) specifier = node.arguments[0];
      if (specifier && ts.isStringLiteralLike(specifier) && specifier.text.startsWith('.')) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier.text.split(/[?#]/)[0]));
        const candidates = [target, ...['.js', '.mjs', '.cjs', '.ts', '.tsx', '/index.js', '/index.mjs', '/index.ts', '/package.json'].map(suffix => target + suffix)];
        if (!candidates.some(candidate => included.has(candidate))) missing.push(`${file} -> ${specifier.text}`);
      }
      ts.forEachChild(node, check);
    };
    check(source);
  }
  return [...new Set(missing)].sort();
}
export function assertReleaseImports(root, files) {
  const missing = missingReleaseImports(root, files);
  if (missing.length) throw Error(`Release omits imported modules:\n${missing.join('\n')}`);
}
