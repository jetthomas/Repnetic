import logo from './logo.svg';

// The logo and name: the nav bar, Log in, the splash screen and the share cards
export default function Brand() {
  return (
    <span className="nav-brand">
      <img className="logo-mark" src={logo} alt="" />
      BarMetric
    </span>
  );
}
