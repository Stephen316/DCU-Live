import createIconSet from '@expo/vector-icons/createIconSet';
import glyphs from '../../assets/fonts/IoniconsSubset.json';

/**
 * Ionicons cut down to the icons in `iconNames.ts`: no icon draws until its font has
 * arrived, and the whole one is 390 KB. Made by `npm run build:icons`.
 */
export const Ionicons = createIconSet(glyphs, 'ionicons', require('../../assets/fonts/IoniconsSubset.ttf'));
