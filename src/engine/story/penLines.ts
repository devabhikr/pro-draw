/** Ready-made lines for the pen that talks back, for when the AI gave none. */
import type { Feeling } from '@/types/document';

const ANSWERS: Record<'en' | 'hi', Record<Feeling, string[]>> = {
  hi: {
    happy: ['वाह! कितना सुंदर!', 'अभी तो और मज़ा आएगा!', 'हाँ हाँ! देखते जाओ!'],
    scared: ['डरो मत! मैं हूँ ना!', 'बस थोड़ा सा रुको!', 'अरे, कुछ नहीं होगा!'],
    angry: ['अरे, गुस्सा मत करो!', 'अच्छा बाबा, ठीक है!', 'माफ़ कर दो ना!'],
    ticklish: ['हा हा! बस हो गया!', 'अरे, हिलो मत!', 'इतनी गुदगुदी?'],
  },
  en: {
    happy: ['Wow! So pretty!', 'Wait, it gets even better!', 'Yes, yes! Just watch!'],
    scared: ["Don't worry! I am here!", 'Just wait a little!', 'Nothing will happen!'],
    angry: ["Hey, don't be angry!", 'Okay, okay!', 'Oh, I am sorry!'],
    ticklish: ['Ha ha! All done!', "Hey, don't wiggle!", 'Does it tickle that much?'],
  },
};

/** An answer to a line with this feeling; `n` goes up by one for each, so they are not the same. */
export const penAnswer = (lang: 'en' | 'hi', feel: Feeling, n: number) => ANSWERS[lang][feel][n % ANSWERS[lang][feel].length];

export const penSorry = (lang: 'en' | 'hi') => (lang === 'hi' ? 'ओह! माफ़ करना!' : 'Oh! I am sorry!');

/** What it says before it draws. */
export function penHello(lang: 'en' | 'hi', what: string): string {
  const name = what.trim();
  // An English name in a Hindi line is read out badly.
  if (lang === 'hi') return /[\u0900-\u097f]/.test(name) ? `चलो, आज ${name} बनाते हैं!` : 'चलो, आज कुछ मज़ेदार बनाते हैं!';
  return name && !/[\u0900-\u097f]/.test(name) ? `Come on, let's draw ${/^(a|an|the|my)\s/i.test(name) ? '' : /^[aeiou]/i.test(name) ? 'an ' : 'a '}${name}!` : "Come on, let's draw something fun!";
}
