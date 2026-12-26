import logo from './logo.svg';
import { t } from './text';

// The logo and name: the nav bar, the screens without one (Welcome, Log in, the splash) and the pictures
// to share
export default function Brand() {
  return (
    <span className="nav-brand">
      <img className="logo-mark" src={logo} alt="" />
      {t('brand.repnetic')}
    </span>
  );
}

// The four plate colours over the sign-in forms
export function PlateDots() {
  return (
    <div className="plate-dots" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
