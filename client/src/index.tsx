import { render } from 'solid-js/web'

import { fetchSession, fetchSetupStatus } from './api/auth'
import App from './app/App'
import { preloadRoute } from './app/routes'
import { initLocale } from './i18n'
import { path } from './lib/router'
import '@serkonda7/solid-components/styles.css'
import './css/styles.css'

const root = document.querySelector('#root')
if (root === null) {
	throw new Error('Missing #root element')
}

// Only anonymous sessions need to check for first-run setup.
const session = fetchSession().then(async ({ user, replaced }) => {
	if (user) {
		preloadRoute(path(), user)
	}
	return { user, replaced, needsSetup: user === null && (await fetchSetupStatus()) === true }
})

// Components translate while rendering, so the dictionary has to be there.
// Not a top-level await: that stops the bundler from merging the initial chunks.
void initLocale().then(() => {
	render(() => <App session={session} />, root)
})
