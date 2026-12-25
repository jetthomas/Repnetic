import { t } from './text';

// "Show" or "Hide" on a title row, by whether what's under it is open (index.css). Screen readers
// skip it: the row says so itself
export default function ShowWord() {
  return (
    <span
      className="show-word"
      data-show={t('showWord.show')}
      data-hide={t('showWord.hide')}
      aria-hidden="true"
    />
  );
}
