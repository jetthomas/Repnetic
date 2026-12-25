import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { EQUIPMENT, MUSCLES, equipmentName, muscleName } from './muscles';
import useSubmit from './useSubmit';
import { t } from './text';

// One group of 17 checkboxes; a muscle ticked in the other group is disabled here,
// because the API accepts each muscle once per exercise
function MuscleBoxes({ legend, picked, taken, onChange }) {
  return (
    <fieldset className="muscle-boxes">
      <legend>{legend}</legend>
      {MUSCLES.map((m) => (
        <label className="check" key={m}>
          <input
            type="checkbox"
            checked={picked.includes(m)}
            disabled={taken.includes(m)}
            onChange={() =>
              onChange(picked.includes(m) ? picked.filter((x) => x !== m) : [...picked, m])
            }
          />
          {muscleName(m)}
        </label>
      ))}
    </fieldset>
  );
}

// Adds an exercise, or edits `exercise` when one is given. `onSave(body)` sends it: to the shared
// library from the Admin screen, or to the member's own list from Settings
export default function ExerciseForm({ exercise, onSave, onSaved, onDelete, onCancel }) {
  const [name, setName] = useState(exercise?.name ?? '');
  const [equipment, setEquipment] = useState(exercise?.equipment ?? '');
  const [primary, setPrimary] = useState(exercise?.primaryMuscles ?? []);
  const [secondary, setSecondary] = useState(exercise?.secondaryMuscles ?? []);
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      const body = {
        name,
        equipment: equipment || null,
        primaryMuscles: primary,
        secondaryMuscles: secondary,
      };
      await onSave(body);
      onSaved();
    });
  }

  return (
    <form className="exercise-form" onSubmit={handleSubmit}>
      <Field
        id="exercise-name"
        label={t('exerciseForm.name')}
        error={name.trim() ? '' : t('exerciseForm.enterANameForThe')}
        maxLength={100}
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="field">
        <label htmlFor="exercise-equipment">{t('exerciseForm.equipment')}</label>
        <select
          id="exercise-equipment"
          className="role-select"
          value={equipment}
          onChange={(e) => setEquipment(e.target.value)}
        >
          <option value="">{t('exerciseForm.none')}</option>
          {EQUIPMENT.map((q) => (
            <option key={q} value={q}>
              {equipmentName(q)}
            </option>
          ))}
        </select>
      </div>
      <MuscleBoxes
        legend={t('exerciseForm.mainMuscles')}
        picked={primary}
        taken={secondary}
        onChange={setPrimary}
      />
      <MuscleBoxes
        legend={t('exerciseForm.secondaryMuscles')}
        picked={secondary}
        taken={primary}
        onChange={setSecondary}
      />
      <ErrorMsg>{message}</ErrorMsg>
      <button className="login-btn" type="submit" disabled={loading}>
        {loading
          ? t('exerciseForm.saving')
          : exercise
            ? t('exerciseForm.saveChanges')
            : t('exerciseForm.addExercise')}
      </button>
      {exercise && (
        <button className="link-btn danger" type="button" onClick={onDelete} disabled={loading}>
          {t('exerciseForm.deleteExercise')}
        </button>
      )}
      <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
        {t('exerciseForm.cancel')}
      </button>
    </form>
  );
}
