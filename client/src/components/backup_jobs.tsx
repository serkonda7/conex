import type { BackupReport } from 'shared/src/schemas'
import { For, type JSX } from 'solid-js'
import { t } from '../i18n'
import { formatTime } from '../lib/time'

export function BackupJobs(props: { report: BackupReport }): JSX.Element {
	return (
		<details>
			<summary>
				{[props.report.site, props.report.computer].filter(Boolean).join(' / ')} ·{' '}
				{t('terra.uploaded', { time: formatTime(props.report.uploaded_at) })}
			</summary>
			<BackupJobList report={props.report} />
		</details>
	)
}

export function BackupJobList(props: { report: BackupReport }): JSX.Element {
	return (
		<For each={props.report.jobs}>
			{(job: BackupReport['jobs'][number]) => (
				<p>
					<strong>{job.name}</strong> · {job.type} · {job.size || '—'}
				</p>
			)}
		</For>
	)
}
