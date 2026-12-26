import { ModManager } from '../ModManager/ModManager';

interface ModsScreenProps {
  onOpenStudio: () => void;
}

/**
 * Primary-navigation Mods destination. Reuses the full Mod Manager (embedded,
 * without its modal chrome) so inspection, security warnings, installation
 * history and diagnostics stay in one place.
 */
export function ModsScreen({ onOpenStudio }: ModsScreenProps) {
  return (
    <section className="scr scr-mods" aria-label="Mods">
      <ModManager embedded onClose={() => undefined} onOpenStudio={onOpenStudio} />
    </section>
  );
}
