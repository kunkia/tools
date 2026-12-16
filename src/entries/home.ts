import { renderHeader } from '../shared/layout';
import { initGlobalUi } from '../shared/theme';
import { mountHomePage } from '../tools/home';

renderHeader();
mountHomePage();
initGlobalUi();