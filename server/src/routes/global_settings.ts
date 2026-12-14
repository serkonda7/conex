import { vValidator } from '@hono/valibot-validator'
import { Hono } from 'hono'
import { AttachmentFileReplaceSchema, GlobalSettingsUpdateSchema } from 'shared/src/schemas'
import { listAiModels } from '../ai/provider'
import { requestUser } from '../authz'
import {
	getGlobalSettings,
	globalSettingsJson,
	setMspLogo,
	updateGlobalSettings,
} from '../db/global_settings'
import { authMiddleware } from '../middleware/auth'
import { requireGlobalPermissionMiddleware } from '../middleware/permissions'
import { onValidationError } from '../middleware/validation'
import { sendResult } from '../util/result_response'
import { uploadLimit, uploadOf } from './attachments'

/**
 * Global settings of the installation (`settings.manage`, global accounts
 * only): the default AI model and the models users may pick.
 */
export const globalSettingsApp = new Hono()
	.use(authMiddleware)
	.use(requireGlobalPermissionMiddleware('settings.manage'))
	.get('/', async (c) => sendResult(c, (await getGlobalSettings()).map(globalSettingsJson)))
	.patch('/', vValidator('json', GlobalSettingsUpdateSchema, onValidationError), async (c) =>
		sendResult(c, (await updateGlobalSettings(c.req.valid('json'))).map(globalSettingsJson)),
	)
	// Choices for the model pickers: the free models of opencode.
	.get('/ai-models', async (c) => sendResult(c, await listAiModels()))
	// MSP logo: an image attachment without owner, replaced or removed here.
	.put(
		'/logo',
		uploadLimit,
		vValidator('form', AttachmentFileReplaceSchema, onValidationError),
		async (c) => {
			const upload = await uploadOf(c.req.valid('form').file)
			return sendResult(
				c,
				(await setMspLogo(upload, requestUser(c).id)).map(globalSettingsJson),
			)
		},
	)
	.delete('/logo', async (c) =>
		sendResult(c, (await setMspLogo(null, requestUser(c).id)).map(globalSettingsJson)),
	)
