import { AVATAR_PRESET_META, type PresetAvatarId } from '../../multiplayer/protocol';
import { IconUser } from './icons';

interface PlayerAvatarProps {
  avatar: string;
  name: string;
  className?: string;
}

/** Renders a player's uploaded thumbnail or preset avatar glyph without inventing account data. */
export function PlayerAvatar({ avatar, name, className }: PlayerAvatarProps) {
  const classes = ['player-avatar-content', className].filter(Boolean).join(' ');
  if (/^data:image\/(png|jpeg|webp);base64,/.test(avatar)) {
    return <img className={classes} src={avatar} alt="" draggable={false} decoding="async" />;
  }
  const preset = AVATAR_PRESET_META[avatar as PresetAvatarId];
  if (preset) {
    return (
      <span className={`${classes} player-avatar-glyph`} aria-hidden="true">
        {preset.glyph}
      </span>
    );
  }
  return (
    <span className={`${classes} player-avatar-fallback`} aria-hidden="true" title={name}>
      <IconUser size={20} />
    </span>
  );
}
