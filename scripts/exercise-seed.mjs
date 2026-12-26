// Usage: node scripts/exercise-seed.mjs > seed-exercises.sql
// The exercise library: free-exercise-db's (exercises.json), then the ones it lacks (extra-exercises.json)
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const exercises = [...read('../exercises.json'), ...read('./extra-exercises.json')];
const sql = (s) => (s == null ? 'NULL' : `N'${String(s).replace(/'/g, "''")}'`);
const out = ['SET NOCOUNT ON;', 'DECLARE @id INT;'];
for (const e of exercises) {
  const primary = [...new Set(e.primaryMuscles)];
  // A few records list a muscle as both; keep it as primary only
  const secondary = [...new Set(e.secondaryMuscles)].filter((m) => !primary.includes(m));
  out.push(
    // One an admin added by hand gets the id, which exercise-steps.sql finds it by, and keeps the rest
    `UPDATE dbo.Exercises SET SourceId = ${sql(e.id)} WHERE Name = ${sql(e.name)} AND OwnerUserId IS NULL AND SourceId IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.Exercises WHERE SourceId = ${sql(e.id)});`,
    // By name too: an admin may have given another one this name
    `IF NOT EXISTS (SELECT 1 FROM dbo.Exercises WHERE SourceId = ${sql(e.id)} OR (Name = ${sql(e.name)} AND OwnerUserId IS NULL))`,
    'BEGIN',
    `  INSERT INTO dbo.Exercises (Name, Category, Equipment, SourceId) VALUES (${sql(e.name)}, ${sql(e.category)}, ${sql(e.equipment)}, ${sql(e.id)});`,
    '  SET @id = SCOPE_IDENTITY();',
    ...primary.map((m) => `  INSERT INTO dbo.ExerciseMuscles VALUES (@id, ${sql(m)}, 'primary');`),
    ...secondary.map(
      (m) => `  INSERT INTO dbo.ExerciseMuscles VALUES (@id, ${sql(m)}, 'secondary');`,
    ),
    'END',
  );
}
console.log(out.join('\n'));
const muscles = new Set(exercises.flatMap((e) => [...e.primaryMuscles, ...e.secondaryMuscles]));
console.error(`${exercises.length} exercises. Muscles: ${[...muscles].sort().join(', ')}`);
