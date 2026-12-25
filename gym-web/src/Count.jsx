import { t } from './text';

// The number of new messages, on a tab or a button. Renders nothing at none
export default function Count({ n }) {
  if (!n) return null;
  const text = n > 99 ? '99+' : n;
  return (
    <span className="count">
      <span aria-hidden="true">{text}</span>
      <span className="visually-hidden">{t('count.newMessages', { n: n, text })}</span>
    </span>
  );
}
