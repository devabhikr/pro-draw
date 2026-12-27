/** Round samples of the shiny textures: tap one to colour with it. */
import type { ShinyName } from '@/types/document';
import { SHINY, SHINY_NAMES } from '@/engine/rendering/shinyTextures';
// Ready-made picture of the samples, so opening the panel does not have to paint
// every texture. Make it again with scripts/build-shiny-samples.cjs after a change.
import samples from '@/assets/shiny-samples.webp';

export function ShinyChips({ value, onPick }: { value: string; onPick: (name: ShinyName) => void }) {
  return (
    <div className="shiny-chips" role="radiogroup" aria-label="Shiny textures">
      {SHINY_NAMES.map((n, i) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={SHINY[n].label}
          title={SHINY[n].label}
          data-testid={`shiny-${n}`}
          className={`shiny-chip ${value === n ? 'active' : ''}`}
          style={{ backgroundImage: `url(${samples})`, backgroundPosition: `${(i * 100) / (SHINY_NAMES.length - 1)}% 0` }}
          onClick={() => onPick(n)}
        />
      ))}
    </div>
  );
}
