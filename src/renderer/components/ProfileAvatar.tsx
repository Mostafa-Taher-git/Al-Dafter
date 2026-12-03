import { AssetImage } from '../assets';
import { settingsSnapshot } from '../settings-snapshot';

/**
 * The signed-in local user's avatar: their profile photo when one is set in
 * Settings → Your profile, otherwise the familiar initials circle.
 */
export function ProfileAvatar({ size = '', letter }: { size?: 'tiny' | 'small' | 'large' | ''; letter: string }): React.ReactElement {
  const src = settingsSnapshot().profileAvatar;
  const className = `profile-avatar${size ? ` ${size}` : ''}`;
  if (src) return <AssetImage reference={src} className={className} alt="" />;
  return <span className={className}>{letter}</span>;
}
