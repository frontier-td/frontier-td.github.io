import { useRef, useState, type CSSProperties, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AVATAR_PRESET_META,
  LOBBY_LIMITS,
  PRESET_AVATARS,
  type PlayerCardInfo,
  type PresetAvatarId,
} from '../../multiplayer/protocol';
import { fileToAvatarDataUrl, savePlayerCardPrefs } from '../../multiplayer/playerCard';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { useDialog } from '../common/useDialog';
import { IconCheck, IconClose, IconUpload } from '../common/icons';

const ACCENT_SWATCHES = ['#879d55', '#bfd08e', '#d6b36a', '#6ea9bd', '#9c8fd6', '#cc7c6c'];

interface ProfileEditorProps {
  card: PlayerCardInfo;
  onClose: () => void;
}

/** Edits the local player's offline card details; stored on this device and reused online. */
export function ProfileEditor({ card, onClose }: ProfileEditorProps) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  const fileRef = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState(card.username);
  const [tagline, setTagline] = useState(card.tagline);
  const [avatar, setAvatar] = useState(card.avatar);
  const [accent, setAccent] = useState(card.accent.toLowerCase());
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasUploadedImage = avatar.startsWith('data:image/');
  const previewName = username.trim() || card.username;
  const accentInSwatches = ACCENT_SWATCHES.includes(accent);

  const chooseAvatar = (value: string): void => {
    setAvatar(value);
    setError(null);
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      setAvatar(dataUrl);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not read that image.');
    } finally {
      setUploading(false);
    }
  };

  const save = (): void => {
    const cleanName = username.trim();
    if (!cleanName) {
      setError('Enter a callsign to save your profile.');
      return;
    }
    savePlayerCardPrefs({ username: cleanName, avatar, accent, tagline });
    onClose();
  };

  return createPortal(
    <div className="profile-editor-layer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="profile-editor-panel" role="dialog" aria-modal="true" aria-labelledby="profile-editor-title" ref={dialogRef} tabIndex={-1}>
        <header className="profile-editor-head">
          <div>
            <p className="overline">Local profile</p>
            <h2 id="profile-editor-title">Edit command card</h2>
            <p>Stored on this device — used for Local Play and sent automatically when you connect online.</p>
          </div>
          <button type="button" className="profile-editor-close" onClick={onClose} aria-label="Close profile editor">
            <IconClose size={20} />
          </button>
        </header>

        <div className="profile-editor-body">
          <div className="profile-preview" style={{ '--profile-accent': accent } as CSSProperties} aria-hidden="true">
            <span className="profile-preview-overline">FRONTIER · Command Card</span>
            <div className="profile-preview-avatar">
              <PlayerAvatar avatar={avatar} name={previewName} />
            </div>
            <b>{previewName}</b>
            <span className="profile-preview-tagline">{tagline.trim() || 'Frontier Commander'}</span>
            <div className="profile-preview-foot">
              <span>LV {card.stats.level}</span>
              <span>Local profile</span>
            </div>
          </div>

          <div className="profile-editor-form">
            <label className="profile-field">
              <span>Callsign <em>{username.length}/{LOBBY_LIMITS.usernameMax}</em></span>
              <input
                type="text"
                value={username}
                maxLength={LOBBY_LIMITS.usernameMax}
                autoComplete="off"
                spellCheck={false}
                data-autofocus
                onChange={(event) => {
                  setUsername(event.target.value);
                  setError(null);
                }}
                placeholder="Your callsign"
              />
            </label>

            <label className="profile-field">
              <span>Tagline <em>{tagline.length}/{LOBBY_LIMITS.taglineMax}</em></span>
              <input
                type="text"
                value={tagline}
                maxLength={LOBBY_LIMITS.taglineMax}
                autoComplete="off"
                onChange={(event) => setTagline(event.target.value)}
                placeholder="e.g. Hold the line"
              />
            </label>

            <fieldset className="profile-fieldset">
              <legend>Avatar</legend>
              <div className="profile-avatar-grid" role="radiogroup" aria-label="Avatar preset">
                {PRESET_AVATARS.map((id) => {
                  const meta = AVATAR_PRESET_META[id as PresetAvatarId];
                  const selected = avatar === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`profile-avatar-btn ${selected ? 'is-selected' : ''}`}
                      onClick={() => chooseAvatar(id)}
                      title={meta.label}
                    >
                      <span aria-hidden="true">{meta.glyph}</span>
                      <em>{meta.label}</em>
                    </button>
                  );
                })}
              </div>
              <div className="profile-upload-row">
                <input ref={fileRef} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void handleUpload(event)} />
                <button type="button" className="btn ghost small profile-upload-btn" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  <IconUpload size={14} aria-hidden="true" />
                  {uploading ? 'Reading image…' : hasUploadedImage ? 'Change uploaded image' : 'Upload image'}
                </button>
                {hasUploadedImage && <span className="profile-upload-note">Custom image selected</span>}
              </div>
            </fieldset>

            <fieldset className="profile-fieldset">
              <legend>Accent colour</legend>
              <div className="profile-swatches">
                {ACCENT_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    className={`profile-swatch ${accent === swatch ? 'is-selected' : ''}`}
                    style={{ '--swatch': swatch } as CSSProperties}
                    aria-label={`Use accent ${swatch}`}
                    aria-pressed={accent === swatch}
                    onClick={() => setAccent(swatch)}
                  >
                    {accent === swatch && <IconCheck size={13} aria-hidden="true" />}
                  </button>
                ))}
                <label className={`profile-swatch-custom ${accentInSwatches ? '' : 'is-selected'}`} style={{ '--swatch': accent } as CSSProperties} title="Custom accent colour">
                  <input type="color" value={accent} aria-label="Custom accent colour" onChange={(event) => setAccent(event.target.value.toLowerCase())} />
                  <span aria-hidden="true">{!accentInSwatches && <IconCheck size={13} />}</span>
                </label>
              </div>
            </fieldset>

            {error && <p className="profile-error" role="alert">{error}</p>}
          </div>
        </div>

        <footer className="profile-editor-foot">
          <p>Changes update your offline card and the card shared in online rooms.</p>
          <div className="profile-editor-actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary profile-save-btn" onClick={save} disabled={uploading || !username.trim()}>
              <IconCheck size={15} aria-hidden="true" />
              Save profile
            </button>
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
