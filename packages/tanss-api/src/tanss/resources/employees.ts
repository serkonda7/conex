import type { Client } from '../../generated/client/types.gen'
import {
	deleteApiV1EmployeesDepartmentsId,
	deleteApiV1EmployeesId,
	deleteApiV1EmployeesIdAvatar,
	deleteApiV1EmployeesIdReachability,
	deleteApiV1EmployeesIdTemplate,
	deleteApiV1EmployeesLinksId,
	deleteApiV1EmployeesSalutationsId,
	deleteApiV1EmployeesTitlesId,
	getApiV1EmployeesAvatars,
	getApiV1EmployeesDepartments,
	getApiV1EmployeesDepartmentsId,
	getApiV1EmployeesId,
	getApiV1EmployeesIdAdditionalEmails,
	getApiV1EmployeesIdAvatar,
	getApiV1EmployeesIdLicenseStatus,
	getApiV1EmployeesIdSettings,
	getApiV1EmployeesIdSettingsMeta,
	getApiV1EmployeesIdSettingsProperties,
	getApiV1EmployeesIdSkills,
	getApiV1EmployeesIdSkillsSuggestStatus,
	getApiV1EmployeesIdTemplate,
	getApiV1EmployeesIdVcard,
	getApiV1EmployeesLinks,
	getApiV1EmployeesNotWantedTechnicianAndVacationInfosEmployeeIdCompanyId,
	getApiV1EmployeesOwnState,
	getApiV1EmployeesSalutations,
	getApiV1EmployeesSalutationsId,
	getApiV1EmployeesTechnicians,
	getApiV1EmployeesTitles,
	getApiV1EmployeesTitlesId,
	postApiV1Employees,
	postApiV1EmployeesDepartments,
	postApiV1EmployeesIdAvatar,
	postApiV1EmployeesIdProperties,
	postApiV1EmployeesIdSkillsSuggest,
	postApiV1EmployeesIdSkillsSuggestApply,
	postApiV1EmployeesLinks,
	postApiV1EmployeesSalutations,
	postApiV1EmployeesTitles,
	putApiV1EmployeesBirthdays,
	putApiV1EmployeesDepartmentsId,
	putApiV1EmployeesId,
	putApiV1EmployeesIdSettings,
	putApiV1EmployeesIdSkills,
	putApiV1EmployeesIdTemplate,
	putApiV1EmployeesLinksId,
	putApiV1EmployeesSalutationsId,
	putApiV1EmployeesTitlesId,
} from '../../generated/sdk.gen'
import type {
	GetApiV1EmployeesAvatarsResponse,
	GetApiV1EmployeesDepartmentsIdResponse,
	GetApiV1EmployeesDepartmentsResponse,
	GetApiV1EmployeesIdAdditionalEmailsResponse,
	GetApiV1EmployeesIdAvatarResponse,
	GetApiV1EmployeesIdLicenseStatusResponse,
	GetApiV1EmployeesIdResponse,
	GetApiV1EmployeesIdSettingsMetaResponse,
	GetApiV1EmployeesIdSettingsPropertiesResponse,
	GetApiV1EmployeesIdSettingsResponse,
	GetApiV1EmployeesIdSkillsResponse,
	GetApiV1EmployeesIdSkillsSuggestStatusResponse,
	GetApiV1EmployeesIdTemplateResponse,
	GetApiV1EmployeesIdVcardResponse,
	GetApiV1EmployeesLinksResponse,
	GetApiV1EmployeesNotWantedTechnicianAndVacationInfosEmployeeIdCompanyIdResponse,
	GetApiV1EmployeesOwnStateResponse,
	GetApiV1EmployeesSalutationsIdResponse,
	GetApiV1EmployeesSalutationsResponse,
	GetApiV1EmployeesTechniciansResponse,
	GetApiV1EmployeesTitlesIdResponse,
	GetApiV1EmployeesTitlesResponse,
	PostApiV1EmployeesData,
	PostApiV1EmployeesDepartmentsData,
	PostApiV1EmployeesDepartmentsResponse,
	PostApiV1EmployeesIdAvatarResponse,
	PostApiV1EmployeesIdPropertiesData,
	PostApiV1EmployeesIdPropertiesResponse,
	PostApiV1EmployeesIdSkillsSuggestApplyData,
	PostApiV1EmployeesIdSkillsSuggestApplyResponse,
	PostApiV1EmployeesIdSkillsSuggestResponse,
	PostApiV1EmployeesLinksData,
	PostApiV1EmployeesLinksResponse,
	PostApiV1EmployeesResponse,
	PostApiV1EmployeesSalutationsData,
	PostApiV1EmployeesSalutationsResponse,
	PostApiV1EmployeesTitlesData,
	PostApiV1EmployeesTitlesResponse,
	PutApiV1EmployeesBirthdaysData,
	PutApiV1EmployeesBirthdaysResponse,
	PutApiV1EmployeesDepartmentsIdData,
	PutApiV1EmployeesDepartmentsIdResponse,
	PutApiV1EmployeesIdData,
	PutApiV1EmployeesIdResponse,
	PutApiV1EmployeesIdSettingsData,
	PutApiV1EmployeesIdSettingsResponse,
	PutApiV1EmployeesIdSkillsData,
	PutApiV1EmployeesIdSkillsResponse,
	PutApiV1EmployeesIdTemplateData,
	PutApiV1EmployeesIdTemplateResponse,
	PutApiV1EmployeesLinksIdData,
	PutApiV1EmployeesLinksIdResponse,
	PutApiV1EmployeesSalutationsIdData,
	PutApiV1EmployeesSalutationsIdResponse,
	PutApiV1EmployeesTitlesIdData,
	PutApiV1EmployeesTitlesIdResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult, toVoidResult } from '../../shared/result'

export type CreateEmployeeBody = PostApiV1EmployeesData['body']
export type UpdateEmployeeBody = PutApiV1EmployeesIdData['body']
export type UpdateEmployeeSettingsBody = PutApiV1EmployeesIdSettingsData['body']
export type UpdateEmployeeSkillsBody = PutApiV1EmployeesIdSkillsData['body']
export type ApplySkillSuggestionsBody = PostApiV1EmployeesIdSkillsSuggestApplyData['body']
export type AssignEmployeeTemplateBody = PutApiV1EmployeesIdTemplateData['body']
export type EmployeePropertiesBody = PostApiV1EmployeesIdPropertiesData['body']
export type EmployeeBirthdaysBody = PutApiV1EmployeesBirthdaysData['body']
export type CreateEmployeeDepartmentBody = PostApiV1EmployeesDepartmentsData['body']
export type UpdateEmployeeDepartmentBody = PutApiV1EmployeesDepartmentsIdData['body']
export type CreateEmployeeLinkBody = PostApiV1EmployeesLinksData['body']
export type UpdateEmployeeLinkBody = PutApiV1EmployeesLinksIdData['body']
export type CreateSalutationBody = PostApiV1EmployeesSalutationsData['body']
export type UpdateSalutationBody = PutApiV1EmployeesSalutationsIdData['body']
export type CreateEmployeeTitleBody = PostApiV1EmployeesTitlesData['body']
export type UpdateEmployeeTitleBody = PutApiV1EmployeesTitlesIdData['body']

/**
 * Employees (`/api/v1/employees/...`): employee CRUD, settings aspects,
 * skills, templates, technicians, birthdays, the logged-in user's state,
 * avatars, quick-links and the departments / salutations / titles master data.
 */
export function createEmployeesResource(client: Client) {
	return {
		/**
		 * Create a new employee (master data). Settings beyond the master data
		 * are maintained via `settings`.
		 */
		async create(body: CreateEmployeeBody): Promise<TanssResult<PostApiV1EmployeesResponse>> {
			return toResult(postApiV1Employees({ body, client }), 'tanss.employees.create')
		},
		/**
		 * Read the employee identified by `id`. The caller needs access to the
		 * employee's company.
		 */
		async get(id: number): Promise<TanssResult<GetApiV1EmployeesIdResponse>> {
			return toResult(getApiV1EmployeesId({ path: { id }, client }), 'tanss.employees.get')
		},
		/**
		 * Update the employee identified by `id`. Field-level rights are honoured;
		 * requires company access and `EMPLOYEE_ADMINISTRATION`.
		 */
		async update(
			id: number,
			body: UpdateEmployeeBody,
		): Promise<TanssResult<PutApiV1EmployeesIdResponse>> {
			return toResult(
				putApiV1EmployeesId({ path: { id }, body, client }),
				'tanss.employees.update',
			)
		},
		/**
		 * Delete the employee identified by `id`. Pass `moveEntitiesToEmployee`
		 * to reassign the employee's entities to another employee.
		 */
		async remove(id: number, moveEntitiesToEmployee?: number): Promise<TanssResult<void>> {
			return toVoidResult(
				deleteApiV1EmployeesId({
					path: { id },
					query:
						moveEntitiesToEmployee !== undefined
							? { moveEntitiesToEmployee }
							: undefined,
					client,
				}),
				'tanss.employees.remove',
			)
		},
		/**
		 * User license budget with respect to the employee identified by `id`.
		 */
		async licenseStatus(
			id: number,
		): Promise<TanssResult<GetApiV1EmployeesIdLicenseStatusResponse>> {
			return toResult(
				getApiV1EmployeesIdLicenseStatus({ path: { id }, client }),
				'tanss.employees.licenseStatus',
			)
		},
		/**
		 * Additional e-mail addresses of the employee identified by `id`.
		 */
		async additionalEmails(
			id: number,
		): Promise<TanssResult<GetApiV1EmployeesIdAdditionalEmailsResponse>> {
			return toResult(
				getApiV1EmployeesIdAdditionalEmails({ path: { id }, client }),
				'tanss.employees.additionalEmails',
			)
		},
		/**
		 * Export the employee identified by `id` as vCard.
		 */
		async vcard(id: number): Promise<TanssResult<GetApiV1EmployeesIdVcardResponse>> {
			return toResult(
				getApiV1EmployeesIdVcard({ path: { id }, client }),
				'tanss.employees.vcard',
			)
		},
		/**
		 * Merge `body` into the employee identified by `id` (or an empty one when
		 * `id = 0`) and return the edit-dialog property/permission descriptor.
		 * Optionally restrict the result to a single `property`.
		 */
		async properties(
			id: number,
			body: EmployeePropertiesBody,
			property?: string,
		): Promise<TanssResult<PostApiV1EmployeesIdPropertiesResponse>> {
			return toResult(
				postApiV1EmployeesIdProperties({
					path: { id },
					body,
					query: property !== undefined ? { property } : undefined,
					client,
				}),
				'tanss.employees.properties',
			)
		},
		/**
		 * List all technicians of the system, optionally restricted to the
		 * freelancers of `freelancerCompanyId`.
		 */
		async technicians(
			freelancerCompanyId?: number,
		): Promise<TanssResult<GetApiV1EmployeesTechniciansResponse>> {
			return toResult(
				getApiV1EmployeesTechnicians({
					query: freelancerCompanyId !== undefined ? { freelancerCompanyId } : undefined,
					client,
				}),
				'tanss.employees.technicians',
			)
		},
		/**
		 * List employees whose birthday falls within the given window. Requires
		 * `VIEW_BIRTHDAY_OF_ALL_EMPLOYEES`.
		 */
		async birthdays(
			body: EmployeeBirthdaysBody = {},
		): Promise<TanssResult<PutApiV1EmployeesBirthdaysResponse>> {
			return toResult(
				putApiV1EmployeesBirthdays({ body, client }),
				'tanss.employees.birthdays',
			)
		},
		/**
		 * Session state of the logged-in user: employee record, user type, own
		 * company, rights, company access, API version and unseen events.
		 */
		async ownState(): Promise<TanssResult<GetApiV1EmployeesOwnStateResponse>> {
			return toResult(getApiV1EmployeesOwnState({ client }), 'tanss.employees.ownState')
		},
		/**
		 * Whether `companyId` marked the technician `employeeId` as "not wanted",
		 * plus the technician's current vacation status.
		 */
		async notWantedTechnicianAndVacationInfo(
			employeeId: number,
			companyId: number,
		): Promise<
			TanssResult<GetApiV1EmployeesNotWantedTechnicianAndVacationInfosEmployeeIdCompanyIdResponse>
		> {
			return toResult(
				getApiV1EmployeesNotWantedTechnicianAndVacationInfosEmployeeIdCompanyId({
					path: { employeeId, companyId },
					client,
				}),
				'tanss.employees.notWantedTechnicianAndVacationInfo',
			)
		},
		/**
		 * Delete the reachability (availability window) entry identified by
		 * `reachabilityId`.
		 */
		async removeReachability(reachabilityId: number): Promise<TanssResult<void>> {
			return toVoidResult(
				deleteApiV1EmployeesIdReachability({
					path: { id: String(reachabilityId) },
					client,
				}),
				'tanss.employees.removeReachability',
			)
		},
		settings: {
			/**
			 * Values of all settings aspects the caller may read.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesIdSettingsResponse>> {
				return toResult(
					getApiV1EmployeesIdSettings({ path: { id }, client }),
					'tanss.employees.settings.get',
				)
			},
			/**
			 * Update settings aspects. Send only the changed aspects and check
			 * `skippedForbidden` and `errors` in the result.
			 */
			async update(
				id: number,
				body: UpdateEmployeeSettingsBody,
			): Promise<TanssResult<PutApiV1EmployeesIdSettingsResponse>> {
				return toResult(
					putApiV1EmployeesIdSettings({ path: { id }, body, client }),
					'tanss.employees.settings.update',
				)
			},
			/**
			 * Which aspects the caller may read / write and which are locked by an
			 * employee template.
			 */
			async meta(id: number): Promise<TanssResult<GetApiV1EmployeesIdSettingsMetaResponse>> {
				return toResult(
					getApiV1EmployeesIdSettingsMeta({ path: { id }, client }),
					'tanss.employees.settings.meta',
				)
			},
			/**
			 * Select options and helper data per settings aspect.
			 */
			async properties(
				id: number,
			): Promise<TanssResult<GetApiV1EmployeesIdSettingsPropertiesResponse>> {
				return toResult(
					getApiV1EmployeesIdSettingsProperties({ path: { id }, client }),
					'tanss.employees.settings.properties',
				)
			},
		},
		skills: {
			/**
			 * Skills (with level) of the technician identified by `id`.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesIdSkillsResponse>> {
				return toResult(
					getApiV1EmployeesIdSkills({ path: { id }, client }),
					'tanss.employees.skills.get',
				)
			},
			/**
			 * Replace the skills of the technician identified by `id` (optimistic
			 * locking via `revision`).
			 */
			async update(
				id: number,
				body: UpdateEmployeeSkillsBody,
			): Promise<TanssResult<PutApiV1EmployeesIdSkillsResponse>> {
				return toResult(
					putApiV1EmployeesIdSkills({ path: { id }, body, client }),
					'tanss.employees.skills.update',
				)
			},
			/**
			 * Whether an AI skill suggestion run is worthwhile for the employee.
			 * Requires the AI Connect module.
			 */
			async suggestStatus(
				id: number,
			): Promise<TanssResult<GetApiV1EmployeesIdSkillsSuggestStatusResponse>> {
				return toResult(
					getApiV1EmployeesIdSkillsSuggestStatus({ path: { id }, client }),
					'tanss.employees.skills.suggestStatus',
				)
			},
			/**
			 * Let the TANSS AI propose skill changes from the employee's service
			 * entries. With `fresh`, the last 12 months are evaluated again instead
			 * of only the entries since the last evaluation. Requires the AI Connect
			 * module.
			 */
			async suggest(
				id: number,
				fresh?: boolean,
			): Promise<TanssResult<PostApiV1EmployeesIdSkillsSuggestResponse>> {
				return toResult(
					postApiV1EmployeesIdSkillsSuggest({
						path: { id },
						query: fresh !== undefined ? { fresh } : undefined,
						client,
					}),
					'tanss.employees.skills.suggest',
				)
			},
			/**
			 * Apply accepted AI skill proposals.
			 */
			async applySuggestions(
				id: number,
				body: ApplySkillSuggestionsBody,
			): Promise<TanssResult<PostApiV1EmployeesIdSkillsSuggestApplyResponse>> {
				return toResult(
					postApiV1EmployeesIdSkillsSuggestApply({ path: { id }, body, client }),
					'tanss.employees.skills.applySuggestions',
				)
			},
		},
		template: {
			/**
			 * Employee template assigned to the employee identified by `id`.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesIdTemplateResponse>> {
				return toResult(
					getApiV1EmployeesIdTemplate({ path: { id }, client }),
					'tanss.employees.template.get',
				)
			},
			/**
			 * Assign an employee template to the employee identified by `id`.
			 */
			async assign(
				id: number,
				body: AssignEmployeeTemplateBody,
			): Promise<TanssResult<PutApiV1EmployeesIdTemplateResponse>> {
				return toResult(
					putApiV1EmployeesIdTemplate({ path: { id }, body, client }),
					'tanss.employees.template.assign',
				)
			},
			/**
			 * Remove the employee template assignment.
			 */
			async remove(id: number): Promise<TanssResult<void>> {
				return toVoidResult(
					deleteApiV1EmployeesIdTemplate({ path: { id }, client }),
					'tanss.employees.template.remove',
				)
			},
		},
		avatars: {
			/**
			 * Avatar records for the given employees.
			 */
			async list(
				employeeIds: number[],
			): Promise<TanssResult<GetApiV1EmployeesAvatarsResponse>> {
				return toResult(
					getApiV1EmployeesAvatars({
						query: { employeeIds: employeeIds.join(',') },
						client,
					}),
					'tanss.employees.avatars.list',
				)
			},
			/**
			 * Avatar record (base64 payload) of the employee identified by `id`.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesIdAvatarResponse>> {
				return toResult(
					getApiV1EmployeesIdAvatar({ path: { id }, client }),
					'tanss.employees.avatars.get',
				)
			},
			/**
			 * Upload a new avatar image. TANSS only allows this for the logged-in
			 * user's own id.
			 */
			async upload(
				id: number,
				avatar: Blob | File,
			): Promise<TanssResult<PostApiV1EmployeesIdAvatarResponse>> {
				return toResult(
					postApiV1EmployeesIdAvatar({ path: { id }, body: { avatar }, client }),
					'tanss.employees.avatars.upload',
				)
			},
			/**
			 * Delete the avatar image. TANSS only allows this for the logged-in
			 * user's own id.
			 */
			async remove(id: number): Promise<TanssResult<void>> {
				return toVoidResult(
					deleteApiV1EmployeesIdAvatar({ path: { id }, client }),
					'tanss.employees.avatars.remove',
				)
			},
		},
		departments: {
			/**
			 * List all departments of the own company.
			 */
			async list(): Promise<TanssResult<GetApiV1EmployeesDepartmentsResponse>> {
				return toResult(
					getApiV1EmployeesDepartments({ client }),
					'tanss.employees.departments.list',
				)
			},
			/**
			 * Read the department identified by `id`.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesDepartmentsIdResponse>> {
				return toResult(
					getApiV1EmployeesDepartmentsId({ path: { id: String(id) }, client }),
					'tanss.employees.departments.get',
				)
			},
			/**
			 * Create a department.
			 */
			async create(
				body: CreateEmployeeDepartmentBody,
			): Promise<TanssResult<PostApiV1EmployeesDepartmentsResponse>> {
				return toResult(
					postApiV1EmployeesDepartments({ body, client }),
					'tanss.employees.departments.create',
				)
			},
			/**
			 * Update the department identified by `id`.
			 */
			async update(
				id: number,
				body: UpdateEmployeeDepartmentBody,
			): Promise<TanssResult<PutApiV1EmployeesDepartmentsIdResponse>> {
				return toResult(
					putApiV1EmployeesDepartmentsId({
						path: { id: String(id) },
						body,
						client,
					}),
					'tanss.employees.departments.update',
				)
			},
			/**
			 * Delete the department identified by `id`.
			 */
			async remove(id: number): Promise<TanssResult<void>> {
				return toVoidResult(
					deleteApiV1EmployeesDepartmentsId({ path: { id: String(id) }, client }),
					'tanss.employees.departments.remove',
				)
			},
		},
		links: {
			/**
			 * List the logged-in user's quick-links (bookmarks).
			 */
			async list(): Promise<TanssResult<GetApiV1EmployeesLinksResponse>> {
				return toResult(getApiV1EmployeesLinks({ client }), 'tanss.employees.links.list')
			},
			/**
			 * Create a quick-link for the logged-in user.
			 */
			async create(
				body: CreateEmployeeLinkBody,
			): Promise<TanssResult<PostApiV1EmployeesLinksResponse>> {
				return toResult(
					postApiV1EmployeesLinks({ body, client }),
					'tanss.employees.links.create',
				)
			},
			/**
			 * Update the quick-link identified by `id`.
			 */
			async update(
				id: number,
				body: UpdateEmployeeLinkBody,
			): Promise<TanssResult<PutApiV1EmployeesLinksIdResponse>> {
				return toResult(
					putApiV1EmployeesLinksId({ path: { id }, body, client }),
					'tanss.employees.links.update',
				)
			},
			/**
			 * Delete the quick-link identified by `id`.
			 */
			async remove(id: number): Promise<TanssResult<void>> {
				return toVoidResult(
					deleteApiV1EmployeesLinksId({ path: { id }, client }),
					'tanss.employees.links.remove',
				)
			},
		},
		salutations: {
			/**
			 * List all salutations.
			 */
			async list(): Promise<TanssResult<GetApiV1EmployeesSalutationsResponse>> {
				return toResult(
					getApiV1EmployeesSalutations({ client }),
					'tanss.employees.salutations.list',
				)
			},
			/**
			 * Read the salutation identified by `id`.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesSalutationsIdResponse>> {
				return toResult(
					getApiV1EmployeesSalutationsId({ path: { id: String(id) }, client }),
					'tanss.employees.salutations.get',
				)
			},
			/**
			 * Create a salutation.
			 */
			async create(
				body: CreateSalutationBody,
			): Promise<TanssResult<PostApiV1EmployeesSalutationsResponse>> {
				return toResult(
					postApiV1EmployeesSalutations({ body, client }),
					'tanss.employees.salutations.create',
				)
			},
			/**
			 * Update the salutation identified by `id`.
			 */
			async update(
				id: number,
				body: UpdateSalutationBody,
			): Promise<TanssResult<PutApiV1EmployeesSalutationsIdResponse>> {
				return toResult(
					putApiV1EmployeesSalutationsId({
						path: { id: String(id) },
						body,
						client,
					}),
					'tanss.employees.salutations.update',
				)
			},
			/**
			 * Delete the salutation identified by `id`.
			 */
			async remove(id: number): Promise<TanssResult<void>> {
				return toVoidResult(
					deleteApiV1EmployeesSalutationsId({ path: { id: String(id) }, client }),
					'tanss.employees.salutations.remove',
				)
			},
		},
		titles: {
			/**
			 * List all employee titles.
			 */
			async list(): Promise<TanssResult<GetApiV1EmployeesTitlesResponse>> {
				return toResult(getApiV1EmployeesTitles({ client }), 'tanss.employees.titles.list')
			},
			/**
			 * Read the employee title identified by `id`.
			 */
			async get(id: number): Promise<TanssResult<GetApiV1EmployeesTitlesIdResponse>> {
				return toResult(
					getApiV1EmployeesTitlesId({ path: { id: String(id) }, client }),
					'tanss.employees.titles.get',
				)
			},
			/**
			 * Create an employee title.
			 */
			async create(
				body: CreateEmployeeTitleBody,
			): Promise<TanssResult<PostApiV1EmployeesTitlesResponse>> {
				return toResult(
					postApiV1EmployeesTitles({ body, client }),
					'tanss.employees.titles.create',
				)
			},
			/**
			 * Update the employee title identified by `id`.
			 */
			async update(
				id: number,
				body: UpdateEmployeeTitleBody,
			): Promise<TanssResult<PutApiV1EmployeesTitlesIdResponse>> {
				return toResult(
					putApiV1EmployeesTitlesId({ path: { id: String(id) }, body, client }),
					'tanss.employees.titles.update',
				)
			},
			/**
			 * Delete the employee title identified by `id`.
			 */
			async remove(id: number): Promise<TanssResult<void>> {
				return toVoidResult(
					deleteApiV1EmployeesTitlesId({ path: { id: String(id) }, client }),
					'tanss.employees.titles.remove',
				)
			},
		},
	}
}

export type EmployeesResource = ReturnType<typeof createEmployeesResource>
