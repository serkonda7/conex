import type { Client } from '../../generated/client/types.gen'
import {
	getApiErpV1EmployeesEmployeeIdDepartments,
	getApiErpV1EmployeesId,
	postApiErpV1Employees,
	putApiErpV1EmployeesId,
} from '../../generated/sdk.gen'
import type {
	GetApiErpV1EmployeesEmployeeIdDepartmentsResponse,
	GetApiErpV1EmployeesIdResponse,
	PostApiErpV1EmployeesData,
	PostApiErpV1EmployeesResponse,
	PutApiErpV1EmployeesIdData,
	PutApiErpV1EmployeesIdResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'

export type CreateEmployeeBody = PostApiErpV1EmployeesData['body']
export type UpdateEmployeeBody = PutApiErpV1EmployeesIdData['body']

/**
 * Employee master data: CRUD plus the departments an employee belongs to.
 */
export function createEmployeesResource(client: Client) {
	return {
		/**
		 * Create a new employee record from the ERP payload.
		 */
		async create(
			body: CreateEmployeeBody,
		): Promise<TanssResult<PostApiErpV1EmployeesResponse>> {
			return toResult(postApiErpV1Employees({ body, client }), 'erp.employees.create')
		},
		/**
		 * Read the single employee record identified by `id`.
		 */
		async get(id: number): Promise<TanssResult<GetApiErpV1EmployeesIdResponse>> {
			return toResult(getApiErpV1EmployeesId({ path: { id }, client }), 'erp.employees.get')
		},
		/**
		 * Update the employee record identified by `id`.
		 */
		async update(
			id: number,
			body: UpdateEmployeeBody,
		): Promise<TanssResult<PutApiErpV1EmployeesIdResponse>> {
			return toResult(
				putApiErpV1EmployeesId({ path: { id }, body, client }),
				'erp.employees.update',
			)
		},
		/**
		 * List all departments associated with the given employee.
		 */
		async departments(
			employeeId: number,
		): Promise<TanssResult<GetApiErpV1EmployeesEmployeeIdDepartmentsResponse>> {
			return toResult(
				getApiErpV1EmployeesEmployeeIdDepartments({ path: { employeeId }, client }),
				'erp.employees.departments',
			)
		},
	}
}

export type EmployeesResource = ReturnType<typeof createEmployeesResource>
