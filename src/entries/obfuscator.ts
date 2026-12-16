import { renderHeader } from '../shared/layout';
import { initGlobalUi } from '../shared/theme';
import { mountObfuscatorPage } from '../tools/obfuscator/page';

renderHeader('obfuscator');
mountObfuscatorPage();
initGlobalUi();