import { getHealth, saveHealth } from './api';

// Saves the calorie target set up for the first time (CalorieSteps, FirstDay), `opened` being the profile
// it began with. Targets their PT set in the meantime stay, and the member's answers go in beside them
export default async function saveFirstTargets(token, answers, opened) {
  try {
    await saveHealth(token, answers, opened);
  } catch (err) {
    if (err.status !== 409) throw err;
    const now = await getHealth(token);
    const { goal, kcalTarget, proteinTargetG, carbsTargetG, fatTargetG } = now;
    const theirs = { goal, kcalTarget, proteinTargetG, carbsTargetG, fatTargetG };
    await saveHealth(token, { ...answers, ...theirs }, now);
  }
}
