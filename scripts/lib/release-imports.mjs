// Validate local module edges without executing scripts or contacting services.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const RELEASE_PARTS = ['scripts', 'shared', 'termcontrol', 'package.json', 'package-lock.json'];
export function missingReleaseImports(root, files) {
  const ts = require('typescript'); // Invalid release authority must refuse before loading the parser.
  const included = new Set(files.map(f => f.split(path.sep).join('/'))), missing = [];
  for (const file of included) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const check = node => {
      let specifier, commonJs = false;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
      else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
        specifier = node.arguments[0]; commonJs = node.expression.kind !== ts.SyntaxKind.ImportKeyword;
      }
      if (specifier && ts.isStringLiteralLike(specifier) && specifier.text.startsWith('.')) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier.text.split(/[?#]/)[0]));
        const candidates = commonJs ? [target, ...['.js', '.json', '.node', '/index.js', '/index.json', '/index.node'].map(suffix => target + suffix)] : [target];
        if (!candidates.some(candidate => included.has(candidate) && fs.existsSync(path.join(root, candidate)) && fs.statSync(path.join(root, candidate)).isFile())) missing.push(`${file} -> ${specifier.text}`);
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
