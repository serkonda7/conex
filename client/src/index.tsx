import { render } from 'solid-js/web'

import App from './app/App'
import { initLocale } from './i18n'
import '@serkonda7/solid-components/styles.css'
import './css/styles.css'

const root = document.querySelector('#root')
if (root === null) {
	throw new Error('Missing #root element')
}

// Components translate while rendering, so the dictionary has to be there.
// Not a top-level await: that stops the bundler from merging the initial chunks.
void initLocale().then(() => {
	render(() => <App />, root)
})
