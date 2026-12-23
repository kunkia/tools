import { renderHeader } from '../shared/layout';
import { initGlobalUi } from '../shared/theme';
import { mountQrcodePage } from '../tools/qrcode/page';

renderHeader('qrcode');
mountQrcodePage();
initGlobalUi();