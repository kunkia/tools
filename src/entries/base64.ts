import { renderHeader } from '../shared/layout';
import { initGlobalUi } from '../shared/theme';
import { mountBase64Page } from '../tools/base64/page';

renderHeader('base64');
mountBase64Page();
initGlobalUi();