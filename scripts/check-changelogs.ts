/** Every extension's CHANGELOG.md starts with its manifest's version (ADR 0096 d6). */
import { changelogProblem, extensionFolders } from './lib.ts';

const problems = (await Promise.all((await extensionFolders()).map(changelogProblem))).filter((p): p is string => p !== null);
for (const p of problems) console.error(p);
if (problems.length) process.exit(1);
console.log('Every CHANGELOG.md says its version.');
