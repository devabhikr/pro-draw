/** The round font of the big words (Baloo 2, free OFL licence): Hindi and Latin letters. */
let fonts: Promise<void> | null = null;

export function loadLetterFonts(): Promise<void> {
  fonts ??= Promise.all(
    [
      ['LetterBaloo', 'devanagari'],
      ['LetterBalooLatin', 'latin'],
    ].map(async ([family, part]) => document.fonts.add(await new FontFace(family, `url(letters/fonts/baloo-2-${part}-800-normal.woff2)`, { weight: '800' }).load())),
  ).then(() => undefined);
  // No font is no reason to stop: the words are then written in a normal one.
  return fonts.catch(() => {
    fonts = null;
  });
}
