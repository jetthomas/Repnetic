// Usage: node scripts/exercise-steps.mjs > gym-api/sql/exercise-steps.sql
// How to do each shared exercise: free-exercise-db's steps (exercises.json), and ours for those it has
// none for (extra-exercise-steps.json), by SourceId
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const theirs = read('../exercises.json').map((e) => [e.id, e.instructions ?? []]);
const steps = { ...Object.fromEntries(theirs), ...read('./extra-exercise-steps.json') };
// Plain ASCII, so it reads the same whatever sqlcmd or PowerShell takes the file's encoding to be
const ASCII = { '¾': '3/4', '°': ' degrees', '—': ' - ' };
const tidy = (s) =>
  s
    .replace(/[¾°—]/g, (c) => ASCII[c])
    .replace(/\s+/g, ' ')
    .replace(/^\d+\. /, '') // one step brought its own number
    .trim();

console.log(`-- Made by scripts/exercise-steps.mjs: change the steps there, not here. Safe to run again
USE Repnetic;
SET NOCOUNT ON;
GO`);
for (const [id, list] of Object.entries(steps)) {
  const text = list.map(tidy).filter(Boolean).join('|').replace(/'/g, "''");
  if (/[^ -~]/.test(text)) throw new Error(`${id} has a character that isn't ASCII`);
  if (!text) throw new Error(`${id} has no steps: write some in extra-exercise-steps.json`);
  // One line each, with the line breaks put in by SQL Server: sqlcmd would act on a step that is just "GO"
  console.log(
    `UPDATE dbo.Exercises SET Instructions = REPLACE(N'${text}', N'|', NCHAR(10)) WHERE SourceId = N'${id}' AND OwnerUserId IS NULL;`,
  );
}
