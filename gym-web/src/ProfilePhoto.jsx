import { initials } from './names';

// The member's photo, or their initials until they add one (the nav bar and the Account screen)
export default function ProfilePhoto({ profile }) {
  return profile.avatar ? (
    <img src={`data:image/jpeg;base64,${profile.avatar}`} alt="" />
  ) : (
    initials(profile)
  );
}
