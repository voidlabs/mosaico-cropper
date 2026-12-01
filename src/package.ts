export type * from './types.js';
// Import core functionality
import { mosaicoCropper } from './js/MosaicoCropper.js';
import {
    MosaicoCropperPlugin,
    createMosaicoCropper,
    getMosaicoCropper,
    registerJQueryPlugin,
    autoRegisterJQuery
} from './js/MosaicoCropperPlugin.js';

export {
    mosaicoCropper,
    MosaicoCropperPlugin,
    createMosaicoCropper,
    getMosaicoCropper,
    registerJQueryPlugin,
    autoRegisterJQuery
};

export default {
    mosaicoCropper,
    MosaicoCropperPlugin,
    createMosaicoCropper,
    getMosaicoCropper,
    registerJQueryPlugin,
    autoRegisterJQuery
};
