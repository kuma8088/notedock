// テストを日本語の表示で流す（npm test と npm run test:tz の --import で読む）。
// 0.1.7 までのテストは日本語の文字で確かめているので、表に移しても同じ文で通るようにする。英語を確かめるテストは、その中で setLanguage('en') にする。
import { setLanguage } from '../src/i18n/index.mjs'

setLanguage('ja')
